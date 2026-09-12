// Rolimons Custom Filters — isolated-world bridge
// Runs in the default ISOLATED world so it has access to chrome.runtime
// messaging (which MAIN-world scripts can't use). Relays export requests
// from the popup to the MAIN-world content script via window.postMessage,
// then forwards the response back to the popup.

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'RCF_EXPORT_REQUEST') return false;

  // Listen for the MAIN-world script's reply (with a timeout backstop so a
  // never-answered request can't leak a listener forever)
  let settled = false;
  const handler = (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'RCF_EXPORT_RESPONSE') return;
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    window.removeEventListener('message', handler);
    sendResponse({ ids: e.data.ids, names: e.data.names });
  };
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    window.removeEventListener('message', handler);
  }, 10000);
  window.addEventListener('message', handler);

  // Ask the MAIN-world script to compute the export list
  window.postMessage({ type: 'RCF_EXPORT_REQUEST' }, '*');

  return true; // keep the message channel open for the async sendResponse
});

// Sync the gear settings (saved in chrome.storage.local by the popup) into
// the page's localStorage so the MAIN-world content.js can read
// rcf_drop_cfg — the popup's own localStorage is a different origin and
// invisible to the page.
function syncDropCfg() {
  chrome.storage.local.get('rcfDropCfg', (res) => {
    if (chrome.runtime.lastError) return;
    if (res && res.rcfDropCfg !== undefined) {
      try {
        localStorage.setItem('rcf_drop_cfg', JSON.stringify(res.rcfDropCfg));
      } catch (e) {}
    }
  });
}

if (chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.rcfDropCfg) {
      try { localStorage.setItem('rcf_drop_cfg', JSON.stringify(changes.rcfDropCfg.newValue)); }
      catch (e) {}
    }
  });
}
syncDropCfg();
