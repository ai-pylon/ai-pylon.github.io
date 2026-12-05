/* node --test framework/appui/tests/test_daemon_ports.js
 * AppUIDaemonPorts: the EventBus broker base a page subscribes to. Behind the aiweb gateway the page's own origin
 * (same-origin /subscribe), never a stale session-cached port, and never http://127.0.0.1 on a remote page. */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function load({origin, hostname, port, protocol = 'http:', cached = null, ports = {'apps/events': 8910}, fail = false}) {
  const store = new Map(cached ? [['daemon_ports', JSON.stringify(cached)]] : []);
  const calls = [];
  let answer = ports;
  const sandbox = {
    console, AbortSignal, JSON, String,
    location: {origin, hostname, port, protocol},
    sessionStorage: {getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v)},
    fetch: async (url, opts) => {
      calls.push([url, opts && opts.cache]);
      if (fail) throw new Error('down');
      return {ok: true, status: 200, json: async () => answer};
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/runtime/daemon-ports.js'), 'utf8'), sandbox);
  return {api: sandbox.AppUIDaemonPorts, calls, store, setAnswer: a => { answer = a; }};
}

test('the page own port -> the page origin (same-origin subscribe through the gateway)', async () => {
  const {api} = load({origin: 'http://127.0.0.1:8910', hostname: '127.0.0.1', port: '8910'});
  assert.equal(await api.urlAsync('apps/events'), 'http://127.0.0.1:8910');
});

test('another local port stays http://127.0.0.1:<port> (a direct sibling daemon)', async () => {
  const {api} = load({origin: 'http://127.0.0.1:8910', hostname: '127.0.0.1', port: '8910', ports: {'apps/events': 60074}});
  assert.equal(await api.urlAsync('apps/events'), 'http://127.0.0.1:60074');
});

test('a stale session-cached port is re-checked once per page load', async () => {
  const {api, calls, store} = load({origin: 'http://127.0.0.1:8910', hostname: '127.0.0.1', port: '8910',
                                    cached: {'apps/events': 60074}});
  assert.equal(await api.urlAsync('apps/events'), 'http://127.0.0.1:8910');     // the host's answer wins
  assert.equal(calls.length, 1);
  await api.urlAsync('apps/events');
  assert.equal(calls.length, 1);                                                // once per page, not per call
  assert.equal(JSON.parse(store.get('daemon_ports'))['apps/events'], 8910);     // and the cache is corrected
});

test('the host unreachable -> the session cache is the fallback', async () => {
  const {api} = load({origin: 'http://127.0.0.1:8910', hostname: '127.0.0.1', port: '8910', fail: true,
                      cached: {'apps/events': 8910}});
  assert.equal(await api.urlAsync('apps/events'), 'http://127.0.0.1:8910');
});

test('a remote (non-loopback) page always uses its own origin', async () => {
  const {api} = load({origin: 'https://af.example', hostname: 'af.example', port: '', protocol: 'https:',
                      ports: {'apps/events': 60074}});
  assert.equal(await api.urlAsync('apps/events'), 'https://af.example');
});

test('refresh() asks the host again and returns the new base', async () => {
  const t = load({origin: 'http://127.0.0.1:8910', hostname: '127.0.0.1', port: '8910', ports: {'apps/events': 60074}});
  assert.equal(await t.api.urlAsync('apps/events'), 'http://127.0.0.1:60074');
  t.setAnswer({'apps/events': 8910});
  assert.equal(await t.api.refresh('apps/events'), 'http://127.0.0.1:8910');
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1][1], 'no-store');
});
