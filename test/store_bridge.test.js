const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', 'stores', file), 'utf8');
const bridge = read('bridge.js');
const main = read('drop_main.js');
const origin = 'https://www.rolimons.com';
const ready = { type: 'LIMDEX_FILTERS_READY' };
const cfg = { tiers: [100, 500, 1000], price_ranges: [{ low: 0, high: 2500, tol: 50 }],
  max_value_threshold: 2000, whitelist: ['44', '3456789012345'] };
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ pathname = '/catalog', config = cfg, consent = true, readStorage } = {}) {
  const listeners = { message: new Set(), storage: new Set(), pagehide: new Set(), pageshow: new Set() };
  const replies = [], posts = [], writes = [], alerts = [], reads = [];
  let onRequest, onChange, timer, click, pressed = 'false';
  const button = {
    getAttribute() { return pressed; },
    setAttribute(name, value) { if (name === 'aria-pressed') pressed = value; },
    addEventListener(_, fn) { click = fn; },
    classList: { toggle() {} },
  };
  const document = { getElementById: () => button };
  const window = {
    postMessage(value, target) {
      assert.equal(target, origin);
      posts.push(structuredClone(value));
    },
    addEventListener(type, fn) { listeners[type].add(fn); },
    removeEventListener(type, fn) { listeners[type].delete(fn); },
    filter_control_handler() {},
  };
  const shared = {
    window, document, location: { origin, pathname },
    setTimeout(fn) { timer = fn; return 1; },
    clearTimeout() { timer = undefined; },
  };
  const saved = { rcfConsentV1: consent, rcfDropCfg: config, rcfDropEnabled: true };
  vm.runInNewContext(bridge, {
    ...shared,
    chrome: {
      runtime: { id: 'test', onMessage: {
        addListener(fn) { onRequest = fn; },
        removeListener(fn) { if (onRequest === fn) onRequest = undefined; },
      } },
      storage: {
        local: {
          async get(keys) { reads.push(Array.from(keys)); return readStorage ? readStorage() : saved; },
          async set(v) { writes.push(v); },
        },
        onChanged: {
          addListener(fn) { onChange = fn; },
          removeListener(fn) { if (onChange === fn) onChange = undefined; },
        },
      },
    },
  });
  const local = {};
  const localStorage = {
    getItem(key) { return local[key] ?? null; },
    setItem(key, value) { local[key] = value; },
  };
  const page = vm.createContext({ ...shared, localStorage, button, alert(message) { alerts.push(message); } });
  return {
    replies, posts, writes, alerts, reads, local, localStorage,
    request(id = 'test') {
      return onRequest?.({ type: 'RCF_EXPORT_REQUEST' }, { id }, data => replies.push(structuredClone(data)));
    },
    receive(data, extra) {
      for (const listener of [...listeners.message]) listener({ source: window, origin, data, ...extra });
    },
    change(changes, area = 'local') { onChange?.(changes, area); },
    history(type, persisted = true) {
      for (const listener of [...listeners[type]]) listener({ persisted, isTrusted: true });
    },
    setPressed(value) { pressed = String(value); },
    timeout() { timer?.(); },
    setup(items) {
      window.item_details = items;
      vm.runInContext(main + '\nconst clearDrop = setupDropToggle(button);', page);
    },
    toggle() { click(); },
    state() { return structuredClone(vm.runInContext('[dropPending, dropHidden && Array.from(dropHidden)]', page)); },
    clear() { vm.runInContext('clearDrop()', page); },
    storage(storageArea = localStorage) {
      for (const listener of [...listeners.storage]) listener({ key: 'rcf_drop_enabled', storageArea });
    },
  };
}

test('ignore other routes, senders, frames and origins', async () => {
  for (const pathname of ['/catalogue', '/deals', '/player/123', '/catalog/test']) {
    const b = fixture({ pathname });
    assert.equal(b.request(), undefined);
    assert.deepEqual(b.reads, []);
  }
  const b = fixture({ pathname: '/catalog/' });
  assert.equal(b.request(), undefined);
  await settle();
  assert.equal(b.request('other'), false);
  assert.equal(b.request(), true);
  assert.deepEqual(b.posts, [ready, { type: 'RCF_EXPORT_REQUEST' }]);
  const reply = { type: 'RCF_EXPORT_RESPONSE', ids: [42, '43'], filters: { ignored: true } };
  reply.ids.untrusted = { nested: true };
  b.receive(reply, { source: {} });
  b.receive(reply, { origin: 'https://example.invalid' });
  assert.equal(b.replies.length, 0);
  b.receive(reply);
  b.receive(reply);
  b.timeout();
  assert.deepEqual(b.replies, [{ ids: [42, '43'] }]);
});

