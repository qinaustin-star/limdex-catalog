// The catalog owns its on/off switch. The isolated bridge owns all settings.
const toggleKey = 'rcf_drop_enabled';
let dropPending = false;
let dropHidden = null;

function setupDropToggle(button) {
  let timeout, requestedByUser = false;

  function render(on) {
    button.classList.toggle('btn-primary', !on);
    button.classList.toggle('btn-secondary', on);
    button.setAttribute('aria-pressed', String(on));
  }

  function refresh() {
    window.repagination_required = true;
    window.filter_control_handler();
  }

  function stop(save) {
    clearTimeout(timeout);
    dropPending = false;
    dropHidden = null;
    render(false);
    if (save) localStorage.setItem(toggleKey, 'false');
  }

  function start(byUser) {
    const rows = [];
    const seen = new Set();
    let count = 0;
    for (const key in window.item_details) {
      if (++count > 50000) {
        stop(true);
        if (byUser) alert('Too many catalog items for Drop Detection.');
        return;
      }
      const item = window.item_details[key];
      if (!Array.isArray(item)) continue;
      const id = item[25], price = item[5], rap = item[8];
      const value = item[16] > 0 ? item[16] : item[22];
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id) ||
          !Number.isSafeInteger(price) || price < 0 ||
          !Number.isSafeInteger(rap) || rap < 0 ||
          !Number.isSafeInteger(value) || value <= 0) continue;
      seen.add(id);
      rows.push([id, value, price, rap, item[19] === 1 ? 1 : 0]);
    }

    render(true);
    dropPending = true;
    requestedByUser = byUser;
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      stop(false);
      refresh();
      if (byUser) alert('Drop Detection is unavailable. Reload the catalog and try again.');
    }, 5000);
    window.postMessage({ type: 'RCF_DROP_CHECK', rows }, location.origin);
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin ||
        event.data?.type !== 'RCF_DROP_RESULT' || (!dropPending && !dropHidden)) return;
    const ids = event.data.ids;
    if (ids === null) {
      const warn = dropPending && requestedByUser;
      stop(true);
      if (warn) alert('Set your value tiers in the extension popup settings (gear) first.');
    } else {
      if (!Array.isArray(ids) || ids.length > 50000 ||
          !ids.every(id => Number.isSafeInteger(id) && id > 0)) return;
      clearTimeout(timeout);
      dropHidden = new Set(ids);
      if (dropPending && requestedByUser) localStorage.setItem(toggleKey, 'true');
      dropPending = false;
    }
    refresh();
  });

  button.addEventListener('click', () => {
    if (dropPending || dropHidden) {
      stop(true);
      refresh();
    } else start(true);
  });

  // A storage event is scoped to this site's storage partition, including
  // Firefox containers. Never copy this switch to extension-wide storage.
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage || (event.key !== toggleKey && event.key !== null)) return;
    if (localStorage.getItem(toggleKey) === 'true') {
      if (!dropPending && !dropHidden) start(false);
    } else {
      stop(false);
      refresh();
    }
  });
  if (localStorage.getItem(toggleKey) === 'true') start(false);
  return () => stop(true);
}
