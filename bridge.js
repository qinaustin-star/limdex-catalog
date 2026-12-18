// The companion popup may stage these values only after the user chooses Stage.
// Keep numeric item IDs and known site preference keys. Never relay arbitrary objects.
(() => {
  'use strict';
  if (location.pathname !== '/catalog' && location.pathname !== '/catalog/') return;
  const api = globalThis.browser || chrome;
  const origin = location.origin;

  function validId(id) {
    if (typeof id === 'string' && !/^[1-9][0-9]{0,15}$/.test(id)) return false;
    return (typeof id === 'number' || typeof id === 'string') &&
      Number.isSafeInteger(Number(id)) && Number(id) > 0;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !['RCF_EXPORT_REQUEST', 'RCF_CHOICES_REQUEST'].includes(message?.type)) return false;
    const choicesOnly = message.type === 'RCF_CHOICES_REQUEST';
    function finish(reply) {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      respond(reply);
    }
    function receive(event) {
      if (event.origin !== origin || event.source !== window ||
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
      if (!Array.isArray(ids) || ids.length > 50000) return finish({ error: 'invalid' });
      for (const id of ids) {
        if (!validId(id)) return finish({ error: 'invalid' });
      }
      const filters = {};
      const entries = Object.entries(event.data.filters || {});
      if (entries.length > 100) return finish({ error: 'invalid' });
      for (const [key, value] of entries) {
        if (/^rcf_(?:(?:native_btn|native_txt|premium|custom)_[\w-]+|deleted_items|drop_cfg|drop_enabled)$/.test(key)
            && typeof value === 'string') filters[key] = value;
      }
      if (JSON.stringify(filters).length > 65536) return finish({ error: 'invalid' });
      finish({ ids, filters });
    }
    const timer = setTimeout(() => finish({ error: 'timeout' }), 5000);
    window.addEventListener('message', receive);
    window.postMessage({ type: message.type }, origin);
    return true;
  });

  // Mirror only the drop settings the page needs. Saved lists stay on that origin.
  function apply(values) {
    try {
      if (values.rcfDropCfg) {
        localStorage.setItem('rcf_drop_cfg', JSON.stringify(values.rcfDropCfg));
        if (typeof values.rcfDropEnabled !== 'boolean') {
          window.postMessage({ type: 'RCF_DROP_CONFIG', from: 'bridge' }, origin);
        }
      }
      if (typeof values.rcfDropEnabled === 'boolean') {
        localStorage.setItem('rcf_drop_enabled', String(values.rcfDropEnabled));
        window.postMessage({ type: 'RCF_DROP_STATE', from: 'bridge',
          enabled: values.rcfDropEnabled }, origin);
      }
    } catch {
      // The user may have disabled site storage.
    }
  }
  const keys = ['rcfDropCfg', 'rcfDropEnabled'];
  api.storage.local.get(keys).then(apply).catch(() => {});
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const values = {};
    for (const key of keys) {
      if (changes[key] && changes[key].oldValue !== changes[key].newValue) {
        values[key] = changes[key].newValue;
      }
    }
    apply(values);
  });
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== origin) return;
    const data = event.data;
    if (data?.type === 'RCF_DROP_STATE' && data.from === 'page' && typeof data.enabled === 'boolean') {
      api.storage.local.set({ rcfDropEnabled: data.enabled }).catch(() => {});
    }
  });
})();
