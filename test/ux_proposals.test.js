'use strict';
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const EXT_DIR = process.env.RCF_EXT_DIR || path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(EXT_DIR, f), 'utf8');

function makeEl(id) {
  const el = {
    id: id || '', children: [], listeners: {}, dataset: {}, style: {},
    className: '', textContent: '', value: '', title: '', innerHTML: '',
    checked: false, disabled: false, _classes: new Set(), _attrs: {},
    classList: {
      add: (...cs) => cs.forEach((c) => el._classes.add(c)),
      remove: (...cs) => cs.forEach((c) => el._classes.delete(c)),
      toggle: (c, force) => {
        const on = force === undefined ? !el._classes.has(c) : !!force;
        if (on) el._classes.add(c); else el._classes.delete(c);
        return on;
      },
      contains: (c) => el._classes.has(c),
    },
    setAttribute: (k, v) => { el._attrs[k] = String(v); },
    getAttribute: (k) => el._attrs[k],
    addEventListener: (t, fn) => { (el.listeners[t] = el.listeners[t] || []).push(fn); },
    replaceChildren() { el.children = []; },
    appendChild: (c) => { el.children.push(c); return c; },
    insertBefore: (c) => { el.children.push(c); return c; },
    focus: () => { el._focused = true; },
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
    click: () => (el.listeners.click || []).forEach((f) =>
      f({ target: el, preventDefault() {}, stopPropagation() {} })),
  };
  return el;
}

function makeLocalStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => [...map.keys()][i],
    get length() { return map.size; },
    _map: map,
  };
}

function slice(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.notStrictEqual(s, -1, 'start marker found: ' + startMarker);
  const e = src.indexOf(endMarker, s);
  assert.notStrictEqual(e, -1, 'end marker found: ' + endMarker);
  return src.slice(s, e);
}

function loadPopup(opts) {
  const o = opts || {};
  const els = {};
  const presets = ['newline', 'tab', 'custom'].map(value => {
    const el = els[value] = makeEl(value);
    el.dataset.value = value;
    return el;
  });
  els['custom-divider'] = makeEl('custom-divider');
  els['custom-divider'].maxLength = 64;
  els['output'] = makeEl('output');
  els['output'].select = () => {};
  els.palette = { sheet: { cssRules: [{ media: { mediaText: '(prefers-color-scheme: light)' } }] } };
  els['settings-view'] = makeEl('settings-view');
  els['settings-view'].style.display = 'none';  // matches real markup
  const storageData = Object.assign({ rcfDropCfg: null, rcfDropEnabled: false }, o.storage);
  if (o.noCfgKey) delete storageData.rcfDropCfg;
  const nativeCalls = [];
  const fetchCalls = [];
  const deferred = { sendMsgCb: null };
  const chrome = {
    runtime: {
      lastError: null,
      sendNativeMessage: (host, payload, cb) => {
        nativeCalls.push({ host, payload });
        if (o.nativeError) {
          chrome.runtime.lastError = { message: 'mock transport failure' };
          cb(undefined);
          chrome.runtime.lastError = null;
        } else {
          cb(o.nativeResponse || { ok: true, count: 2 });
        }
      },
    },
    tabs: {
      query: (_q, cb) => {
        const tabs = o.catalogTab === false ? []
          : [{ id: 1, url: 'https://www.rolimons.com/catalog' }];
        if (cb) cb(tabs);
        return Promise.resolve(tabs);
      },
      sendMessage: async (_, message) => {
        if (o.noReceiver) throw new Error('No receiver');
        if (message.type === 'RCF_CHOICES_REQUEST') return { choices: o.choices || [] };
        if (o.deferSendMessage) return new Promise(resolve => { deferred.sendMsgCb = resolve; });
        return { ids: o.ids || [11, 22, 33], filters: null };
      },
    },
    storage: {
      local: {
        get: (_k, cb) => {
          const res = Object.assign({}, storageData);
          if (cb) return cb(res);
          return Promise.resolve(res);
        },
        set: (obj, cb) => {
          if (o.rejectConfigWrites && obj.rcfDropCfg)
            return Promise.reject(new Error('mock storage write failure'));
          Object.assign(storageData, obj);
          if (cb) return cb();
          return Promise.resolve();
        },
      },
      onChanged: null,
    },
  };
  const document = {
    createElement: () => makeEl(),
    getElementById: (id) => (els[id] = els[id] || makeEl(id)),
    querySelectorAll: selector => selector === '.preset' ? presets : [],
    addEventListener() {},
  };
  const sandbox = {
    document, chrome,
    localStorage: makeLocalStorage(o.localSeed),
    fetch: (url) => {
      fetchCalls.push(url);
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
    },
    navigator: { clipboard: { writeText: o.writeText || (() => Promise.resolve()) } },
    confirm: o.confirm || (() => true),
    setTimeout: o.timer || (() => 0), clearTimeout() {},
    Blob: function () {}, URL: { createObjectURL: () => 'x', revokeObjectURL() {} },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(read('popup.js'), sandbox, { filename: 'popup.js' });
  return { els, chrome, storageData, nativeCalls, fetchCalls, deferred, local: sandbox.localStorage };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('popup theme respects the browser by default and can force either palette', () => {
  const { els } = loadPopup({ localSeed: { rcfPopupTheme: 'invalid' } });
  const rule = els.palette.sheet.cssRules[0];
  assert.equal(els.theme.value, 'system');
  for (const [mode, condition] of [['dark','not all'], ['light','all'], ['system','(prefers-color-scheme: light)']]) {
    els.theme.value = mode;
    els.theme.listeners.change[0]();
    assert.equal(rule.media.mediaText, condition);
  }
  assert.equal(loadPopup({ localSeed: { rcfPopupTheme: 'dark' } }).els.theme.value, 'dark');
});

test('ready copy says IDs are ready to export, not already exported', async () => {
  const { els } = loadPopup();
  await flush();
  assert.strictEqual(els['status-text'].textContent, '3 IDs ready.');
  assert.strictEqual(els['output'].value, '11\n22\n33');
  assert.strictEqual(els['preview-options'].hidden, false);
  assert.strictEqual(els['output'].hidden, false);
});

test('Stage in App acknowledges response.count, distinct from preview count', async () => {
  const { els, nativeCalls } = loadPopup({ nativeResponse: { ok: true, count: 2 } });
  await flush();
  els['btn-app-export'].click();
  assert.strictEqual(nativeCalls.length, 1);
  assert.strictEqual(nativeCalls[0].host, 'rolimons_sync');
  assert.deepStrictEqual(nativeCalls[0].payload.snipe_item_ids, [11, 22, 33]);
  assert.strictEqual(els['status-text'].textContent,
    '2 IDs staged; not applied.');
});

test('native transport failure keeps preview and gives conditional recovery copy', async () => {
  const { els } = loadPopup({ nativeError: true });
  await flush();
  els['btn-app-export'].click();
  const msg = els['status-text'].textContent;
  assert.strictEqual(msg, 'Host communication failed. Check host setup.');
  assert.ok(!msg.includes('install_host.bat'), msg);
  assert.strictEqual(els['output'].value, '11\n22\n33');
  assert.strictEqual(els['btn-copy'].disabled, false);
  assert.strictEqual(els['btn-download'].disabled, false);
});

test('exclusions use local name, acronym and ID search and save only selected IDs', async () => {
  const { els, storageData, fetchCalls } = loadPopup({
    storage: { rcfDropCfg: { tiers: [100, 500], whitelist: [11] } },
    choices: [['11', 'Ice Crown', 'IC'], ['22', 'Blue Hat', 'BH']],
  });
  els['btn-settings'].click();
  await flush();
  const list = els['exception-list'];
  const search = els['exception-search'];
  assert.equal(list.children[0].getAttribute('aria-label'), 'Remove Ice Crown · 11');
  for (const term of ['blue', 'bh', '22']) {
    search.value = term;
    search.listeners.input[0]();
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].getAttribute('aria-label'), 'Exclude Blue Hat · 22');
  }
  list.children[0].click();
  assert.equal(search.value, '');
  assert.equal(list.children.length, 2);
  list.children[0].click();
  assert.deepEqual(storageData.rcfDropCfg.whitelist, [11]);
  els['btn-save-settings'].click();
  await flush();
  assert.deepEqual(plain(storageData.rcfDropCfg.whitelist), ['22']);
  assert.deepEqual(plain(storageData.rcfDropCfg.tiers), [100, 500]); // retained but ignored
  assert.equal(JSON.stringify(storageData).includes('Blue Hat'), false);
  assert.deepEqual(fetchCalls, []);
});

