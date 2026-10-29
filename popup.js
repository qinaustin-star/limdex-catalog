// Rolimons Custom Filters — popup script

const statusEl      = document.getElementById('status');
const statusText    = document.getElementById('status-text');
const outputEl      = document.getElementById('output');
const countBadge    = document.getElementById('count-badge');
const btnCopy       = document.getElementById('btn-copy');
const btnDownload   = document.getElementById('btn-download');
const btnAppExport  = document.getElementById('btn-app-export');
const customInput   = document.getElementById('custom-divider');
const btnSettings   = document.getElementById('btn-settings');
const settingsView  = document.getElementById('settings-view');
const mainView      = document.getElementById('main-view');

let settingsDirty = false;

// --- divider state ---
let currentPreset = 'newline'; // active preset key
let rawIds = [];               // last fetched ID array, re-joined on divider change
let lastFilters = null;        // filter snapshot accompanying the last export

function getDivider() {
  if (currentPreset === 'newline') return '\n';
  if (currentPreset === 'tab')     return '\t';
  // custom: use whatever is in the textbox, default to newline if empty
  return customInput.value.length > 0 ? customInput.value : '\n';
}

function renderOutput() {
  if (rawIds.length === 0) return;
  outputEl.value = rawIds.join(getDivider());
}

// --- preset buttons ---
document.querySelectorAll('.preset').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.preset').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentPreset = btn.dataset.value;
    customInput.style.display = currentPreset === 'custom' ? 'block' : 'none';
    renderOutput();
  });
});

// Re-render live as user types a custom divider
customInput.addEventListener('input', () => {
  if (currentPreset === 'custom') renderOutput();
});

// --- status / results helpers ---
function setStatus(type, text) {
  statusEl.className = 'status ' + type;
  statusText.textContent = text;
}

function setResults(ids, filters) {
  rawIds = ids;
  lastFilters = filters || null;

  if (!ids || ids.length === 0) {
    setStatus('error', 'No items matched the current filters.');
    outputEl.value = '';
    countBadge.style.display = 'none';
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    btnAppExport.disabled = true;
    return;
  }

  renderOutput();
  countBadge.textContent = 'Preview: ' + ids.length;
  countBadge.style.display = 'inline';
  setStatus('ready', ids.length + ' item ID' + (ids.length !== 1 ? 's' : '') + ' ready to export.');
  btnCopy.disabled = false;
  btnDownload.disabled = false;
  btnAppExport.disabled = false;
}

// --- fetch from content script ---
async function doExport() {
  setStatus('loading', 'Fetching filtered items…');
  outputEl.value = '';
  countBadge.style.display = 'none';
  btnCopy.disabled = true;
  btnDownload.disabled = true;

  let tabs;
  try {
    tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    setStatus('error', 'Could not query active tab.');
    return;
  }

  const tab = tabs[0];
  if (!tab) {
    setStatus('error', 'Could not find active tab.');
    return;
  }

  if (tab.url && !tab.url.includes('rolimons.com/catalog')) {
    setStatus('error', 'Navigate to rolimons.com/catalog first.');
    return;
  }

  chrome.tabs.sendMessage(tab.id, { type: 'RCF_EXPORT_REQUEST' }, (response) => {
    if (chrome.runtime.lastError) {
      setStatus('error', 'Extension not ready — reload the catalog page.');
      return;
    }

    if (!response || !Array.isArray(response.ids)) {
      setStatus('error', 'Unexpected response from page.');
      return;
    }

    setResults(response.ids, response.filters);
  });
}

// --- App Export: native messaging -> Rolimons App config.json ---
// Sends the raw ID list plus the current filter snapshot to the native host,
// which stages both into the sibling Rolimons App's adurite.pending_app_export
// (the App's Deals tab then Load/Unload/Load-filters from there).
btnAppExport.addEventListener('click', () => {
  if (!rawIds.length) return;
  const prev = btnAppExport.textContent;
  btnAppExport.disabled = true;
  setStatus('loading', 'Staging IDs…');
  try {
    chrome.runtime.sendNativeMessage('rolimons_sync',
      { snipe_item_ids: rawIds.map(Number), filters: lastFilters }, (response) => {
        btnAppExport.disabled = false;
        if (chrome.runtime.lastError) {
          setStatus('error',
            "Chrome couldn't communicate with the export host. If it isn't installed, " +
            'run install_host.bat in the Rolimons Extension folder with this extension\'s ID, ' +
            'then restart Chrome and reload the extension. If already installed, check its ' +
            'registration and launcher.');
          return;
        }
        if (response && response.ok) {
          setStatus('ready', response.count + ' IDs staged — not applied. ' +
            'Open Rolimons App → Deals → Extension → Load.');
        } else {
          setStatus('error', 'App sync failed: ' + ((response && response.error) || 'unknown error'));
        }
      });
  } catch (e) {
    btnAppExport.disabled = false;
    setStatus('error', 'App sync failed: ' + e);
  }
});

// --- copy & download ---
btnCopy.addEventListener('click', async () => {
  if (!outputEl.value) return;
  try {
    await navigator.clipboard.writeText(outputEl.value);
    const orig = btnCopy.textContent;
    btnCopy.textContent = 'Copied!';
    setTimeout(() => { btnCopy.textContent = orig; }, 1500);
  } catch {
    outputEl.select();
    document.execCommand('copy');
  }
});

