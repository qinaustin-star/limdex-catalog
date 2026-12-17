const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const bridge = fs.readFileSync(path.join(__dirname, '..', 'stores', 'bridge.js'), 'utf8');
const origin = 'https://www.rolimons.com';

function fixture(pathname = '/catalog') {
  const listeners = new Set();
  const replies = [], posts = [], changes = [];
  let onRequest, timer;
  const window = {
    postMessage(value, target) { posts.push([value.type, target]); },
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { listeners.delete(fn); },
  };
  vm.runInNewContext(bridge, {
    window, location: { origin, pathname },
    chrome: {
      runtime: { id: 'test', onMessage: { addListener(fn) { onRequest = fn; } } },
      storage: { local: { async get() { return {}; }, async set(v) { changes.push(v); } },
        onChanged: { addListener() {} } },
    },
    setTimeout(fn) { timer = fn; return 1; },
    clearTimeout() { timer = undefined; },
  });
  return {
    replies, posts, changes,
    request(id = 'test') {
      return onRequest?.({type: 'RCF_EXPORT_REQUEST'}, {id}, data => replies.push(JSON.parse(JSON.stringify(data))));
    },
    receive(data, extra) {
      for (const listener of [...listeners]) listener({source: window, origin, data, ...extra});
    },
    timeout() { timer?.(); },
  };
}

test('ignore other routes, senders, frames and origins', () => {
  for (const p of ['/catalogue', '/deals', '/player/123', '/catalog/test']) {
    assert.equal(fixture(p).request(), undefined);
  }
  const b = fixture('/catalog/');
  assert.equal(b.request('other'), false);
  assert.equal(b.request(), true);
  assert.deepEqual(b.posts, [['RCF_EXPORT_REQUEST', origin]]);
  const reply = {type: 'RCF_EXPORT_RESPONSE', ids: [42, '43'], filters: {ignored: true}};
  b.receive(reply, {source: {}});
  b.receive(reply, {origin: 'https://example.invalid'});
  assert.equal(b.replies.length, 0);
  b.receive(reply);
  b.receive(reply);
  b.timeout();
  assert.deepEqual(b.replies, [{ids: [42, '43']}]);
});

test('reject bad IDs and oversized arrays, only allow a boolean preference', () => {
  for (const ids of [null, [0], [-1], [true], [{}], ['=1+1'], ['17\n99'],
                     [Number.MAX_SAFE_INTEGER + 1], Array(50001).fill(1)]) {
    const b = fixture();
    b.request();
    b.receive({type: 'RCF_EXPORT_RESPONSE', ids});
    assert.deepEqual(b.replies, [{error: 'invalid'}]);
  }
  const b = fixture();
  for (const enabled of ['yes', {}, 0, false]) {
    b.receive({type: 'RCF_DROP_STATE', from: 'page', enabled, other: 'no'});
  }
  assert.deepEqual(JSON.parse(JSON.stringify(b.changes)), [{rcfDropEnabled: false}]);
});

test('the popup gets one reply when the catalog is loading or unavailable', () => {
  for (const error of ['loading', 'timeout']) {
    const b = fixture();
    b.request();
    if (error === 'loading') b.receive({type: 'RCF_EXPORT_RESPONSE', error});
    b.timeout();
    b.receive({type: 'RCF_EXPORT_RESPONSE', ids: [55]});
    assert.deepEqual(b.replies, [{error}]);
  }
});