test('reject bad IDs and oversized arrays, never write page preferences into extension storage', async () => {
  const b = fixture();
  await settle();
  for (const ids of [null, [0], [-1], [true], [{}], ['=1+1'], ['17\n99'],
                     [Number.MAX_SAFE_INTEGER + 1], Array(50001).fill(1)]) {
    b.request();
    b.receive({ type: 'RCF_EXPORT_RESPONSE', ids });
    assert.deepEqual(b.replies.pop(), { error: 'invalid' });
  }
  for (const enabled of ['yes', {}, 0, false, true]) {
    b.receive({ type: 'RCF_DROP_STATE', from: 'page', enabled, rcfDropCfg: cfg });
  }
  assert.deepEqual(b.writes, []);
  assert.deepEqual(b.reads, [['rcfConsentV1', 'rcfDropCfg']]);
});

test('the popup gets one reply when the catalog is loading or unavailable', async () => {
  for (const error of ['loading', 'timeout']) {
    const b = fixture();
    await settle();
    b.request();
    if (error === 'loading') b.receive({ type: 'RCF_EXPORT_RESPONSE', error });
    b.timeout();
    b.receive({ type: 'RCF_EXPORT_RESPONSE', ids: [55] });
    assert.deepEqual(b.replies, [{ error }]);
  }
});

const check = rows => ({ type: 'RCF_DROP_CHECK', rows });
const result = ids => ({ type: 'RCF_DROP_RESULT', ids });
const sample = [42, 600, 301, 700, 0];

test('the store filter keeps unoccupied tiers when only 42000 items are listed', async () => {
  const b = fixture({ config: { tiers: [38000, 40000, 42000] } });
  await settle();
  b.setPressed(true);
  b.receive(check([[11, 42000, 39999, 39999, 0], [12, 42000, 40000, 40000, 0]]));
  assert.deepEqual(b.posts, [ready, result([11])]);
});

test('only return computed IDs, preserving strict previous tier, tolerance, projections, exceptions and max', async () => {
  const b = fixture();
  await settle();
  b.setPressed(true);
  b.receive(check([
    sample, [43, 600, 800, 449, 0], [44, 600, 301, 700, 0], [45, 600, 499, 499, 0],
    [46, 600, 450, 500, 0], [47, 600, 499, 700, 1], [48, 600, 700, 300, 1],
    [49, 500, 200, 200, 0], [50, 100, 0, 0, 0], [51, 2001, 300, 300, 0],
  ]));
  assert.deepEqual(b.posts, [ready, result([42, 43, 45, 47])]);
  b.receive(check([[99, 600, 1, 1, 0]]));
  assert.deepEqual(b.posts.at(-1), result([42, 43, 45, 47]));
  b.change({ rcfDropCfg: { newValue: { ...cfg, whitelist: ['42', '43', '44', '45', '47'] } } });
  assert.deepEqual(b.posts.at(-1), result([]));
  b.change({ rcfDropCfg: { newValue: { tiers: [] } } });
  assert.deepEqual(b.posts.at(-1), result(null));
  assert.deepEqual(b.writes, []);
});

test('disable computation until needed and reject invalid, excessive, cross-frame or duplicate inputs', async () => {
  const b = fixture();
  await settle();
  b.receive(check([sample]));
  b.setPressed(true);
  b.receive(check([sample]), { source: {} });
  b.receive(check([sample]), { origin: 'https://outside.invalid' });
  for (const rows of [null, {}, [null], [sample, sample], Array(50001).fill(sample),
    [[1]], [[...sample, {}]], [[0, 600, 1, 2, 0]], [[1, Infinity, 1, 2, 0]],
    [[1, 600, -1, 2, 0]], [[1, 600, 1, '2', 0]], [[1, 600, 1, 2, 7]]]) {
    b.receive(check(rows));
  }
  assert.deepEqual(b.posts, [ready]);
  b.receive(check([sample]));
  assert.deepEqual(b.posts.at(-1), result([42]));
  b.setPressed(false);
  b.change({ rcfDropCfg: { newValue: { tiers: [100] } } });
  assert.deepEqual(b.posts, [ready, result([42])]);
});

test('no consent or denied reads fail closed; revocation cancels pending exports and cannot be reversed in this tab', async () => {
  for (const consent of [false, 1, 'true', null]) {
    const b = fixture({ consent });
    await settle();
    b.change({ rcfConsentV1: { newValue: true } });
    assert.equal(b.request(), undefined);
    assert.deepEqual(b.posts, []);
  }
  const denied = fixture({ readStorage: () => Promise.reject(Error('denied')) });
  await settle();
  assert.deepEqual(denied.posts, []);
  for (const newValue of [false, undefined, 'true']) {
    const b = fixture();
    await settle();
    b.setPressed(true);
    b.receive(check([sample]));
    b.request();
    b.change({ rcfConsentV1: { newValue }, rcfDropCfg: { newValue: { tiers: [] } } });
    b.receive({ type: 'RCF_EXPORT_RESPONSE', ids: [1] });
    b.change({ rcfConsentV1: { newValue: true } });
    b.change({ rcfDropCfg: { newValue: cfg } });
    b.receive(check([sample]));
    b.timeout();
    assert.equal(b.request(), undefined);
    assert.deepEqual(b.replies, [{ error: 'revoked' }]);
    assert.deepEqual(b.posts, [ready, result([42]), { type: 'RCF_EXPORT_REQUEST' }]);
  }
});

