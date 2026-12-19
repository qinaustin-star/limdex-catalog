// Rolimons Custom Filters — popup script

const extensionApi = globalThis.browser || chrome;
const statusEl      = document.getElementById('status');
const statusText    = document.getElementById('status-text');
const outputEl      = document.getElementById('output');
const previewOptions = document.getElementById('preview-options');
const exportActions = document.getElementById('export-actions');
const btnCopy       = document.getElementById('btn-copy');
const btnDownload   = document.getElementById('btn-download');
const customInput   = document.getElementById('custom-divider');
const btnSettings   = document.getElementById('btn-settings');
const settingsView  = document.getElementById('settings-view');
const mainView      = document.getElementById('main-view');
const catalogPrompt = 'Open or reload Rolimon’s Catalog.';

let settingsDirty = false;
let settingsSaving = false;
let settingsVisit = 0;

// Only this popup uses the override. Keep one shared palette for both modes.
const themePicker = document.getElementById('theme');
const systemLight = '(prefers-color-scheme: light)';
const lightRule = Array.from(document.getElementById('palette').sheet?.cssRules || [])
  .find(rule => rule.media?.mediaText === systemLight);

function applyTheme(value) {
  const mode = value === 'light' || value === 'dark' ? value : 'system';
  themePicker.value = mode;
  themePicker.title = 'Popup theme: ' + mode;
  if (lightRule) lightRule.media.mediaText = mode === 'system' ? systemLight
    : mode === 'light' ? 'all' : 'not all';
}

let preference;
try { preference = localStorage.getItem('rcfPopupTheme'); } catch {}
applyTheme(preference);
themePicker.addEventListener('change', () => {
  applyTheme(themePicker.value);
  try { localStorage.setItem('rcfPopupTheme', themePicker.value); } catch {}
});

// --- divider state ---
let currentPreset = 'newline';
const presets = document.querySelectorAll('.preset');
let copyTimer;
let copyRequest = 0;
let rawIds = [];               // last fetched ID array, re-joined on divider change
let exportRequest = 0;

function getDivider() {
  if (currentPreset === 'newline') return '\n';
  if (currentPreset === 'tab')     return '\t';
  // custom: use whatever is in the textbox, default to newline if empty
  return customInput.value.length > 0 ? customInput.value : '\n';
}

function renderOutput() {
  if (!rawIds.length) return;
  clearCopyFeedback();
  outputEl.value = rawIds.join(getDivider());
  showReadyCount();
}