test('a catalog tab opened before consent needs a reload for both export and exclusions', async () => {
  const { els } = loadPopup({ noReceiver: true, storage: { rcfDropCfg: { whitelist: ['99'] } } });
  await flush();
  assert.equal(els['status-text'].textContent, 'Open or reload Rolimon’s Catalog.');
  els['btn-settings'].click();
  await flush();
  const search = els['exception-search'];
  search.value = 'crown';
  search.listeners.input[0]();
  assert.equal(els['exception-status'].textContent, 'Open or reload Rolimon’s Catalog.');
  assert.equal(els['retry-choices'].hidden, false);
  search.value = '99';
  search.listeners.input[0]();
  assert.equal(els['exception-list'].children[0].getAttribute('aria-label'), 'Remove 99');
});

test('exact IDs, acronyms and names outrank 50 partial matches without losing selections', async () => {
  const choices = Array.from({length: 60}, (_, i) => [String(7000 + i), 'Model 99 ' + i, 'MODELS']);
  const whitelist = choices.map(row => row[0]);
  choices.push(['81', 'Model', ''], ['82', 'Gem', 'MODEL'], ['99', 'Crown', 'C']);
  const { els, storageData } = loadPopup({ choices, storage: { rcfDropCfg: { whitelist } } });
  els['btn-settings'].click();
  await flush();
  const search = els['exception-search'];
  const list = els['exception-list'];
  assert.equal(list.children.length, 60);
  search.value = ' modEL ';
  search.listeners.input[0]();
  assert.equal(list.children.length, 50);
  assert.deepEqual(list.children.slice(0, 3).map(el => el.title),
    ['Gem · 82', 'Model · 81', 'Model 99 0 · 7000']);
  search.value = '99';
  search.listeners.input[0]();
  assert.equal(list.children.length, 50);
  assert.equal(list.children[0].title, 'Crown · 99');
  list.children[0].click();
  assert.equal(list.children.length, 61);
  search.value = '99';
  search.listeners.input[0]();
  assert.equal(list.children[0].getAttribute('aria-label'), 'Remove Crown · 99');
  assert.equal(list.children.filter(el => el.title === 'Crown · 99').length, 1);
  els['btn-save-settings'].click();
  await flush();
  assert.deepEqual(plain(storageData.rcfDropCfg.whitelist), [...whitelist, '99']);
});

test('popup has no drop-enabled toggle and never mutates rcfDropEnabled', async () => {
  const js = read('popup.js');
  assert.ok(!js.includes('set-drop-enabled'), 'no popup toggle element');
  assert.ok(!js.includes('rcfDropEnabled: true'), 'popup never enables detection');
  assert.ok(!js.includes('rcfDropEnabled: false'), 'popup never disables detection');
  const html = read('popup.html');
  assert.ok(!html.includes('drop-enable-row'), 'checkbox row removed');
  const { storageData } = loadPopup({ storage: { rcfDropEnabled: true } });
  await flush();
  assert.strictEqual(storageData.rcfDropEnabled, true);
});

