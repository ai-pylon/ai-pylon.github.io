// The shared SSE worker must not REOPEN its live connection when another tab / bus joins: a reopen broadcast
// 'connected' to every port, every already-connected bus dispatched _system/reconnected, and the Workspace page
// re-fetched /v1/ws/bootstrap ~2x per second.
//   node --test pylon-client/appui/tests/test_sse_worker.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const opened = [];
  class FakeES {
    constructor(url) { this.url = url; this.readyState = 0; opened.push(this); }
    close() { this.readyState = 2; }
  }
  FakeES.OPEN = 1;
  const self = {};
  const ctx = vm.createContext({ self, EventSource: FakeES, setTimeout: () => 0, JSON });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'runtime', 'sse-worker.js'), 'utf8'), ctx);
  function port() {
    const p = { sent: [], postMessage(m) { this.sent.push(typeof m === 'string' ? JSON.parse(m) : m); } };
    self.onconnect({ ports: [p] });
    return p;
  }
  return { self, opened, port };
}

test('a joining port reuses the live connection', () => {
  const w = load();
  const a = w.port();
  a.onmessage({ data: { type: 'subscribe', channels: ['files@u@h', 'app_registry'], endpoint: '/v1/events' } });
  assert.strictEqual(w.opened.length, 1);
  w.opened[0].readyState = 1; w.opened[0].onopen();
  a.sent.length = 0;
  const b = w.port();                                   // another tab / a rebuilt bus joins
  b.onmessage({ data: { type: 'subscribe', channels: ['app_registry'], endpoint: '/v1/events' } });
  assert.strictEqual(w.opened.length, 1, 'no second EventSource');
  assert.strictEqual(w.opened[0].readyState, 1, 'the live connection stays open');
  assert.deepStrictEqual(a.sent, [], 'the first port sees no status churn (no reconnected)');
  assert.deepStrictEqual(b.sent.map(m => m.state), ['connected']);
});

test('a new channel still reconnects with the union', () => {
  const w = load();
  const a = w.port();
  a.onmessage({ data: { type: 'subscribe', channels: ['x'], endpoint: '/v1/events' } });
  w.opened[0].readyState = 1; w.opened[0].onopen();
  const b = w.port();
  b.onmessage({ data: { type: 'subscribe', channels: ['y'], endpoint: '/v1/events' } });
  assert.strictEqual(w.opened.length, 2);
  assert.match(w.opened[1].url, /channels=x,y/);
});

test('an idle worker with known channels connects when a port arrives', () => {
  const w = load();
  const a = w.port();
  a.onmessage({ data: { type: 'subscribe', channels: ['x'], endpoint: '/v1/events' } });
  w.opened[0].onerror();                                // dropped: eventSource cleared, retry scheduled
  w.port();
  assert.strictEqual(w.opened.length, 2, 'the arriving port reconnects the idle worker');
});