function selectPreset(value) {
  currentPreset = value === 'custom' || value === 'tab' ? value : 'newline';
  presets.forEach(btn => {
    const active = btn.dataset.value === currentPreset;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  customInput.style.display = currentPreset === 'custom' ? 'block' : 'none';
  renderOutput();
}

function rememberSeparator() {
  try {
    localStorage.setItem('rcfPopupSeparator', JSON.stringify({
      preset: currentPreset, custom: customInput.value,
    }));
  } catch {} // The current popup still works if storage is unavailable.
}

let separator;
try { separator = JSON.parse(localStorage.getItem('rcfPopupSeparator')); } catch {}
if (typeof separator?.custom === 'string' && separator.custom.length <= customInput.maxLength) {
  customInput.value = separator.custom;
}
selectPreset(separator?.preset);
presets.forEach(btn => {
  btn.addEventListener('click', () => {
    selectPreset(btn.dataset.value);
    rememberSeparator();
    if (currentPreset === 'custom') customInput.focus();
  });
});

customInput.addEventListener('input', () => {
  if (currentPreset !== 'custom') return;
  renderOutput();
  rememberSeparator();
});

// --- status / results helpers ---
function setStatus(type, text) {
  statusEl.className = 'status ' + type;
  statusText.textContent = text;
}

function showReadyCount() {
  setStatus('ready', rawIds.length + (rawIds.length === 1 ? ' ID ready.' : ' IDs ready.'));
}

function setResults(ids, filters) {
  rawIds = ids;
  // @companion
  updateStage(ids, filters);
  // @end-companion

  if (!ids || ids.length === 0) {
    setStatus('', 'No matching items.');
    outputEl.value = '';
    outputEl.hidden = previewOptions.hidden = exportActions.hidden = true;
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    return;
  }

  renderOutput();
  outputEl.hidden = previewOptions.hidden = exportActions.hidden = false;
  btnCopy.disabled = false;
  btnDownload.disabled = false;
}

// --- fetch from content script ---
async function doExport() {
  const request = ++exportRequest;
  clearCopyFeedback();
  setStatus('loading', 'Loading items...');
  rawIds = [];
  // @companion
  updateStage([], null);
  // @end-companion
  outputEl.value = '';
  outputEl.hidden = previewOptions.hidden = exportActions.hidden = true;
  btnCopy.disabled = true;
  btnDownload.disabled = true;

  let tabs;
  try {
    tabs = await extensionApi.tabs.query({ active: true, currentWindow: true });
  } catch {
    if (request === exportRequest) setStatus('error', 'Could not read active tab.');
    return;
  }
  if (request !== exportRequest) return;

  const tab = tabs[0];
  if (!tab) {
    setStatus('error', 'No active tab.');
    return;
  }

  // @companion
  if (tab.url && !/^https:\/\/www\.rolimons\.com\/catalog(?:[/?#]|$)/i.test(tab.url)) {
    setStatus('', 'Open Rolimons Catalog.');
    return;
  }

  // @end-companion
  let response;
  try {
    response = await extensionApi.tabs.sendMessage(tab.id, { type: 'RCF_EXPORT_REQUEST' });
  } catch {
    if (request === exportRequest) setStatus('', catalogPrompt);
    return;
  }
  if (request !== exportRequest) return;
  if (response?.error === 'loading') {
    setStatus('', 'Catalog is loading. Reopen the popup.');
    return;
  }
  if (response?.error === 'timeout') {
    setStatus('error', 'Catalog did not respond. Reload Catalog.');
    return;
  }
  if (!response || !Array.isArray(response.ids) || response.error) {
    setStatus('error', 'Invalid page response.');
    return;
  }
  setResults(response.ids, response.filters);
}

// @companion
const btnAppExport = document.getElementById('btn-app-export');
let lastFilters = null;
function updateStage(ids, filters) {
  lastFilters = filters || null;
  btnAppExport.disabled = !ids?.length;
}

// Sends the raw ID list plus the current filter snapshot to the native host,
// which stages both into the sibling Rolimons App's adurite.pending_app_export
// (the App's Deals tab then Load/Unload/Load-filters from there).
btnAppExport.addEventListener('click', () => {
  if (!rawIds.length) return;
  const request = exportRequest;
  btnAppExport.disabled = true;
  setStatus('loading', 'Staging...');
  try {
    chrome.runtime.sendNativeMessage('rolimons_sync',
      { snipe_item_ids: rawIds.map(Number), filters: lastFilters }, (response) => {
        if (request !== exportRequest) return;
        btnAppExport.disabled = false;
        if (chrome.runtime.lastError) {
          setStatus('error', 'Host communication failed. Check host setup.');
          return;
        }
        if (response && response.ok) {
          setStatus('ready', response.count + (response.count === 1 ? ' ID staged; not applied.' : ' IDs staged; not applied.'));
        } else {
          setStatus('error', 'Stage failed: ' + ((response && response.error) || 'unknown error'));
        }
      });
  } catch (e) {
    btnAppExport.disabled = false;
    setStatus('error', 'Stage failed: ' + e);
  }
});

// @end-companion
// --- copy & download ---
function clearCopyFeedback() {
  copyRequest++;
  clearTimeout(copyTimer);
  btnCopy.textContent = 'Copy';
}

btnCopy.addEventListener('click', async () => {
  if (!outputEl.value) return;
  clearCopyFeedback();
  const request = copyRequest;
  let copied = false;
  try {
    await navigator.clipboard.writeText(outputEl.value);
    copied = true;
  } catch {
    if (request !== copyRequest) return;
    outputEl.select();
    try { copied = document.execCommand('copy'); } catch {}
  }
  if (request !== copyRequest) return;
  if (!copied) { setStatus('error', 'Copy failed. Select and copy the IDs.'); return; }
  btnCopy.textContent = '✓';
  const message = rawIds.length + (rawIds.length === 1 ? ' ID copied.' : ' IDs copied.');
  setStatus('ready', message);
  copyTimer = setTimeout(() => {
    btnCopy.textContent = 'Copy';
    if (statusText.textContent === message) showReadyCount();
  }, 1500);
});

btnDownload.addEventListener('click', () => {
  if (!outputEl.value) return;
  const blob = new Blob([outputEl.value], { type: 'text/plain' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = 'rolimons-export-' + new Date().toISOString().slice(0, 10) + '.txt';
  a.click();
  // Firefox starts reading the blob after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});

// --- settings (gear): Drop Detection config in chrome.storage.local ---
// (NOT the popup's localStorage — the catalog page can't read that origin.
// bridge.js syncs rcfDropCfg into the page's localStorage as rcf_drop_cfg.)
const DROP_DEFAULTS = {
  max_value_threshold: 100000,
  price_ranges: [
    { low: 0,     high: 5000,  tol: 50 },
    { low: 5001,  high: 20000, tol: 100 },
    { low: 20001, high: 100000, tol: 200 },
  ],
  whitelist: [],
};

let dropCfgInitFailed = false;

// Keep unoccupied steps in the ladder even when today's catalog omits them.
const DEFAULT_TIERS = Object.freeze([
  3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000,
  10000, 11000, 12000, 13000, 14000, 15000, 16000, 18000, 20000,
  22000, 24000, 26000, 28000, 30000, 32000, 35000, 38000, 40000,
  42000, 45000, 48000, 50000, 55000, 60000, 65000, 70000, 75000,
  80000, 85000, 90000, 95000, 100000,
]);

async function initializeDropCfg() {
  const keys = ['rcfDropCfg', 'rcfDefaultTiersLoaded'];
  const saved = await extensionApi.storage.local.get(keys);
  if (saved.rcfDefaultTiersLoaded) return;

  let legacy;
  if (saved.rcfDropCfg === undefined) {
    try {
      const value = JSON.parse(localStorage.getItem('rcf_drop_cfg'));
      if (value && typeof value === 'object' && !Array.isArray(value)) legacy = value;
    } catch (e) {}
  }

  // Recheck before migrating so settings saved from another popup win.
  const latest = await extensionApi.storage.local.get(keys);
  if (latest.rcfDefaultTiersLoaded) return;
  const current = latest.rcfDropCfg === undefined ? legacy : latest.rcfDropCfg;
  const changes = { rcfDefaultTiersLoaded: true };
  if (!Array.isArray(current?.tiers) || !current.tiers.length) {
    changes.rcfDropCfg = { ...DROP_DEFAULTS, ...current, tiers: DEFAULT_TIERS };
  } else if (latest.rcfDropCfg === undefined) {
    changes.rcfDropCfg = { ...DROP_DEFAULTS, ...current };
  }
  await extensionApi.storage.local.set(changes);
}

async function loadDropCfg(cb) {
  await dropCfgReady;
  let cfg;
  try {
    cfg = (await extensionApi.storage.local.get('rcfDropCfg')).rcfDropCfg;
  } catch {
    dropCfgInitFailed = true;
  }
  if (dropCfgInitFailed) {
    settingsStatus.textContent = 'Could not load settings.';
    settingsStatus.dataset.state = 'error';
  }
  cb(Object.assign({}, DROP_DEFAULTS, cfg || {}));
}

const settingsStatus  = document.getElementById('settings-status');

const search = document.getElementById('exception-search');
const exceptions = document.getElementById('exception-list');
const exceptionStatus = document.getElementById('exception-status');
let excluded = new Set();
let choices = new Map();
let choicesRequest = 0;
let choicesLoading = false;
const retryChoices = document.getElementById('retry-choices');
retryChoices.addEventListener('click', () => {
  search.focus();
  readChoices();
});
let savedCfg;
let refreshOnBack = false;

async function readChoices() {
  const request = ++choicesRequest;
  choices = new Map();
  choicesLoading = true;
  renderExceptions();
  let rows;
  try {
    const [tab] = await extensionApi.tabs.query({ active: true, currentWindow: true });
    if (tab) rows = (await extensionApi.tabs.sendMessage(tab.id, { type: 'RCF_CHOICES_REQUEST' }))?.choices;
  } catch {} // The active tab may not be an initialized catalog.
  if (request !== choicesRequest) return;
  choicesLoading = false;
  for (const [id, name, acronym] of rows || []) {
    const lower = name.trim().toLowerCase();
    const alias = acronym.trim().toLowerCase();
    choices.set(id, { name, lower, alias, terms: lower + ' ' + alias + ' ' + id });
  }
  renderExceptions();
}

function matchingExceptions(query) {
  if (!query) return [...excluded];
  const limit = 50;
  const exact = [], acronyms = [], names = [], partials = [];
  function match(id, row) {
    if (id === query) exact.push(id);
    else if (row?.alias === query) {
      if (acronyms.length < limit) acronyms.push(id);
    } else if (row?.lower === query) {
      if (names.length < limit) names.push(id);
    } else if (partials.length < limit && (row?.terms || id).includes(query)) {
      partials.push(id);
    }
  }
  // Keep selections first within each rank, even when the catalog is unavailable.
  for (const id of excluded) match(id, choices.get(id));
  for (const [id, row] of choices) if (!excluded.has(id)) match(id, row);
  return exact.concat(acronyms, names, partials).slice(0, limit);
}

function renderExceptions() {
  const query = search.value.trim().toLowerCase();
  const ids = matchingExceptions(query);
  exceptions.replaceChildren();
  exceptions.hidden = !ids.length;
  retryChoices.hidden = !query || choicesLoading || !!choices.size;
  exceptionStatus.textContent = !query || ids.length ? '' : choicesLoading ? 'Loading items…' :
    choices.size ? 'No matching items.' : catalogPrompt;
  for (const id of ids) {
    const selected = excluded.has(id);
    const label = choices.get(id)?.name || id;
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label === id ? id : label + ' · ' + id;
    button.setAttribute('aria-label', (selected ? 'Remove ' : 'Exclude ') + button.title);
    button.classList.toggle('selected', selected);
    const name = document.createElement('span');
    name.textContent = label;
    button.appendChild(name);
    button.addEventListener('click', () => {
      if (selected) excluded.delete(id);
      else excluded.add(id);
      settingsDirty = true;
      clearSettingsFeedback();
      search.value = '';
      renderExceptions();
      exceptions.scrollTop = selected ? 0 : exceptions.scrollHeight;
      search.focus();
    });
    exceptions.appendChild(button);
  }
}

search.addEventListener('input', renderExceptions);
search.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' && exceptions.firstElementChild) {
    event.preventDefault();
    exceptions.firstElementChild.focus();
  }
});
exceptions.addEventListener('keydown', event => {
  const target = event.key === 'ArrowUp' ? event.target.previousElementSibling || search :
    event.key === 'ArrowDown' ? event.target.nextElementSibling : event.key === 'Escape' ? search : null;
  if (target) {
    event.preventDefault();
    target.focus();
  }
});

function fillSettingsForm() {
  const visit = settingsVisit;
  const fields = settingsView.querySelectorAll('input');
  fields.forEach(field => { field.disabled = true; });
  loadDropCfg((cfg) => {
    if (visit !== settingsVisit || settingsDirty) return;
    fields.forEach(field => { field.disabled = dropCfgInitFailed; });
    savedCfg = cfg;
    writeSettingsFields(cfg);
    saveSettings.disabled = dropCfgInitFailed;
    if (!dropCfgInitFailed) document.getElementById('set-r0-low').focus();
  });
}

function writeSettingsFields(cfg) {
  search.value = '';
  for (let i = 0; i < 3; i++) {
    const range = (cfg.price_ranges || [])[i];
    for (const key of ['low', 'high', 'tol'])
      document.getElementById('set-r' + i + '-' + key).value = String(range?.[key] ?? '');
  }
  document.getElementById('set-max-threshold').value = cfg.max_value_threshold;
  excluded = new Set((Array.isArray(cfg.whitelist) ? cfg.whitelist : []).map(String));
  renderExceptions();
}

// Reset edits only the draft. Save is the sole action that changes active filters.
const resetSettings = document.getElementById('btn-reset-settings');
const saveSettings = document.getElementById('btn-save-settings');
resetSettings.addEventListener('click', () => {
  if (settingsSaving || resetSettings.disabled) return;
  clearSettingsFeedback();
  settingsView.querySelectorAll('input').forEach(field => { field.disabled = dropCfgInitFailed; });
  writeSettingsFields(DROP_DEFAULTS);
  saveSettings.disabled = dropCfgInitFailed;
  settingsDirty = true;
  settingsStatus.textContent = 'Defaults loaded. Save to apply.';
});

function settingsError(message, field) {
  settingsStatus.textContent = message;
  settingsStatus.dataset.state = 'error';
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', 'settings-status');
    field.focus();
  }
}

async function saveSettingsForm() {
  if (saveSettings.disabled) return;
  settingsVisit++;
  const price_ranges = [];
  for (let i = 0; i < 3; i++) {
    const fields = ['low', 'high', 'tol'].map(key => document.getElementById('set-r' + i + '-' + key));
    if (fields.every(field => !field.value && !field.validity?.badInput)) continue;
    const invalid = fields.find(field => !field.value || !Number.isFinite(Number(field.value)) || Number(field.value) < 0);
    if (invalid) { settingsError('Complete all three values in band ' + (i + 1) + '.', invalid); return; }
    const [low, high, tol] = fields.map(field => Number(field.value));
    if (high < low) { settingsError('High must be at least low in band ' + (i + 1) + '.', fields[1]); return; }
    price_ranges.push({ low, high, tol });
  }
  const maxField = document.getElementById('set-max-threshold');
  const maxT = maxField.value ? Number(maxField.value) : DROP_DEFAULTS.max_value_threshold;
  if (maxField.validity?.badInput || !Number.isFinite(maxT) || maxT <= 0) {
    settingsError('Enter a positive threshold.', maxField);
    return;
  }
  const whitelist = [...excluded];
  settingsSaving = true;
  resetSettings.disabled = saveSettings.disabled = true;
  settingsStatus.textContent = 'Saving…';
  settingsStatus.dataset.state = '';
  settingsDirty = false;
  try {
    await extensionApi.storage.local.set({ rcfDefaultTiersLoaded: true, rcfDropCfg: {
      ...savedCfg, max_value_threshold: maxT, price_ranges, whitelist,
    }});
    refreshOnBack = true;
    if (!settingsDirty) {
      settingsStatus.textContent = 'Saved.';
      settingsStatus.dataset.state = 'ready';
    }
  } catch {
    settingsDirty = true;
    settingsError('Could not save settings. Try again.');
  } finally {
    settingsSaving = resetSettings.disabled = saveSettings.disabled = false;
  }
}

document.getElementById('btn-settings').addEventListener('click', () => {
  if (settingsView.style.display !== 'none') { leaveSettings(); return; }
  openSettings();
});

function clearSettingsFeedback() {
  settingsStatus.textContent = '';
  settingsStatus.dataset.state = '';
  settingsView.querySelectorAll('[aria-invalid]').forEach(field => {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-errormessage');
  });
}

function openSettings() {
  settingsVisit++;
  mainView.style.display = 'none';
  settingsView.style.display = 'block';
  document.getElementById('export-title').hidden = true;
  document.getElementById('settings-title').hidden = false;
  btnSettings.hidden = true;
  btnSettings.setAttribute('aria-expanded', 'true');
  settingsDirty = false;
  clearSettingsFeedback();
  saveSettings.disabled = true;
  search.value = '';
  excluded.clear();
  renderExceptions();
  readChoices();
  fillSettingsForm();
}

// Leaving the form must never silently discard typed values.
settingsView.addEventListener('input', event => {
  if (event?.target === search) return;
  settingsVisit++;
  settingsDirty = true;
  clearSettingsFeedback();
});

function leaveSettings() {
  if (settingsSaving) return;
  if (settingsDirty && !confirm('Discard unsaved changes?')) return;
  choicesRequest++;
  settingsVisit++;
  settingsDirty = false;
  settingsView.style.display = 'none';
  mainView.style.display = 'block';
  document.getElementById('export-title').hidden = false;
  document.getElementById('settings-title').hidden = true;
  btnSettings.hidden = false;
  btnSettings.setAttribute('aria-expanded', 'false');
  btnSettings.focus();
  if (refreshOnBack) {
    refreshOnBack = false;
    doExport();
  }
}

document.getElementById('btn-close-settings').addEventListener('click', leaveSettings);

saveSettings.addEventListener('click', saveSettingsForm);

const dropCfgReady = initializeDropCfg().catch(() => {
  dropCfgInitFailed = true;
});

// Auto-fetch on open
doExport();
