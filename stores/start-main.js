// The page owns this execution world. It never decides extension consent or gets API access.
// The isolated bridge controls extension data, exports and permission to use saved rules.
(() => {
  'use strict';
  if (location.pathname !== '/catalog' && location.pathname !== '/catalog/') return;
  function begin(event) {
    if (event.source !== window || event.origin !== location.origin ||
        event.data?.type !== 'LIMDEX_FILTERS_READY') return;
    window.removeEventListener('message', begin);
    startFilters();
  }
  window.addEventListener('message', begin);
  function startFilters() {
    // STORE_FILTERS
  }
})();
