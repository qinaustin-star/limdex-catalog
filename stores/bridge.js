// Only the isolated world reads extension settings. No requests from MAIN
// can change them, call extension APIs or supply code for evaluation.
(() => {
  'use strict';
  if (location.pathname !== '/catalog' && location.pathname !== '/catalog/') return;
  const api = globalThis.browser || chrome;
  const origin = location.origin;
  const maxItems = 50000;
  const pending = new Set();
  let revoked = false;
  let ready = false;
  let initialized = false;
  let generation = 0;
  let settingsChanged = false;
  let config;
  let catalog;
  let result;

  function validId(id) {
    if (typeof id === 'string' && (id.length > 16 || !/^[1-9][0-9]*$/.test(id))) return false;
    return (typeof id === 'number' || typeof id === 'string') &&
      Number.isSafeInteger(Number(id)) && Number(id) > 0;
  }

  function exportIds(message, sender, respond) {
    if (!ready || sender.id !== chrome.runtime.id || !['RCF_EXPORT_REQUEST', 'RCF_CHOICES_REQUEST'].includes(message?.type)) return false;
    const choicesOnly = message.type === 'RCF_CHOICES_REQUEST';
    function finish(reply) {
      clearTimeout(timer);
      pending.delete(finish);
      window.removeEventListener('message', receive);
      respond(reply);
    }
    function receive(event) {
      if (!ready || event.origin !== origin || event.source !== window ||
          event.data?.type !== (choicesOnly ? 'RCF_CHOICES_RESPONSE' : 'RCF_EXPORT_RESPONSE')) return;
      if (choicesOnly) {
        const rows = event.data.choices;
        if (!Array.isArray(rows) || rows.length > 10000) return finish({ error: 'invalid' });
        const choices = [];
        for (const row of rows) {
          if (!Array.isArray(row) || row.length !== 3 || !validId(row[0]) ||
              typeof row[1] !== 'string' || !row[1] || row[1].length > 160 ||
              typeof row[2] !== 'string' || row[2].length > 32) return finish({ error: 'invalid' });
          choices.push([String(row[0]), row[1], row[2]]);
        }
        return finish({ choices });
      }
      const { ids, error } = event.data;
      if (error === 'loading') return finish({ error: 'loading' });
      if (!Array.isArray(ids) || ids.length > maxItems) return finish({ error: 'invalid' });
      // Structured cloning also preserves extra properties on an array.
      // Return a fresh list so only the individually validated IDs cross.
      const verified = [];
      for (const id of ids) {
        if (!validId(id)) return finish({ error: 'invalid' });
        verified.push(id);
      }
      finish({ ids: verified });
    }
    const timer = setTimeout(() => finish({ error: 'timeout' }), 5000);
    pending.add(finish);
    window.addEventListener('message', receive);
    window.postMessage({ type: message.type }, origin);
    return true;
  }

  const DEFAULT_TIERS = Object.freeze([
    3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000,
    10000, 11000, 12000, 13000, 14000, 15000, 16000, 18000, 20000,
    22000, 24000, 26000, 28000, 30000, 32000, 35000, 38000, 40000,
    42000, 45000, 48000, 50000, 55000, 60000, 65000, 70000, 75000,
    80000, 85000, 90000, 95000, 100000,
  ]);

  function settings(value) {
    const { max_value_threshold: max = 100000, whitelist = [], price_ranges: bands = [
      { low: 0, high: 5000, tol: 50 },
      { low: 5001, high: 20000, tol: 100 },
      { low: 20001, high: 100000, tol: 200 },
    ] } = value || {};
    if (!Number.isFinite(max) || max <= 0 || !Array.isArray(whitelist) ||
        !Array.isArray(bands) || bands.length > 3 || !bands.every(b => b &&
          [b.low, b.high, b.tol].every(n => Number.isFinite(n) && n >= 0) && b.low <= b.high)) {
      return null;
    }
    return { max, bands, exceptions: new Set(whitelist.filter(validId).map(Number)) };
  }

  function isDrop([id, value, price, rap, projected]) {
    if (value > config.max || config.exceptions.has(id)) return false;
    // Largest configured tier strictly below the item's value.
    const tiers = DEFAULT_TIERS;
    let lo = 0, hi = tiers.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (tiers[mid] < value) lo = mid + 1;
      else hi = mid;
    }
    if (!lo) return false;
    const previous = tiers[lo - 1];
    let tolerance;
    for (const band of config.bands) {
      if (value >= band.low && value <= band.high) tolerance = band.tol;
    }
    if (tolerance === undefined) return false;
    if (projected) return price < previous;
    return (rap < previous && price < previous) ||
      price < previous - tolerance || rap < previous - tolerance;
  }

  function showResults() {
    if (!ready || !catalog ||
        document.getElementById('drop-detection-toggle')?.getAttribute('aria-pressed') !== 'true') return;
    // The page sees only the IDs to hide, or a null result if settings are invalid.
    if (!result) result = { type: 'RCF_DROP_RESULT', ids: config ? catalog.filter(isDrop).map(row => row[0]) : null };
    window.postMessage(result, origin);
  }

  function readCatalog(event) {
    if (!ready || event.source !== window || event.origin !== origin ||
        event.data?.type !== 'RCF_DROP_CHECK' ||
        document.getElementById('drop-detection-toggle')?.getAttribute('aria-pressed') !== 'true') return;
    // Freeze one numeric snapshot per document. Repeated page messages cannot
    // test arbitrary new prices or item lists against the user's preferences.
    if (!catalog) {
      const rows = event.data.rows;
      if (!Array.isArray(rows) || rows.length > maxItems) return;
      const ids = new Set();
      const snapshot = [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length !== 5) return;
        const [id, value, price, rap, projected] = row;
        if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id) ||
            !Number.isSafeInteger(value) || value <= 0 ||
            !Number.isSafeInteger(price) || price < 0 ||
            !Number.isSafeInteger(rap) || rap < 0 ||
            (projected !== 0 && projected !== 1)) return;
        ids.add(id);
        snapshot.push([id, value, price, rap, projected]);
      }
      catalog = snapshot;
    }
    showResults();
  }

  function pause() {
    ++generation;
    ready = false;
    config = result = undefined;
    for (const finish of pending) finish({ error: 'revoked' });
  }

  function revoke() {
    revoked = true;
    pause();
    catalog = undefined;
    api.storage.onChanged.removeListener(changed);
    chrome.runtime.onMessage.removeListener(exportIds);
    window.removeEventListener('message', readCatalog);
    window.removeEventListener('pagehide', hide, true);
    window.removeEventListener('pageshow', restore, true);
  }

  function changed(changes, area) {
    if (revoked || area !== 'local') return;
    if (changes.rcfConsentV1 && changes.rcfConsentV1.newValue !== true) return revoke();
    if (changes.rcfDropCfg) {
      settingsChanged = true;
      config = settings(changes.rcfDropCfg.newValue);
      result = undefined;
      showResults();
    }
  }

  // Frozen history entries can miss storage events. Suspend before freezing and
  // check consent again before reading preferences on Back or Forward.
  function hide(event) {
    if (event.isTrusted && event.persisted) pause();
  }

  function restore(event) {
    if (!event.isTrusted || !event.persisted || revoked) return;
    pause();
    activate(true);
  }

  async function activate(restoring) {
    const current = generation;
    settingsChanged = false;
    try {
      if (restoring) {
        const choice = await api.storage.local.get(['rcfConsentV1']);
        if (revoked || generation !== current) return;
        if (choice.rcfConsentV1 !== true) return revoke();
      }
      const saved = await api.storage.local.get(['rcfConsentV1', 'rcfDropCfg']);
      if (revoked || generation !== current) return;
      if (saved.rcfConsentV1 !== true) return revoke();
      if (!settingsChanged) config = settings(saved.rcfDropCfg);
      ready = true;
      if (initialized) return showResults();
      initialized = true;
      chrome.runtime.onMessage.addListener(exportIds);
      window.addEventListener('message', readCatalog);
      window.postMessage({ type: 'LIMDEX_FILTERS_READY' }, origin);
    } catch {
      if (generation === current) revoke();
    }
  }

  api.storage.onChanged.addListener(changed);
  window.addEventListener('pagehide', hide, true);
  window.addEventListener('pageshow', restore, true);
  activate(false);
})();