test('popup.html carries the approved labels and grouping without helper copy', () => {
  const html = read('popup.html');
  for (const s of [
    'aria-label="ID preview"',
    'Stage in Limdex Market',
    'id="exception-search"',
    '>Save</button>',
    '>Back</button>',
    'title="Stage in Limdex Market for Adurite Deals (18+)"',
    'aria-label="Stage in Limdex Market for Adurite Deals (18+)"',
    '>Stage</button>',
    'Open Rolimons Catalog.',
  ]) assert.ok(html.includes(s), 'popup.html contains: ' + s);
  assert.ok(!html.includes('>App Export<'), 'old App Export label gone');
  assert.ok(!html.includes('count-badge'), 'duplicate preview count removed');
  assert.ok(!html.includes('id="set-tiers"') && !html.includes('id="set-whitelist"'));
  assert.ok(!html.includes('drop-enabled-hint'), 'dynamic On/Off hint span removed');
  assert.ok(!html.includes('drop-enable-row'), 'checkbox row removed');
  assert.ok(!html.includes('preview-hint'), 'preview helper removed');
  assert.ok(!html.includes('staging-hint'), 'staging helper removed');
  assert.ok(!html.includes('Stage in App</button>'), 'long button text gone');
});

test('popup.js has no dynamic enabled-state hint', () => {
  const js = read('popup.js');
  assert.ok(!js.includes('refreshDropHint'), 'refreshDropHint removed');
  assert.ok(!js.includes('drop-enabled-hint'), 'hint element reference removed');
});

test('popup.css declares dark scheme, reduced motion and scoped field fixes', () => {
  const css = read('popup.css');
  assert.ok(read('popup.html').includes('href="palette.css"'));
  assert.ok(read('palette.css').includes('color-scheme: dark'));
  assert.ok(read('palette.css').includes('prefers-color-scheme: light'));
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(manifest.icons, manifest.action.default_icon);
  for (const size of [16, 32, 48, 128]) {
    assert.equal(manifest.icons[size], 'icon' + size + '.png');
  }
  assert.ok(/prefers-reduced-motion:\s*reduce[\s\S]*\.status\.loading \.dot\s*\{\s*animation:\s*none/.test(css));
  assert.ok(css.includes('#exception-list button:focus-visible'));
  assert.ok(/\.range-row input\s*\{[^}]*min-width:\s*0/.test(css));
  assert.ok(/\.range-head span\s*\{[^}]*min-width:\s*0/.test(css));
  assert.ok(/#settings-view \.actions\s*\{[^}]*margin-top:\s*12px/.test(css),
    'actions row separated from whitelist input');
});

function loadContentDropSlice(storageSeed) {
  const src = read('content.js');
  const cfgSlice = slice(src, 'const DROP_CFG_KEY', 'function saveDropCfg');
  const dropSlice = slice(src, 'const dropToggleBtn', '// --- delete mode button ---');
  const extSlice = slice(src, 'const EXT_NUMERIC_FILTERS', '];') + '];';
  const resetSlice = slice(src,
    "document.getElementById('clear-all-filters-btn').addEventListener",
    '// Click handler for item cells');
  const dropBtn = makeEl('drop-detection-toggle');
  dropBtn._classes.add('btn-primary');
  dropBtn.textContent = 'Drop Detection';
  dropBtn._attrs['aria-pressed'] = 'false';
  const els = { 'drop-detection-toggle': dropBtn };
  const posted = [], alerts = [], windowListeners = {};
  const win = {
    postMessage: (m) => posted.push(m),
    addEventListener: (t, fn) => { (windowListeners[t] = windowListeners[t] || []).push(fn); },
    filter_control_handler: () => {},
    repagination_required: false,
    filters: {},
    deleteMode: false,
    __rcfDeletedItems: new Set(['a:99']),
  };
  const document = {
    getElementById: (id) => (els[id] = els[id] || makeEl(id)),
    createElement: () => makeEl(),
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
    addEventListener() {},
    head: makeEl('head'),
  };
  const sandbox = {
    document, Event, window: win, location: { origin: 'https://www.rolimons.com' }, localStorage: makeLocalStorage(storageSeed),
    alert: (m) => alerts.push(m), setTimeout: (f) => 0, clearTimeout() {},
    getComputedStyle: () => ({ backgroundColor: 'x', borderColor: 'y' }),
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(extSlice + '\n' + cfgSlice + '\n' + dropSlice + '\n' + resetSlice, sandbox);
  return { dropBtn, els, posted, alerts, windowListeners, localStorage: sandbox.localStorage, win };
}

test('ignore corrupt site thresholds instead of breaking filtering', () => {
  const { dropBtn, alerts } = loadContentDropSlice({
    rcf_drop_cfg: JSON.stringify({ tiers: [300], price_ranges: [null] }),
  });
  dropBtn.click();
  assert.strictEqual(alerts.length, 0);
  assert.strictEqual(dropBtn.getAttribute('aria-pressed'), 'true');
});

test('native reset links clear stored demand without clearing another active filter', () => {
  const keys = { 'filter-button-demand-low': 'show_demand_low', 'filter-button-trend-stable': 'show_trend_stable' };
  const localStorage = makeLocalStorage();
  const window = { filters: { show_demand_low: true, show_trend_stable: true } };
  let click;
  const document = { addEventListener(kind, fn) { if (kind === 'click') click = fn; } };
  vm.runInNewContext(slice(read('content.js'), 'function bindNativeButtons', 'function injectDataLayerHook')
    + '\nbindNativeButtons(keys);', { window, document, keys, localStorage });
  const press = id => click({ target: { closest: sel =>
    sel.includes(id.endsWith('select-all') ? '.filter-pane-top-button' : '.filter-button') ? { id } : null } });
  press('filter-button-demand-low');
  assert.equal(localStorage.getItem('rcf_native_btn_filter-button-demand-low'), 'true');
  window.filters.show_demand_low = false;
  press('filter-button-demand-select-all');
  assert.equal(localStorage.getItem('rcf_native_btn_filter-button-demand-low'), null);
  assert.equal(localStorage.getItem('rcf_native_btn_filter-button-trend-stable'), 'true');
});

test('the first export waits for saved filters even if the site has results', () => {
  const location = { pathname: '/catalog', origin: 'https://www.rolimons.com' };
  const replies = [];
  let message;
  const window = {
    displayable_item_array: [{ id: 42 }],
    addEventListener(kind, fn) { if (kind === 'message') message = fn; },
    postMessage(data) { replies.push(data); },
  };
  vm.runInNewContext(read('content.js'), { window, location, localStorage: makeLocalStorage(), setInterval() {} });
  message({ source: window, origin: location.origin, data: { type: 'RCF_EXPORT_REQUEST' } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(replies)), [{ type: 'RCF_EXPORT_RESPONSE', error: 'loading' }]);
});

test('export flushes the last pending filter edit only once', () => {
  const src = read('content.js');
  let calls = 0;
  const window = { filter_control_handler() { calls++; } };
  const sandbox = { window, clearTimeout() {}, setTimeout() { return 1; } };
  vm.runInNewContext(slice(src, 'let filterTimer', 'function waitFor'), sandbox);
  sandbox.triggerNativeFilterUpdate();
  sandbox.triggerNativeFilterUpdate();
  assert.equal(calls, 0);
  sandbox.flushFilterUpdate();
  sandbox.flushFilterUpdate();
  assert.equal(calls, 1);
  assert.match(src, /flushFilterUpdate\(\);\s+const ids = getExportIds\(\);/);
});

test('Add and Enter keep the previous setup until Save is chosen', () => {
  const localStorage = makeLocalStorage({ rcf_saved_configs: '{"A":{"rcf_custom_sellers_min":"4"}}',
    rcf_custom_sellers_min: '9' });
  const controls = {};
  const document = { getElementById: id => controls[id] ||= makeEl(id), createElement: () => makeEl() };
  vm.runInNewContext(slice(read('content.js'), 'function loadConfigs', '// Clear All Filters button handler')
    + '\nsetupConfigListeners();', { localStorage, document });
  const input = controls['new-config-name'];
  input.setCustomValidity = text => { input.error = text; };
  input.reportValidity = () => {};
  input.value = ' A ';
  input.listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
  assert.match(input.error, /Save/);
  assert.equal(JSON.parse(localStorage.getItem('rcf_saved_configs')).A.rcf_custom_sellers_min, '4');
  input.value = 'B';
  controls['new-config-btn'].click();
  assert.equal(input.error, '');
  assert.equal(JSON.parse(localStorage.getItem('rcf_saved_configs')).B.rcf_custom_sellers_min, '9');
});

test('drop toggle restores On presentation with aria-pressed', () => {
  const { dropBtn, localStorage } = loadContentDropSlice({
    rcf_drop_enabled: 'true', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
  assert.ok(dropBtn._classes.has('btn-secondary'));
});

test('drop toggle click flips to On and announces state', () => {
  const { dropBtn, posted, localStorage } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  dropBtn.click();
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
  assert.strictEqual(localStorage.getItem('rcf_drop_enabled'), 'true');
  assert.ok(posted.some((m) => m.type === 'RCF_DROP_STATE' && m.enabled === true));
});

test('drop toggle works without saved tiers', () => {
  const { dropBtn, alerts, posted } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [] }),
  });
  dropBtn.click();
  assert.equal(alerts.length, 0);
  assert.equal(dropBtn._attrs['aria-pressed'], 'true');
  assert.ok(posted.some(m => m.enabled === true));
});

