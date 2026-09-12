// Rolimons Custom Filters — popup script

const statusEl      = document.getElementById('status');
const statusText    = document.getElementById('status-text');
const outputEl      = document.getElementById('output');
const countBadge    = document.getElementById('count-badge');
const btnCopy       = document.getElementById('btn-copy');
const btnDownload   = document.getElementById('btn-download');
const customInput   = document.getElementById('custom-divider');

// --- divider state ---
let currentPreset = 'newline'; // active preset key
let rawIds = [];               // last fetched ID array, re-joined on divider change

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

function setResults(ids) {
  rawIds = ids;

  if (!ids || ids.length === 0) {
    setStatus('error', 'No items matched the current filters.');
    outputEl.value = '';
    countBadge.style.display = 'none';
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    return;
  }

  renderOutput();
  countBadge.textContent = ids.length + ' item' + (ids.length !== 1 ? 's' : '');
  countBadge.style.display = 'inline';
  setStatus('ready', 'Ready — ' + ids.length + ' item' + (ids.length !== 1 ? 's' : '') + ' exported.');
  btnCopy.disabled = false;
  btnDownload.disabled = false;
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

    setResults(response.ids);
  });
}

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

// Auto-fetch on open
doExport();