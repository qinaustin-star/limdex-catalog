// Rolimons Custom Filters — isolated-world bridge
// Runs in the default ISOLATED world so it has access to chrome.runtime
// messaging (which MAIN-world scripts can't use). Relays export requests
// from the popup to the MAIN-world content script via window.postMessage,
// then forwards the response back to the popup.

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== 'RCF_EXPORT_REQUEST') return false;

  // Listen for the MAIN-world script's reply
  const handler = (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'RCF_EXPORT_RESPONSE') return;
    window.removeEventListener('message', handler);
    sendResponse({ ids: e.data.ids });
  };
  window.addEventListener('message', handler);

  // Ask the MAIN-world script to compute the export list
  window.postMessage({ type: 'RCF_EXPORT_REQUEST' }, '*');

  return true; // keep the message channel open for the async sendResponse
});