test('bridge-driven drop state update flips presentation', () => {
  const { dropBtn, windowListeners, win } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  const handler = windowListeners.message[0];
  handler({ source: win, origin: 'https://www.rolimons.com', data: { type: 'RCF_DROP_STATE', from: 'bridge', enabled: true } });
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
});

test('global filter reset returns drop toggle to Off presentation', () => {
  const { dropBtn, els, posted, localStorage, win } = loadContentDropSlice({
    rcf_drop_enabled: 'true', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  const search = els['filter-textbox-search'] = makeEl();
  search.value = 'Red Ice Crown';
  search.dispatchEvent = e => { search.eventType = e.type; };
  (els['clear-all-filters-btn'].listeners.click || []).forEach((f) =>
    f({ target: els['clear-all-filters-btn'], preventDefault() {}, stopPropagation() {} }));
  assert.strictEqual(dropBtn.textContent, 'Drop Detection');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'false');
  assert.ok(dropBtn._classes.has('btn-primary'));
  assert.strictEqual(localStorage.getItem('rcf_drop_enabled'), 'false');
  assert.ok(posted.some(m => m.type === 'RCF_DROP_STATE' && m.enabled === false));
  assert.strictEqual(win.__rcfDeletedItems.size, 0);
  assert.strictEqual(els['delete-mode-toggle']._attrs['aria-pressed'], 'false');
  assert.equal(search.value, '');
  assert.equal(search.eventType, 'input');
});

test('saved setup rows label actions, wrap long names and stay text-safe', () => {
  const src = read('content.js');
  const fns = slice(src, 'function loadConfigs', 'function saveConfigs') + '\n' +
              slice(src, 'function renderConfigs', 'function setupConfigListeners');
  const badName = 'Very Long Setup Name That Wraps <img src=x onerror=alert(1)>';
  const localStorage = makeLocalStorage({
    rcf_saved_configs: JSON.stringify({ [badName]: { rcf_drop_enabled: 'false' } }),
  });
  const container = makeEl('configs-list-container');
  const document = {
    getElementById: (id) => (id === 'configs-list-container' ? container : makeEl(id)),
    createElement: () => makeEl(),
  };
  const sandbox = { document, localStorage, console };
  vm.createContext(sandbox);
  vm.runInContext(fns + '\nrenderConfigs();', sandbox);
  assert.strictEqual(container.children.length, 1);
  const item = container.children[0];
  const label = item.children[0];
  const btns = item.children[1];
  assert.strictEqual(label.textContent, badName);
  assert.ok(!label.innerHTML, 'name never written as HTML');
  assert.ok(label.className.includes('text-truncate'), 'compact truncated name');
  assert.strictEqual(label.style.maxWidth, '120px');
  assert.strictEqual(btns.children[0].textContent, 'Load');
  assert.strictEqual(btns.children[1].textContent, 'Save');
  assert.strictEqual(btns.children[2].textContent, 'X');
  assert.strictEqual(btns.children[0]._attrs['aria-label'], 'Load: ' + badName);
  assert.strictEqual(btns.children[1]._attrs['aria-label'], 'Save: ' + badName);
  assert.strictEqual(btns.children[2]._attrs['aria-label'], 'Delete: ' + badName);
  assert.strictEqual(btns.children[0].dataset.name, badName);
});

test('EU-15: captioned inputs, native named buttons, collapse target, no custom focus ring', () => {
  const src = read('content.js');
  for (const id of [
    'filter-price-premium-min', 'filter-price-premium-max',
    'filter-copies-min', 'filter-copies-max',
    'filter-hoarded-min', 'filter-hoarded-max',
    'filter-sellers-min', 'filter-sellers-max',
    'filter-owners-min', 'filter-owners-max',
  ]) {
    assert.ok(
      new RegExp('<div class="stat-textbox-title-small" id="' + id + '-label">').test(src),
      'caption id for ' + id);
    assert.ok(
      new RegExp('aria-labelledby="' + id + '-label" id="' + id + '"').test(src),
      'aria-labelledby for ' + id);
  }
  for (const id of ['clear-all-filters-btn', 'delete-mode-toggle',
                    'filter-button-custom-clear-all', 'filter-button-custom-pane-close']) {
    assert.ok(
      new RegExp('<button type="button"[^>]*id="' + id + '"').test(src),
      'native type=button for ' + id);
  }
  assert.ok(/id="clear-all-filters-btn"[^>]*>Clear</.test(src));
  assert.ok(/id="delete-mode-toggle"[^>]*>Remove</.test(src));
  assert.ok(/id="filter-button-custom-clear-all" aria-label="Clear custom filters"/.test(src));
  assert.ok(/aria-label="Close"[^>]*id="filter-button-custom-pane-close"/.test(src));
  assert.ok(/data-toggle="collapse" data-target="#custom-filters"[^>]*id="filter-button-custom-pane-close"/.test(src));
  assert.ok(!src.includes('focusRingStyle'), 'no injected focus ring');
  assert.ok(!src.includes(':focus-visible'), 'site focus treatment left to the page');
});

test('catalog actions reserve space in the site navigation', () => {
  const src = read('content.js');
  assert.ok(src.includes('navbar.insertBefore(deleteBtnWrapper'));
  assert.ok(!src.includes('controlGrid.appendChild(deleteBtnWrapper)'));
  assert.ok(!src.includes("deleteBtnWrapper.style.position = 'absolute'"));
});

test('deals controls explain cached catalog use and label the override', () => {
  const container = makeEl('grid');
  const win = {};
  const document = {
    readyState: 'complete',
    querySelector: (s) => (s === '.filter_control_grid' ? container : null),
    createElement: () => makeEl(),
    addEventListener() {},
  };
  const sandbox = {
    window: win, document, localStorage: makeLocalStorage(), console,
    setTimeout: () => 0, setInterval: () => 0, clearInterval() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(read('deals_uncap.js'), sandbox, { filename: 'deals_uncap.js' });
  assert.strictEqual(container.children.length, 3);
  assert.ok(container.children[0].innerHTML.includes('Catalog Filters'));
  assert.ok(!container.children[0].innerHTML.includes(
    'last catalog result saved in this browser'), 'cached-catalog explainer removed');
  assert.ok(container.children[1].innerHTML.includes('Unlimited Cells'));
  assert.ok(container.children[2].innerHTML.includes('Specific Item IDs'));
  assert.ok(container.children[2].innerHTML.includes('for="ext-specific-items"'));
});

test('profile tab has no injected cache-help paragraph', () => {
  const src = read('profile.js');
  assert.ok(!src.includes('catalog-limiteds-help'), 'help paragraph removed');
  assert.ok(!src.includes('aria-describedby'), 'no injected describedby');
});

// Original drop detection steps, including currently unoccupied values.
const plain = (x) => JSON.parse(JSON.stringify(x));
const DEFAULT_TIERS = [
  3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000,
  10000, 11000, 12000, 13000, 14000, 15000, 16000, 18000, 20000,
  22000, 24000, 26000, 28000, 30000, 32000, 35000, 38000, 40000,
  42000, 45000, 48000, 50000, 55000, 60000, 65000, 70000, 75000,
  80000, 85000, 90000, 95000, 100000,
];

test('empty and unrelated tabs hide the export controls, keeping settings available', async () => {
  for (const options of [{ ids: [] }, { noReceiver: true }]) {
    const { els } = loadPopup(options);
    await flush();
    for (const id of ['export-actions', 'output', 'preview-options']) assert.equal(els[id].hidden, true);
    assert.equal(els['btn-copy'].disabled, true);
    els['btn-settings'].click();
    assert.equal(els['settings-view'].style.display, 'block');
  }
});

test('successful copy gets a temporary checkmark and the correct ID count', async () => {
  let restore;
  let text;
  const { els } = loadPopup({
    ids: [193696583],
    writeText: async value => { text = value; },
    timer: fn => { restore = fn; },
  });
  await flush();
  els['btn-copy'].click();
  await flush();
  assert.equal(text, '193696583');
  assert.equal(els['btn-copy'].textContent, '✓');
  assert.equal(els['status-text'].textContent, '1 ID copied.');
  restore();
  assert.equal(els['btn-copy'].textContent, 'Copy');
  assert.equal(els['status-text'].textContent, '1 ID ready.');
});

test('denied clipboard access leaves Copy available without a success checkmark', async () => {
  const { els } = loadPopup({ writeText: async () => { throw new Error('blocked'); } });
  await flush();
  els['btn-copy'].click();
  await flush();
  assert.equal(els['btn-copy'].textContent, 'Copy');
  assert.match(els['status-text'].textContent, /Copy failed/);
});

test('changing separator invalidates a pending clipboard response', async () => {
  let complete;
  const { els } = loadPopup({ writeText: () => new Promise(resolve => { complete = resolve; }) });
  await flush();
  els['btn-copy'].click();
  els.tab.click();
  complete();
  await flush();
  assert.equal(els.output.value, '11\t22\t33');
  assert.equal(els['btn-copy'].textContent, 'Copy');
  assert.equal(els['status-text'].textContent, '3 IDs ready.');
});

test('separator preference remembers spaces independently of the active preset', async () => {
  const { els, local } = loadPopup();
  await flush();
  els.custom.click();
  els['custom-divider'].value = ' | ';
  els['custom-divider'].listeners.input[0]();
  const reopen = () => loadPopup({ localSeed: Object.fromEntries(local._map) }).els;
  const first = reopen();
  await flush();
  assert.equal(first.output.value, '11 | 22 | 33');
  assert.equal(first.custom.getAttribute('aria-pressed'), 'true');
  els.tab.click();
  const second = reopen();
  await flush();
  assert.equal(second.output.value, '11\t22\t33');
  second.custom.click();
  assert.equal(second.output.value, '11 | 22 | 33');
  assert.deepEqual([...local._map.keys()], ['rcfPopupSeparator']);
});

test('bad saved separator settings fall back to one ID per line', async () => {
  for (const value of ['{', '{"preset":"unknown"}', JSON.stringify({ preset: 'custom', custom: 'x'.repeat(65) })]) {
    const { els } = loadPopup({ localSeed: { rcfPopupSeparator: value } });
    await flush();
    assert.equal(els.output.value, '11\n22\n33');
  }
});

test('reset previews the built-in defaults and only Save writes them', async () => {
  const previous = { tiers: [123], price_ranges: [], whitelist: ['42'], max_value_threshold: 456 };
  const { els, storageData } = loadPopup({ storage: {
    rcfDefaultTiersLoaded: true, rcfDropCfg: previous, rcfDropEnabled: true,
  } });
  els['btn-settings'].click();
  await flush();
  els['btn-reset-settings'].click();
  await flush();
  assert.equal(els['exception-list'].hidden, true);
  assert.equal(els['exception-list'].children.length, 0);
  assert.equal(els['set-max-threshold'].value, '100000');
  assert.equal(els['set-r2-tol'].value, '200');
  assert.deepEqual(storageData.rcfDropCfg, previous);
  els['btn-close-settings'].click();
  els['btn-settings'].click();
  await flush();
  assert.equal(els['exception-list'].children.length, 1);
  els['btn-reset-settings'].click();
  await flush();
  els['btn-save-settings'].click();
  await flush();
  assert.deepEqual(plain(storageData.rcfDropCfg.tiers), [123]);
  assert.equal(storageData.rcfDropCfg.price_ranges.length, 3);
  assert.deepEqual(plain(storageData.rcfDropCfg.whitelist), []);
  assert.equal(storageData.rcfDropEnabled, true);
});

test('reset immediately restores defaults without fetching or losing subsequent edits', async () => {
  const { els, fetchCalls } = loadPopup({
    storage: { rcfDefaultTiersLoaded: true, rcfDropCfg: { tiers: [123] } },
  });
  els['btn-settings'].click();
  els['btn-reset-settings'].click();
  assert.equal(els['exception-list'].hidden, true);
  els['set-max-threshold'].value = '450';
  els['settings-view'].listeners.input[0]();
  await flush();
  assert.equal(els['set-max-threshold'].value, '450');
  assert.equal(els['btn-save-settings'].disabled, false);
  assert.deepEqual(fetchCalls, []);
});

test('a 42000 item keeps the 40000 previous tier even when the catalog has no 40000 item', async () => {
  const { storageData } = loadPopup();
  await flush();
  const check = vm.runInNewContext(
    '(' + slice(read('content.js'), 'function isDropCandidate', '// Reads all extended custom inputs') + ')');
  for (const price of [39999, 40000]) {
    const item = { 16: 42000, 5: price, 8: price, 25: 11 };
    assert.equal(check(item, storageData.rcfDropCfg), price < 40000);
  }
});

test('fresh popup seeds built-in tiers without a fetch', async () => {
  const { els, storageData, fetchCalls } = loadPopup();
  await flush();
  assert.deepEqual(fetchCalls, []);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), DEFAULT_TIERS);
  assert.strictEqual(storageData.rcfDefaultTiersLoaded, true);
  assert.strictEqual(storageData.rcfDropEnabled, false);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.price_ranges),
    [{ low: 0, high: 5000, tol: 50 }, { low: 5001, high: 20000, tol: 100 }, { low: 20001, high: 100000, tol: 200 }]);
  els['settings-view'].style.display = 'none';
  els['btn-settings'].click();
  await flush();
  assert.equal(els['exception-list'].hidden, true);
});

