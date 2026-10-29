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
    appendChild: (c) => { el.children.push(c); return c; },
    insertBefore: (c) => { el.children.push(c); return c; },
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
  const storageData = Object.assign({ rcfDropCfg: null, rcfDropEnabled: false }, o.storage);
  const nativeCalls = [];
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
      sendMessage: (_id, _msg, cb) => cb({ ids: o.ids || [11, 22, 33], filters: null }),
    },
    storage: {
      local: {
        get: (_k, cb) => cb(Object.assign({}, storageData)),
        set: (obj, cb) => { Object.assign(storageData, obj); if (cb) cb(); },
      },
      onChanged: null,
    },
  };
  const document = {
    getElementById: (id) => (els[id] = els[id] || makeEl(id)),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const sandbox = {
    document, chrome,
    localStorage: makeLocalStorage(),
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    confirm: () => true,
    setTimeout: () => 0, clearTimeout() {},
    Blob: function () {}, URL: { createObjectURL: () => 'x', revokeObjectURL() {} },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(read('popup.js'), sandbox, { filename: 'popup.js' });
  return { els, chrome, storageData, nativeCalls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('ready copy says IDs are ready to export, not already exported', async () => {
  const { els } = loadPopup();
  await flush();
  assert.strictEqual(els['status-text'].textContent, '3 item IDs ready to export.');
  assert.strictEqual(els['output'].value, '11\n22\n33');
  assert.strictEqual(els['count-badge'].textContent, 'Preview: 3');
});

test('Stage in App acknowledges response.count, distinct from preview count', async () => {
  const { els, nativeCalls } = loadPopup({ nativeResponse: { ok: true, count: 2 } });
  await flush();
  els['btn-app-export'].click();
  assert.strictEqual(nativeCalls.length, 1);
  assert.strictEqual(nativeCalls[0].host, 'rolimons_sync');
  assert.deepStrictEqual(nativeCalls[0].payload.snipe_item_ids, [11, 22, 33]);
  assert.strictEqual(els['status-text'].textContent,
    '2 IDs staged — not applied. Open Rolimons App → Deals → Extension → Load.');
});

test('native transport failure keeps preview and gives conditional recovery copy', async () => {
  const { els } = loadPopup({ nativeError: true });
  await flush();
  els['btn-app-export'].click();
  const msg = els['status-text'].textContent;
  assert.ok(msg.includes("couldn't communicate with the export host"), msg);
  assert.ok(msg.includes('install_host.bat'), msg);
  assert.ok(msg.includes('check its'), msg);
  assert.ok(!msg.includes('not installed —'), msg);
  assert.strictEqual(els['output'].value, '11\n22\n33');
  assert.strictEqual(els['btn-copy'].disabled, false);
  assert.strictEqual(els['btn-download'].disabled, false);
});

test('multiline tiers field keeps the same comma parser', async () => {
  const { els, storageData } = loadPopup({
    storage: { rcfDropCfg: { tiers: [100, 500], price_ranges: [], whitelist: [], max_value_threshold: 100000 } },
  });
  await flush();
  els['settings-view'].style.display = 'none';
  els['btn-settings'].click();
  assert.strictEqual(els['set-tiers'].value, '100, 500');
  els['set-tiers'].value = '100,\n500, 1000';
  (els['btn-save-settings'].listeners.click || []).forEach((f) => f({ target: els['btn-save-settings'] }));
  assert.strictEqual(storageData.rcfDropCfg.tiers.join(','), '100,500,1000');
});

test('enabling with no saved tiers refuses with the approved message', async () => {
  const { els, storageData } = loadPopup({ storage: { rcfDropCfg: { tiers: [] } } });
  await flush();
  els['set-drop-enabled'].checked = true;
  (els['set-drop-enabled'].listeners.change || []).forEach((f) => f({ target: els['set-drop-enabled'] }));
  assert.strictEqual(els['settings-status'].textContent,
    'Enter ascending value tiers, Save thresholds, then enable.');
  assert.strictEqual(els['set-drop-enabled'].checked, false);
  assert.notStrictEqual(storageData.rcfDropEnabled, true);
});

test('popup.html carries the approved labels, grouping and help', () => {
  const html = read('popup.html');
  for (const s of [
    'aria-label="ID preview"',
    'Copy / download separator',
    'Does not affect Stage in App. Blank custom separator uses a new line.',
    'Stage in App',
    'Stage these IDs for manual loading in Rolimons App',
    'Preview: 0',
    'reopen it to refresh',
    'The app can be closed while staging.',
    'Thresholds — Save to apply',
    '<textarea id="set-tiers" rows="3"',
    '— applies immediately',
    'excluded from catalog results and exports',
    'Save Thresholds',
    'Back to Export',
    'discard unsaved threshold changes',
  ]) assert.ok(html.includes(s), 'popup.html contains: ' + s);
  assert.ok(!html.includes('>App Export<'), 'old App Export label gone');
  assert.ok(!html.includes('id="set-tiers" aria-describedby="hint-tiers" placeholder'), 'old single-line input gone');
});

test('popup.css declares dark scheme, reduced motion and scoped field fixes', () => {
  const css = read('popup.css');
  assert.ok(css.includes('color-scheme: dark'));
  assert.ok(/prefers-reduced-motion:\s*reduce[\s\S]*\.status\.loading \.dot\s*\{\s*animation:\s*none/.test(css));
  assert.ok(css.includes('#settings-view textarea'));
  assert.ok(/\.range-row input\s*\{[^}]*min-width:\s*0/.test(css));
  assert.ok(/\.range-head span\s*\{[^}]*min-width:\s*0/.test(css));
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
  dropBtn.textContent = 'Hide Drop Candidates: Off';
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
    document, window: win, localStorage: makeLocalStorage(storageSeed),
    alert: (m) => alerts.push(m), setTimeout: (f) => 0, clearTimeout() {},
    getComputedStyle: () => ({ backgroundColor: 'x', borderColor: 'y' }),
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(extSlice + '\n' + cfgSlice + '\n' + dropSlice + '\n' + resetSlice, sandbox);
  return { dropBtn, els, posted, alerts, windowListeners, localStorage: sandbox.localStorage, win };
}

test('drop toggle restores On presentation with aria-pressed', () => {
  const { dropBtn, localStorage } = loadContentDropSlice({
    rcf_drop_enabled: 'true', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: On');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
  assert.ok(dropBtn._classes.has('btn-secondary'));
});

test('drop toggle click flips to On and announces state', () => {
  const { dropBtn, posted, localStorage } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: Off');
  dropBtn.click();
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: On');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
  assert.strictEqual(localStorage.getItem('rcf_drop_enabled'), 'true');
  assert.ok(posted.some((m) => m.type === 'RCF_DROP_STATE' && m.enabled === true));
});

test('drop toggle refuses to enable without saved tiers', () => {
  const { dropBtn, alerts, posted } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [] }),
  });
  dropBtn.click();
  assert.strictEqual(alerts[0], 'Enter ascending value tiers, Save thresholds, then enable.');
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: Off');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'false');
  assert.ok(!posted.some((m) => m.enabled === true));
});

test('bridge-driven drop state update flips presentation', () => {
  const { dropBtn, windowListeners, win } = loadContentDropSlice({
    rcf_drop_enabled: 'false', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  const handler = windowListeners.message[0];
  handler({ source: win, data: { type: 'RCF_DROP_STATE', from: 'bridge', enabled: true } });
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: On');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'true');
});

test('global filter reset returns drop toggle to Off presentation', () => {
  const { dropBtn, els, localStorage } = loadContentDropSlice({
    rcf_drop_enabled: 'true', rcf_drop_cfg: JSON.stringify({ tiers: [100, 500] }),
  });
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: On');
  (els['clear-all-filters-btn'].listeners.click || []).forEach((f) =>
    f({ target: els['clear-all-filters-btn'], preventDefault() {}, stopPropagation() {} }));
  assert.strictEqual(dropBtn.textContent, 'Hide Drop Candidates: Off');
  assert.strictEqual(dropBtn._attrs['aria-pressed'], 'false');
  assert.ok(dropBtn._classes.has('btn-primary'));
  assert.strictEqual(localStorage.getItem('rcf_drop_enabled'), 'false');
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
  assert.ok(!label.className.includes('text-truncate'), 'long names wrap, not truncate');
  assert.notStrictEqual(label.style.maxWidth, '120px');
  assert.strictEqual(btns.children[0].textContent, 'Load Setup');
  assert.strictEqual(btns.children[1].textContent, 'Replace with Current');
  assert.strictEqual(btns.children[2].textContent, 'Delete');
  assert.strictEqual(btns.children[0]._attrs['aria-label'], 'Load Setup: ' + badName);
  assert.strictEqual(btns.children[1]._attrs['aria-label'], 'Replace with Current: ' + badName);
  assert.strictEqual(btns.children[2]._attrs['aria-label'], 'Delete ' + badName);
  assert.strictEqual(btns.children[0].dataset.name, badName);
});

test('EU-15: labeled inputs, native named buttons, collapse target, focus ring', () => {
  const src = read('content.js');
  for (const id of [
    'filter-price-premium-min', 'filter-price-premium-max',
    'filter-copies-min', 'filter-copies-max',
    'filter-hoarded-min', 'filter-hoarded-max',
    'filter-sellers-min', 'filter-sellers-max',
    'filter-owners-min', 'filter-owners-max',
  ]) {
    assert.ok(
      new RegExp('<label[^>]*for="' + id + '"[^>]*>[^<]+</label>').test(src),
      'visible label for ' + id);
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
  for (const sel of [
    '#drop-detection-toggle:focus-visible', '#config-dropdown-btn:focus-visible',
    '#clear-all-filters-btn:focus-visible', '#delete-mode-toggle:focus-visible',
    '#filter-button-custom-clear-all:focus-visible', '#filter-button-custom-pane-close:focus-visible',
    '#custom-filters input:focus-visible', '.config-item button:focus-visible',
  ]) assert.ok(src.includes(sel), 'focus-visible rule for ' + sel);
  assert.ok(src.includes('outline: 2px solid #6ea8fe'));
  assert.ok(src.includes('outline-offset: 1px'));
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
  assert.ok(container.children[0].innerHTML.includes(
    'last catalog result saved in this browser; revisit Catalog after changing filters'));
  assert.ok(container.children[1].innerHTML.includes('Show All Matching Deals'));
  assert.ok(!container.children[1].innerHTML.includes('Unlimited Cells'));
  assert.ok(container.children[2].innerHTML.includes('Specific IDs — overrides Catalog Filters'));
  assert.ok(container.children[2].innerHTML.includes('for="ext-specific-items"'));
});

test('profile tab gets adjacent cache help wired by aria-describedby', async () => {
  const navParent = makeEl('nav-parent');
  const navList = makeEl('nav-list');
  navList.parentNode = navParent;
  navList.nextSibling = null;
  const limitedsItem = makeEl('limiteds-inventory-nav-item');
  const ugcItem = makeEl('ugc-inventory-nav-item');
  ugcItem.parentNode = navList;
  const document = {
    getElementById: (id) => ({ 'limiteds-inventory-nav-item': limitedsItem, 'ugc-inventory-nav-item': ugcItem }[id] || null),
    querySelector: () => ({ getAttribute: () => 'border-radius: 20px;' }),
    querySelectorAll: () => [],
    createElement: () => makeEl(),
    addEventListener() {},
  };
  const win = { mixer_asset_list: [] };
  const sandbox = {
    window: win, document, localStorage: makeLocalStorage(), console,
    setTimeout, setInterval: (fn) => setTimeout(fn, 0), clearInterval() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(read('profile.js'), sandbox, { filename: 'profile.js' });
  await flush();
  const help = navParent.children.find((c) => c.id === 'catalog-limiteds-help');
  assert.ok(help, 'help paragraph inserted adjacent to nav');
  assert.ok(help.textContent.includes("player's limiteds"), help.textContent);
  assert.ok(help.textContent.includes('last catalog result'), help.textContent);
  const li = navList.children[0];
  assert.strictEqual(li.children[0]._attrs['aria-describedby'], 'catalog-limiteds-help');
});