test('revocation and setting changes win over delayed startup reads', async () => {
  for (const revoke of [false, true]) {
    let resolve;
    const b = fixture({ readStorage: () => new Promise(done => { resolve = done; }) });
    if (revoke) b.change({ rcfConsentV1: {} });
    b.change({ rcfDropCfg: { newValue: { tiers: [100] } } });
    resolve({ rcfConsentV1: true, rcfDropCfg: cfg });
    await settle();
    b.setPressed(true);
    b.receive(check([sample]));
    assert.deepEqual(b.posts, revoke ? [] : [ready, result([])]);
  }
});

test('Back cannot export or evaluate rules after a frozen tab missed revocation', async () => {
  for (const outcome of ['revoked', 'denied', 'event']) {
    let resolve;
    let saved = { rcfConsentV1: true, rcfDropCfg: cfg };
    const b = fixture({ readStorage: () => saved });
    await settle();
    b.history('pageshow', false);
    assert.equal(b.reads.length, 1);
    b.setPressed(true);
    b.receive(check([sample]));
    assert.equal(b.request(), true);
    b.history('pagehide');
    assert.deepEqual(b.replies, [{ error: 'revoked' }]);
    saved = new Promise(done => { resolve = done; });
    b.history('pageshow');
    assert.ok(!b.request());
    b.receive(check([sample]));
    if (outcome === 'event') {
      b.change({ rcfConsentV1: { newValue: false } });
      b.change({ rcfConsentV1: { newValue: true } });
      resolve({ rcfConsentV1: true });
    } else if (outcome === 'denied') resolve(Promise.reject(Error('storage unavailable')));
    else resolve({ rcfConsentV1: false });
    await settle();
    saved = { rcfConsentV1: true, rcfDropCfg: cfg };
    b.history('pageshow');
    await settle();
    assert.ok(!b.request());
    assert.deepEqual(b.posts, [ready, result([42]), { type: 'RCF_EXPORT_REQUEST' }]);
    assert.deepEqual(b.reads.at(-1), ['rcfConsentV1']);
  }
});

test('Back refreshes changed rules once and ignores late reads from an earlier restore', async () => {
  let resolve;
  let saved = { rcfConsentV1: true, rcfDropCfg: cfg };
  const b = fixture({ readStorage: () => saved });
  await settle();
  b.setPressed(true);
  b.receive(check([sample]));
  b.history('pagehide');
  saved = new Promise(done => { resolve = done; });
  b.history('pageshow');
  b.history('pagehide');
  saved = { rcfConsentV1: true, rcfDropCfg: { tiers: [100] } };
  b.history('pageshow');
  await settle();
  resolve({ rcfConsentV1: false });
  await settle();
  assert.deepEqual(b.posts, [ready, result([42]), result([])]);
  assert.equal(b.request(), true);
  b.receive({ type: 'RCF_EXPORT_RESPONSE', ids: [42] });
  assert.deepEqual(b.replies, [{ ids: [42] }]);
});

test('page toggle stays site-local, reloads, follows same partition and ignores late answers after Clear All', async () => {
  const items = {};
  for (const id of [42, 44]) {
    const row = [];
    row[5] = 301; row[8] = 700; row[22] = 600; row[25] = id;
    items['1:' + id] = row;
  }
  const b = fixture();
  await settle();
  b.setup(items);
  assert.deepEqual(b.posts, [ready]);
  b.toggle();
  assert.deepEqual(b.state(), [true, null]);
  b.receive(b.posts.at(-1));
  b.receive(b.posts.at(-1));
  assert.deepEqual(b.state(), [false, [42]]);
  assert.deepEqual(b.local, { rcf_drop_enabled: 'true' });
  b.change({ rcfDropCfg: { newValue: { tiers: [100] } } });
  b.receive(b.posts.at(-1));
  assert.deepEqual(b.state(), [false, []]);
  const restored = fixture();
  await settle();
  Object.assign(restored.local, b.local);
  restored.setup(items);
  restored.receive(restored.posts.at(-1));
  restored.receive(restored.posts.at(-1));
  assert.deepEqual(restored.state(), [false, [42]]);
  b.clear();
  assert.deepEqual(b.state(), [false, null]);
  Object.assign(restored.local, b.local);
  restored.storage({});
  assert.deepEqual(restored.state(), [false, [42]]);
  restored.storage();
  assert.deepEqual(restored.state(), [false, null]);
  b.toggle();
  b.receive(b.posts.at(-1));
  b.clear();
  b.receive(b.posts.at(-1));
  assert.deepEqual(b.state(), [false, null]);
  assert.deepEqual(b.local, { rcf_drop_enabled: 'false' });
  assert.deepEqual(b.writes, []);
});