test('empty tiers with custom fields seeds only tiers', async () => {
  const custom = { tiers: [], price_ranges: [{ low: 1, high: 2, tol: 3 }],
    whitelist: [7], max_value_threshold: 5, extra_flag: 'x' };
  const { storageData } = loadPopup({ storage: { rcfDropCfg: custom } });
  await flush();
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), DEFAULT_TIERS);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.price_ranges), custom.price_ranges);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.whitelist), [7]);
  assert.strictEqual(storageData.rcfDropCfg.max_value_threshold, 5);
  assert.strictEqual(storageData.rcfDropCfg.extra_flag, 'x');
});

test('existing nonempty custom tiers never reseed or fetch', async () => {
  const { storageData, fetchCalls } = loadPopup({ storage: {
    rcfDropCfg: { tiers: [42, 99], price_ranges: [] } } });
  await flush();
  assert.strictEqual(fetchCalls.length, 0);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), [42, 99]);
  assert.strictEqual(storageData.rcfDefaultTiersLoaded, true);
});

test('marker with empty tiers stays empty and never fetches', async () => {
  const { storageData, fetchCalls } = loadPopup({ storage: {
    rcfDefaultTiersLoaded: true, rcfDropCfg: { tiers: [] } } });
  await flush();
  assert.strictEqual(fetchCalls.length, 0);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), []);
});

