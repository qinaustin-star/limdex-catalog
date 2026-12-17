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
    if (e.data.error === 'loading') sendResponse({ error: 'loading' });
    else sendResponse({ ids: e.data.ids, filters: e.data.filters });
  };
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    window.removeEventListener('message', handler);
    sendResponse({ error: 'timeout' });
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
  // Same pattern for the on/off flag: the popup writes intent to
  // chrome.storage even when no catalog page is open; we land it in the
  // page's localStorage (read by content.js at buildUi) and also push a live
  // message so an already-open page applies it immediately.
  chrome.storage.local.get('rcfDropEnabled', (res) => {
    if (chrome.runtime.lastError) return;
    const on = !!(res && res.rcfDropEnabled);
    try { localStorage.setItem('rcf_drop_enabled', String(on)); } catch (e) {}
    window.postMessage({ type: 'RCF_DROP_STATE', from: 'bridge', enabled: on }, '*');
  });
}

if (chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.rcfDropCfg) {
      try { localStorage.setItem('rcf_drop_cfg', JSON.stringify(changes.rcfDropCfg.newValue)); }
      catch (e) {}
    }
    if (changes.rcfDropEnabled) {
      const on = !!changes.rcfDropEnabled.newValue;
      try { localStorage.setItem('rcf_drop_enabled', String(on)); } catch (e) {}
      window.postMessage({ type: 'RCF_DROP_STATE', from: 'bridge', enabled: on }, '*');
    }
  });
}

// The page's own toggle announces flips back through postMessage — write them
// into chrome.storage so the popup shows the same state next time it opens.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;
  if (e.data.type === 'RCF_DROP_STATE' && e.data.from === 'page') {
    chrome.storage.local.set({ rcfDropEnabled: !!e.data.enabled });
  }
});
syncDropCfg();
