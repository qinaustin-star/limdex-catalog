// A storage error leaves the popup locked. Never query the active tab to show the disclosure.
(() => {
  'use strict';
  const api = globalThis.browser || chrome;
  const key = 'rcfConsentV1';
  const consent = document.getElementById('consent');
  const status = document.getElementById('consent-status');
  const allow = document.getElementById('allow-filtering');
  const decline = document.getElementById('not-now');
  const off = document.getElementById('turn-off');
  const main = document.getElementById('main-view');
  const error = document.getElementById('access-status');
  let active = false;
  let saving = false;
  let leaving = false;
  let revision = 0;

  function showChoice(message) {
    consent.hidden = false;
    status.textContent = message;
  }

  function start() {
    if (active || leaving) return;
    active = true;
    consent.hidden = true;
    main.hidden = false;
    document.querySelector('.theme-picker').hidden = false;
    document.getElementById('btn-settings').hidden = false;
    // Only load the packaged popup after consent. No saved settings are read before this point.
    const script = document.createElement('script');
    script.src = 'popup.js';
    script.onerror = () => { error.textContent = 'Could not load the popup. Reopen it to try again.'; };
    document.body.appendChild(script);
  }

  function stop() {
    if (leaving) return;
    leaving = true;
    document.body.hidden = true;
    // Reload the document so no listeners, IDs or pending saves survive in this popup.
    location.replace('popup.html?off');
  }

  async function change(enabled) {
    if (saving) return;
    saving = true;
    ++revision;
    allow.disabled = decline.disabled = off.disabled = true;
    try {
      await api.storage.local.set({ [key]: enabled });
      if (enabled) start();
      else stop();
    } catch {
      (enabled ? status : error).textContent = enabled
        ? 'Could not save your choice. Filtering is still off.'
        : 'Could not turn off filtering. Try again or disable the extension.';
    } finally {
      saving = false;
      allow.disabled = decline.disabled = off.disabled = false;
    }
  }

  decline.addEventListener('click', () => {
    status.textContent = 'Filtering is off. You can allow it here later.';
  });
  allow.addEventListener('click', () => change(true));
  off.addEventListener('click', () => change(false));
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    ++revision;
    if (changes[key].newValue !== true && active) {
      stop();
    } else if (changes[key].newValue === true) start();
    else showChoice('Filtering is off. Reload any open catalog tabs.');
  });
  const initial = revision;
  api.storage.local.get(key).then(saved => {
    if (revision !== initial) return;
    if (saved[key] === true) start();
    else showChoice(location.search === '?off' ? 'Filtering is off. Reload any open catalog tabs.' : '');
  }).catch(() => showChoice('Cannot read your choice. Filtering is off.'));
})();