test('companion ignores custom tiers and exempts numeric IDs', () => {
  const source = read('content.js');
  for (const tiers of [[], [24000, 25000, 26000]]) {
    const state = vm.runInNewContext(slice(source, 'const DROP_CFG_KEY', '// Reads all extended custom inputs') +
      '\n({config:loadDropCfg(),check:isDropCandidate})', {
        localStorage: makeLocalStorage({rcf_drop_cfg:JSON.stringify({tiers, whitelist:[99]})}),
      });
    assert.deepEqual(plain(state.config.tiers), DEFAULT_TIERS);
    const item = { 16: 26000, 5: 24500, 8: 24500, 25: 91 };
    assert.equal(state.check(item, state.config), false);
    item[5] = item[8] = 23000;
    assert.equal(state.check(item, state.config), true);
    item[25] = 99;
    assert.equal(state.check(item, state.config), false);
  }
});

test('legacy popup localStorage config migrates before seed', async () => {
  const { storageData, fetchCalls } = loadPopup({
    noCfgKey: true,
    localSeed: { rcf_drop_cfg: JSON.stringify({ tiers: [9, 99], price_ranges: [], whitelist: [3] }) },
  });
  await flush();
  assert.strictEqual(fetchCalls.length, 0);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), [9, 99]);
  assert.deepStrictEqual(plain(storageData.rcfDropCfg.whitelist), [3]);
  assert.strictEqual(storageData.rcfDefaultTiersLoaded, true);
});