btnDownload.addEventListener('click', () => {
  if (!outputEl.value) return;
  const blob = new Blob([outputEl.value], { type: 'text/plain' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = 'rolimons-export-' + new Date().toISOString().slice(0, 10) + '.txt';
  a.click();
  URL.revokeObjectURL(url);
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

function loadDropCfg(cb) {
  chrome.storage.local.get('rcfDropCfg', (res) => {
    if (chrome.runtime.lastError) { cb(Object.assign({}, DROP_DEFAULTS)); return; }
    const cfg = res && res.rcfDropCfg;
    cb(cfg && typeof cfg === 'object' ? Object.assign({}, DROP_DEFAULTS, cfg)
                                      : Object.assign({}, DROP_DEFAULTS));
  });
}

const dropEnabledEl   = document.getElementById('set-drop-enabled');
const dropEnabledHint = document.getElementById('drop-enabled-hint');
const settingsStatus  = document.getElementById('settings-status');

// Is a catalog tab actually open right now? Decides whether the toggle's
// effect text says "active" or "applies next time you open it".
function refreshDropHint() {
  chrome.tabs.query({ url: '*://www.rolimons.com/catalog*' }, (tabs) => {
    const open = tabs && tabs.length > 0;
    dropEnabledHint.textContent = dropEnabledEl.checked
      ? (open ? 'On — active on the catalog page.' : 'On — applies when you open the catalog.')
      : 'Off.';
  });
}

// The toggle applies instantly (it is not part of the Save/discard form).
dropEnabledEl.addEventListener('change', () => {
  const on = dropEnabledEl.checked;
  if (!on) {
    chrome.storage.local.set({ rcfDropEnabled: false }, refreshDropHint);
    return;
  }
  // Content.js refuses to enable with no tiers — refuse here too so the
  // stored flag can never disagree with what the page will actually do.
  loadDropCfg((cfg) => {
    if (!cfg.tiers || !cfg.tiers.length) {
      dropEnabledEl.checked = false;
      settingsStatus.textContent = 'Enter ascending value tiers, Save thresholds, then enable.';
      settingsStatus.style.color = '#ea868f';
      return;
    }
    chrome.storage.local.set({ rcfDropEnabled: true }, refreshDropHint);
  });
});

function fillSettingsForm() {
  chrome.storage.local.get('rcfDropEnabled', (res) => {
    dropEnabledEl.checked = !!(res && res.rcfDropEnabled);
    refreshDropHint();
  });
  loadDropCfg((cfg) => {
    document.getElementById('set-tiers').value = (cfg.tiers || []).join(', ');
    (cfg.price_ranges || []).slice(0, 3).forEach((r, i) => {
      document.getElementById('set-r' + i + '-low').value = r.low;
      document.getElementById('set-r' + i + '-high').value = r.high;
      document.getElementById('set-r' + i + '-tol').value = r.tol;
    });
    document.getElementById('set-max-threshold').value = cfg.max_value_threshold;
    document.getElementById('set-whitelist').value = (cfg.whitelist || []).join(', ');
  });
}

function saveSettingsForm() {
  const status = document.getElementById('settings-status');
  const tiers = document.getElementById('set-tiers').value
    .split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n) && n > 0);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i] <= tiers[i - 1]) {
      status.textContent = 'Tiers must be strictly ascending (e.g. 100, 500, 1000).';
      status.style.color = '#ea868f';
      return;
    }
  }
  const price_ranges = [];
  for (let i = 0; i < 3; i++) {
    const low = Number(document.getElementById('set-r' + i + '-low').value);
    const high = Number(document.getElementById('set-r' + i + '-high').value);
    const tol = Number(document.getElementById('set-r' + i + '-tol').value);
    if ([low, high, tol].every(Number.isFinite) && tol >= 0)
      price_ranges.push({ low, high, tol });
  }
  const maxT = Number(document.getElementById('set-max-threshold').value);
  const whitelist = document.getElementById('set-whitelist').value
    .split(',').map(s => s.trim()).filter(Boolean);
  chrome.storage.local.set({ rcfDropCfg: {
    max_value_threshold: Number.isFinite(maxT) && maxT > 0 ? maxT : 100000,
    price_ranges,
    whitelist,
    tiers,
  }});
  status.textContent = 'Saved.';
  status.style.color = '#75b798';
  settingsDirty = false;
}

document.getElementById('btn-settings').addEventListener('click', () => {
  if (settingsView.style.display !== 'none') { leaveSettings(); return; }
  openSettings();
});

function openSettings() {
  mainView.style.display = 'none';
  settingsView.style.display = 'block';
  btnSettings.setAttribute('aria-expanded', 'true');
  settingsDirty = false;
  fillSettingsForm();
}

// Leaving the form must never silently discard typed values.
settingsView.addEventListener('input', (e) => {
  // The Enabled checkbox saves itself on change — not a discardable field.
  if (e.target === dropEnabledEl) return;
  settingsDirty = true;
});

function leaveSettings() {
  if (settingsDirty && !confirm('Discard unsaved threshold changes?')) return;
  settingsDirty = false;
  settingsView.style.display = 'none';
  mainView.style.display = 'block';
  btnSettings.setAttribute('aria-expanded', 'false');
}

document.getElementById('btn-close-settings').addEventListener('click', leaveSettings);

document.getElementById('btn-save-settings').addEventListener('click', saveSettingsForm);

// One-time migration: anything saved before v1.2.1 lived in the popup's own
// localStorage (invisible to the page) — move it into chrome.storage.
(function migrateOldDropCfg() {
  chrome.storage.local.get('rcfDropCfg', (res) => {
    if (chrome.runtime.lastError) return;
    if (res && res.rcfDropCfg !== undefined) return; // already migrated/saved
    try {
      const raw = localStorage.getItem('rcf_drop_cfg');
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg && typeof cfg === 'object')
          chrome.storage.local.set({ rcfDropCfg: Object.assign({}, DROP_DEFAULTS, cfg) });
      }
    } catch (e) {}
  });
})();

// Auto-fetch on open
doExport();