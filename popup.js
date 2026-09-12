// Rolimons Custom Filters — popup script

const statusEl      = document.getElementById('status');
const statusText    = document.getElementById('status-text');
const outputEl      = document.getElementById('output');
const countBadge    = document.getElementById('count-badge');
const btnCopy       = document.getElementById('btn-copy');
const btnDownload   = document.getElementById('btn-download');
const btnAppExport  = document.getElementById('btn-app-export');
const customInput   = document.getElementById('custom-divider');

// --- divider state ---
let currentPreset = 'newline'; // active preset key
let rawIds = [];               // last fetched ID array, re-joined on divider change
let rawNames = {};             // id -> item name (for the export filter)
let exportQuery = '';          // filter text; only matches within the export

function getDivider() {
  if (currentPreset === 'newline') return '\n';
  if (currentPreset === 'tab')     return '\t';
  // custom: use whatever is in the textbox, default to newline if empty
  return customInput.value.length > 0 ? customInput.value : '\n';
}

// The filter narrows the CURRENT export only — it can never surface an item
// that didn't pass the catalog filters.
function getFilteredIds() {
  if (!exportQuery) return rawIds;
  const q = exportQuery.toLowerCase();
  return rawIds.filter(id => {
    const name = (rawNames[String(id)] || '').toLowerCase();
    return name.includes(q) || String(id).includes(q);
  });
}

function renderOutput() {
  if (rawIds.length === 0) return;
  outputEl.value = getFilteredIds().join(getDivider());
}

// --- export filter box ---
const exportSearch = document.getElementById('export-search');
exportSearch.addEventListener('input', () => {
  exportQuery = exportSearch.value.trim();
  renderOutput();
  const n = getFilteredIds().length;
  if (rawIds.length && n !== rawIds.length) {
    countBadge.textContent = n + ' of ' + rawIds.length + ' items';
  } else if (rawIds.length) {
    countBadge.textContent = rawIds.length + ' item' + (rawIds.length !== 1 ? 's' : '');
  }
});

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

function setResults(ids, names) {
  rawIds = ids;
  rawNames = names || {};
  exportSearch.style.display = ids && ids.length ? 'block' : 'none';

  if (!ids || ids.length === 0) {
    exportSearch.value = '';
    exportQuery = '';
    setStatus('error', 'No items matched the current filters.');
    outputEl.value = '';
    countBadge.style.display = 'none';
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    btnAppExport.disabled = true;
    return;
  }

  renderOutput();
  countBadge.textContent = ids.length + ' item' + (ids.length !== 1 ? 's' : '');
  countBadge.style.display = 'inline';
  setStatus('ready', 'Ready — ' + ids.length + ' item' + (ids.length !== 1 ? 's' : '') + ' exported.');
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

    setResults(response.ids, response.names);
  });
}

// --- App Export: native messaging -> Rolimons App config.json ---
// Sends the raw ID list to the native host, which writes it into the
// sibling Rolimons App's adurite.snipe_item_ids (replaces the list).
btnAppExport.addEventListener('click', () => {
  const ids = getFilteredIds();
  if (!ids.length) return;
  const prev = btnAppExport.textContent;
  btnAppExport.disabled = true;
  setStatus('loading', 'Sending to Rolimons App…');
  try {
    chrome.runtime.sendNativeMessage('rolimons_sync',
      { snipe_item_ids: ids.map(Number) }, (response) => {
        btnAppExport.disabled = false;
        if (chrome.runtime.lastError) {
          setStatus('error',
            'Native host not installed — run install_host.bat in the extension folder, then restart Chrome.');
          return;
        }
        if (response && response.ok) {
          setStatus('ready', 'Sent ' + response.count + ' item' +
            (response.count !== 1 ? 's' : '') + ' to the Rolimons App snipe list.');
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

function fillSettingsForm() {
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
}

document.getElementById('btn-settings').addEventListener('click', () => {
  document.getElementById('main-view').style.display = 'none';
  document.getElementById('settings-view').style.display = 'block';
  fillSettingsForm();
});

document.getElementById('btn-close-settings').addEventListener('click', () => {
  document.getElementById('settings-view').style.display = 'none';
  document.getElementById('main-view').style.display = 'block';
});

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