test('failed legacy migration does not mark tiers as loaded', async () => {
  const { storageData, fetchCalls } = loadPopup({
    noCfgKey: true,
    rejectConfigWrites: true,
    localSeed: { rcf_drop_cfg: JSON.stringify({ tiers: [9, 99] }) },
  });
  await flush();
  assert.strictEqual(storageData.rcfDropCfg, undefined);
  assert.notStrictEqual(storageData.rcfDefaultTiersLoaded, true);
  assert.strictEqual(fetchCalls.length, 0);
});

test('a concurrent save wins over both the default seed and legacy migration', async () => {
  for (const tiers of [[42], []]) {
    const { storageData } = loadPopup({
      noCfgKey: true,
      localSeed: { rcf_drop_cfg: JSON.stringify({ tiers: [9, 99] }) },
    });
    Object.assign(storageData, {
      rcfDefaultTiersLoaded: true,
      rcfDropCfg: { tiers, price_ranges: [], whitelist: [] },
    });
    await flush();
    assert.deepStrictEqual(plain(storageData.rcfDropCfg.tiers), tiers);
  }
});

test('failed initial settings write leaves config intact and permits a later retry', async () => {
  const { els, storageData } = loadPopup({ rejectConfigWrites: true });
  await flush();
  assert.strictEqual(storageData.rcfDropCfg, null);
  assert.notStrictEqual(storageData.rcfDefaultTiersLoaded, true);
  els['btn-settings'].click();
  await flush();
  assert.strictEqual(els['settings-status'].textContent, 'Could not load settings.');
  const retry = loadPopup({ storage: storageData });
  await flush();
  assert.deepStrictEqual(plain(retry.storageData.rcfDropCfg.tiers), DEFAULT_TIERS);
});

test('settings hides the preview and restores the settings control focus on return', async () => {
  const { els } = loadPopup();
  await flush();
  assert.strictEqual(els['preview-options'].hidden, false);
  els['settings-view'].style.display = 'none';
  els['btn-settings'].click();
  await flush();
  assert.strictEqual(els['main-view'].style.display, 'none');
  assert.strictEqual(els['btn-settings'].hidden, true);
  els['btn-close-settings'].click();
  assert.strictEqual(els['main-view'].style.display, 'block');
  assert.strictEqual(els['btn-settings']._focused, true);
});

test('late export reply populates preview without revealing the hidden export view', async () => {
  const { els, deferred } = loadPopup({ deferSendMessage: true });
  await flush();
  assert.ok(deferred.sendMsgCb, 'export request was deferred');
  els['btn-settings'].click();
  await flush();
  deferred.sendMsgCb({ ids: [5, 6], filters: null });
  await flush();
  assert.strictEqual(els['main-view'].style.display, 'none');
  assert.strictEqual(els['output'].value, '5\n6');
  els['btn-close-settings'].click();
  assert.strictEqual(els['main-view'].style.display, 'block');
});

test('discard-cancel keeps settings open and preserves entered threshold', async () => {
  const { els } = loadPopup({
    confirm: (() => { const q = [false, true]; return () => q.length ? q.shift() : true; })(),
  });
  await flush();
  els['settings-view'].style.display = 'none';
  els['btn-settings'].click();
  await flush();
  els['set-max-threshold'].value = '999';
  (els['settings-view'].listeners.input || []).forEach((f) => f({ target: els['set-max-threshold'] }));
  els['btn-close-settings'].click();
  assert.strictEqual(els['settings-view'].style.display, 'block');
  assert.strictEqual(els['set-max-threshold'].value, '999');
  els['btn-close-settings'].click();
  assert.strictEqual(els['main-view'].style.display, 'block');
});

test('invalid thresholds and failed writes never get a saved receipt', async () => {
  const { els, storageData } = loadPopup({
    rejectConfigWrites: true,
    storage: { rcfDefaultTiersLoaded: true, rcfDropCfg: {
      tiers: [100, 500], price_ranges: [], whitelist: [], max_value_threshold: 100000,
    } },
  });
  await flush();
  els['btn-settings'].click();
  await flush();
  els['set-max-threshold'].value = '-1';
  els['btn-save-settings'].click();
  assert.match(els['settings-status'].textContent, /positive threshold/);
  els['set-max-threshold'].value = '10000';
  els['btn-save-settings'].click();
  await flush();
  assert.match(els['settings-status'].textContent, /Could not save/);
  assert.strictEqual(storageData.rcfDropCfg.tiers.join(','), '100,500');
});

