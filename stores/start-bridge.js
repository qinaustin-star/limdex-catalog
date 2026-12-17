(() => {
  'use strict';
  if (location.pathname !== '/catalog' && location.pathname !== '/catalog/') return;
  const api = globalThis.browser || chrome;
  if (api.extension?.inIncognitoContext) return;
  let cancelled = false;
  function observe(changes, area) {
    if (area === 'local' && changes.rcfConsentV1) cancelled = true;
  }
  api.storage.onChanged.addListener(observe);
  api.storage.local.get('rcfConsentV1').then(saved => {
    if (!cancelled && saved.rcfConsentV1 === true) {
      // STORE_BRIDGE
    }
  }).catch(() => {}).finally(() => api.storage.onChanged.removeListener(observe));
})();
