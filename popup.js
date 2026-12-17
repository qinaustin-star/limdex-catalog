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
    if (request === exportRequest) setStatus('', 'Open or reload Rolimon’s Catalog.');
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
  tiers: [],
};

let dropCfgInitFailed = false;

async function readDefaultTiers() {
  const response = await fetch(extensionApi.runtime.getURL('Values.txt'));
  if (!response.ok) throw new Error('Bundled tiers unavailable');
  const tokens = (await response.text()).split(/[,\r\n]+/)
    .map(s => s.trim()).filter(Boolean);
  const tiers = tokens.map(Number);
  if (!tiers.length || tiers.some((n, i) =>
    !Number.isFinite(n) || n <= 0 || (i > 0 && n <= tiers[i - 1]))) {
    throw new Error('Invalid bundled tiers');
  }
  return tiers;
}

async function initializeDropCfg() {
  const keys = ['rcfDropCfg', 'rcfDefaultTiersLoaded'];
  const saved = await extensionApi.storage.local.get(keys);
  if (saved.rcfDefaultTiersLoaded) return;

  let cfg = saved.rcfDropCfg;
  if (cfg === undefined) {
    let legacy;
    try {
      legacy = JSON.parse(localStorage.getItem('rcf_drop_cfg'));
    } catch (e) {}
    if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
      cfg = Object.assign({}, DROP_DEFAULTS, legacy);
      await extensionApi.storage.local.set({ rcfDropCfg: cfg });
    }
  }
  if (cfg && Array.isArray(cfg.tiers) && cfg.tiers.length) {
    await extensionApi.storage.local.set({ rcfDefaultTiersLoaded: true });
    return;
  }

  const tiers = await readDefaultTiers();

  // Recheck after reading the file so a concurrent settings save wins.
  const latest = await extensionApi.storage.local.get(keys);
  if (latest.rcfDefaultTiersLoaded) return;
  const current = Object.assign({}, DROP_DEFAULTS, latest.rcfDropCfg || cfg);
  const changes = { rcfDefaultTiersLoaded: true };
  if (!Array.isArray(current.tiers) || !current.tiers.length) {
    changes.rcfDropCfg = Object.assign({}, current, { tiers });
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
    settingsStatus.textContent = 'Could not load bundled tiers.';
    settingsStatus.dataset.state = 'error';
  }
  cb(Object.assign({}, DROP_DEFAULTS, cfg || {}));
}

const settingsStatus  = document.getElementById('settings-status');

function fillSettingsForm() {
  const visit = settingsVisit;
  loadDropCfg((cfg) => {
    if (visit !== settingsVisit || settingsDirty) return;
    writeSettingsFields(cfg);
  });
}

function writeSettingsFields(cfg) {
  document.getElementById('set-tiers').value = (cfg.tiers || []).join(', ');
  for (let i = 0; i < 3; i++) {
    const range = (cfg.price_ranges || [])[i];
    for (const key of ['low', 'high', 'tol'])
      document.getElementById('set-r' + i + '-' + key).value = String(range?.[key] ?? '');
  }
  document.getElementById('set-max-threshold').value = cfg.max_value_threshold;
  document.getElementById('set-whitelist').value = (cfg.whitelist || []).join(', ');
}

// Reset edits only the draft. Save is the sole action that changes active filters.
const resetSettings = document.getElementById('btn-reset-settings');
const saveSettings = document.getElementById('btn-save-settings');
resetSettings.addEventListener('click', async () => {
  if (settingsSaving || resetSettings.disabled) return;
  const visit = settingsVisit;
  resetSettings.disabled = saveSettings.disabled = true;
  try {
    const tiers = await readDefaultTiers();
    if (visit !== settingsVisit) return;
    clearSettingsFeedback();
    writeSettingsFields({ ...DROP_DEFAULTS, tiers });
    settingsDirty = true;
    settingsStatus.textContent = 'Defaults loaded. Save to apply.';
  } catch {
    if (visit === settingsVisit) settingsError('Could not load defaults.');
  } finally {
    resetSettings.disabled = saveSettings.disabled = false;
  }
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
  const tiersField = document.getElementById('set-tiers');
  const tiers = tiersField.value.split(/[,\r\n]+/).map(s => s.trim()).filter(Boolean).map(Number);
  if (tiers.some((value, i) => !Number.isFinite(value) || value <= 0 || (i > 0 && value <= tiers[i - 1]))) {
    settingsError('Enter positive tiers in ascending order.', tiersField);
    return;
  }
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
  const whitelist = document.getElementById('set-whitelist').value.split(',').map(s => s.trim()).filter(Boolean);
  settingsSaving = true;
  resetSettings.disabled = saveSettings.disabled = true;
  settingsStatus.textContent = 'Saving…';
  settingsStatus.dataset.state = '';
  settingsDirty = false;
  try {
    await extensionApi.storage.local.set({ rcfDefaultTiersLoaded: true, rcfDropCfg: {
      max_value_threshold: maxT, price_ranges, whitelist, tiers,
    }});
    if (!settingsDirty) {
      settingsStatus.textContent = 'Saved.';
      settingsStatus.dataset.state = 'ready';
    }
  } catch {
    settingsDirty = true;
    settingsError('Could not save thresholds. Try again.');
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
  fillSettingsForm();
  document.getElementById('set-tiers').focus();
}

// Leaving the form must never silently discard typed values.
settingsView.addEventListener('input', () => {
  settingsVisit++;
  settingsDirty = true;
  clearSettingsFeedback();
});

function leaveSettings() {
  if (settingsSaving) return;
  if (settingsDirty && !confirm('Discard unsaved threshold changes?')) return;
  settingsVisit++;
  settingsDirty = false;
  settingsView.style.display = 'none';
  mainView.style.display = 'block';
  document.getElementById('export-title').hidden = false;
  document.getElementById('settings-title').hidden = true;
  btnSettings.hidden = false;
  btnSettings.setAttribute('aria-expanded', 'false');
  btnSettings.focus();
}

document.getElementById('btn-close-settings').addEventListener('click', leaveSettings);

saveSettings.addEventListener('click', saveSettingsForm);

const dropCfgReady = initializeDropCfg().catch(() => {
  dropCfgInitFailed = true;
});

// Auto-fetch on open
doExport();