function loadBridgeTransport() {
  const listeners = new Set(), timers = new Map();
  let receive, nextTimer = 0;
  const window = {
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
    postMessage() {},
  };
  vm.runInNewContext(read('bridge.js'), {
    window, localStorage: makeLocalStorage(), location: { pathname: '/catalog', origin: 'https://www.rolimons.com' },
    chrome: {
      runtime: { id: 'fixture', onMessage: { addListener(fn) { receive = fn; } } },
      storage: { local: { async get() { return {}; } },
        onChanged: { addListener() {} } },
    },
    setTimeout(fn) { timers.set(++nextTimer, fn); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
  });
  const responses = [];
  assert.strictEqual(receive({ type: 'RCF_EXPORT_REQUEST' }, { id: 'fixture' },
    response => responses.push(JSON.parse(JSON.stringify(response)))), true);
  return {
    responses,
    reply(data) { for (const listener of [...listeners]) listener({ source: window, origin: 'https://www.rolimons.com', data }); },
    expire() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
  };
}

test('bridge transport preserves exported IDs and filter settings for native staging', () => {
  const bridge = loadBridgeTransport();
  const filters = { rcf_premium_min: '5', rcf_premium_max: '100' };
  bridge.reply({ type: 'RCF_EXPORT_RESPONSE', ids: [101, 202], filters });
  assert.deepStrictEqual(bridge.responses, [{ ids: [101, 202], filters }]);
  bridge.expire();
  assert.strictEqual(bridge.responses.length, 1);
});

test('bridge transport reports a catalog timeout once and ignores a late reply', () => {
  const bridge = loadBridgeTransport();
  bridge.expire();
  assert.deepStrictEqual(bridge.responses, [{ error: 'timeout' }]);
  bridge.reply({ type: 'RCF_EXPORT_RESPONSE', ids: [101], filters: {} });
  assert.strictEqual(bridge.responses.length, 1);
});


test('companion rejects malformed IDs and strips unrelated site data', () => {
  const bad = loadBridgeTransport();
  bad.reply({ type: 'RCF_EXPORT_RESPONSE', ids: ['12\n34'] });
  assert.deepStrictEqual(bad.responses, [{ error: 'invalid' }]);
  const good = loadBridgeTransport();
  good.reply({ type: 'RCF_EXPORT_RESPONSE', ids: [33], filters: { unrelated: 'no', rcf_premium_min: '3' } });
  assert.deepStrictEqual(good.responses, [{ ids: [33], filters: { rcf_premium_min: '3' } }]);
});

function loadPresence() {
  const messages = [], alarms = new Map(), events = {};
  const event = type => ({ addListener(fn) { events[type] = fn; } });
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepStrictEqual(manifest.background, {service_worker: 'presence.js'});
  assert.deepStrictEqual(manifest.permissions.slice().sort(), ['activeTab', 'alarms', 'nativeMessaging', 'storage']);
  assert.strictEqual(manifest.host_permissions, undefined);
  assert.strictEqual(manifest.optional_host_permissions, undefined);
  vm.runInNewContext(read(manifest.background.service_worker), {
    chrome: {
      runtime: {onInstalled: event('install'), onStartup: event('startup')},
      alarms: {
        create(name, options) { alarms.set(name, {...options}); },
        onAlarm: event('tick'),
      },
    },
    AbortSignal: {timeout: ms => ms},
    async fetch(url, options) {
      messages.push({url, ...options});
      if (messages.length === 1) throw new Error('Market is closed');
    },
  });
  return {messages, alarms, events};
}

test('Catalog signals availability on install and restart with one recurring alarm', async () => {
  const {alarms, messages, events} = loadPresence();
  assert.strictEqual(messages.length, 0);
  await events.install();
  assert.strictEqual(messages.length, 1);
  assert.deepStrictEqual([...alarms], [['limdex-presence', {periodInMinutes: 1}]]);
  await events.startup();
  await events.tick({name: 'unrelated'});
  assert.strictEqual(messages.length, 2);
  assert.strictEqual(alarms.size, 1);
});

test('a failed presence signal waits for the next tick and sends only a fixed local message', async () => {
  const {messages, events} = loadPresence();
  await events.startup();
  assert.strictEqual(messages.length, 1);
  await events.tick({name: 'limdex-presence'});
  assert.strictEqual(messages.length, 2);
  for (const message of messages) {
    assert.deepStrictEqual(message, {
      url: 'http://127.0.0.1:5100/api/extensions/presence/catalog',
      method: 'POST', body: 'limdex-presence-v1',
      credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: 3000,
    });
  }
});

test('all three execution contexts use exactly the same 41 fixed tiers', () => {
  for (const file of ['popup.js', 'content.js', 'stores/bridge.js']) {
    const tiers = read(file).match(/const DEFAULT_TIERS = Object.freeze\((\[[^\]]*\])\);/)[1];
    assert.deepEqual(plain(vm.runInNewContext(tiers)), DEFAULT_TIERS);
  }
});

test('retry a loading catalog while preserving the search and unsaved exceptions', async () => {
  const choices = [];
  const { els } = loadPopup({ choices, storage: { rcfDropCfg: { whitelist: ['99'] } } });
  els['btn-settings'].click();
  await flush();
  const search = els['exception-search'];
  search.value = 'crown';
  search.listeners.input[0]();
  assert.equal(els['retry-choices'].hidden, false);
  choices.push(['123','Ice Crown','IC']);
  els['retry-choices'].click();
  await flush();
  assert.equal(els['retry-choices'].hidden, true);
  assert.equal(search.value, 'crown');
  assert.equal(els['exception-list'].children[0].title, 'Ice Crown · 123');
  els['exception-list'].children[0].click();
  assert.equal(els['exception-list'].children.length, 2);
});
