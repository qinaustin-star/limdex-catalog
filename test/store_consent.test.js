const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname, '..', 'stores', name), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(read, write) {
  const controls = {};
  const scripts = [];
  const navigations = [];
  const changes = new Set();
  const control = id => controls[id] ??= {
    addEventListener(type, fn) { this[type] = fn; },
  };
  const document = {
    getElementById: control, querySelector: control, createElement: () => ({}),
    body: { appendChild(node) { scripts.push(node.src); } },
  };
  const api = {
    storage: { local: { get: read, set: write }, onChanged: {
      addListener: fn => changes.add(fn), removeListener: fn => changes.delete(fn),
    } },
  };
  const context = { document, chrome: api, location: {
    search: '', pathname: '/catalog', replace(uri) { navigations.push(uri); },
  } };
  return {
    context, controls, scripts, navigations, changes,
    popup() { vm.runInNewContext(source('consent.js'), context); },
    bridge() {
      const code = source('start-bridge.js').replace('// STORE_BRIDGE', 'globalThis.started = true;');
      vm.runInNewContext(code, context);
    },
    change(value) {
      for (const listener of changes) listener({rcfConsentV1: {newValue: value}}, 'local');
    },
  };
}

test('startup does not open the popup or activate the bridge without an explicit boolean grant', async () => {
  for (const saved of [null, 'true', false, 1, undefined]) {
    const f = fixture(async key => {
      assert.equal(key, 'rcfConsentV1');
      return {rcfConsentV1: saved};
    }, () => assert.fail('Decline must not save preferences'));
    f.popup();
    f.bridge();
    await settle();
    assert.equal(f.controls.consent.hidden, false);
    f.controls['not-now'].click();
    assert.match(f.controls['consent-status'].textContent, /off/);
    assert.deepEqual(f.scripts, []);
    assert.equal(f.context.started, undefined);
    assert.equal(f.changes.size, 1);
  }
});

test('storage failures keep first use locked and report failed writes', async () => {
  const fail = async () => { throw Error('Storage unavailable'); };
  const f = fixture(fail, fail);
  f.popup();
  f.bridge();
  await settle();
  assert.match(f.controls['consent-status'].textContent, /Cannot read/);
  await f.controls['allow-filtering'].click();
  assert.deepEqual(f.scripts, []);
  assert.equal(f.context.started, undefined);
  assert.match(f.controls['consent-status'].textContent, /still off/);
  assert.equal(f.controls['allow-filtering'].disabled, false);
});

test('consent is persisted before activation, duplicate events load once, revocation reloads once', async () => {
  const saved = [];
  const f = fixture(async () => ({}), async data => {
    assert.deepEqual(Object.keys(data), ['rcfConsentV1']);
    saved.push(data.rcfConsentV1);
    f.change(data.rcfConsentV1);
  });
  f.popup();
  await settle();
  await f.controls['allow-filtering'].click();
  assert.deepEqual(f.scripts, ['popup.js']);
  await f.controls['turn-off'].click();
  assert.deepEqual(saved, [true, false]);
  assert.deepEqual(f.navigations, ['popup.html?off']);
  assert.equal(f.context.document.body.hidden, true);
});

test('a stale read cannot reverse withdrawal and private frames stay inactive', async () => {
  let resolve;
  const stale = new Promise(done => { resolve = done; });
  const f = fixture(() => stale);
  f.popup();
  f.bridge();
  f.change(undefined);
  resolve({rcfConsentV1: true});
  await settle();
  assert.deepEqual(f.scripts, []);
  assert.equal(f.context.started, undefined);
  for (const [pathname, privateWindow, expected] of [
    ['/catalog', true, undefined], ['/catalogue', false, undefined], ['/catalog/', false, true],
  ]) {
    const g = fixture(async () => ({rcfConsentV1: true}));
    g.context.location.pathname = pathname;
    g.context.chrome.extension = {inIncognitoContext: privateWindow};
    g.bridge();
    await settle();
    assert.equal(g.context.started, expected);
  }
});
