// #9 — in-process unit check for the tree-state sanitizer's per-key prune rules.
//
// It loads the BUILT app.js in a minimal sandbox (stubbing the browser globals
// the IIFE touches) and asserts window._treeStateKeepKey (the pure predicate the
// live _sanitizeTreeState delegates to) keeps/drops the right keys — so the
// prune rules can't silently regress. Pure logic, no DOM/network.
//
//   node pages/documents/remote_ws/tests/test_tree_state_prune.js
//
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'app.js');
const src = fs.readFileSync(APP, 'utf8');

// Minimal browser-ish sandbox. The IIFE references many globals at DEFINE time
// only through functions (not executed), but a few are touched while the module
// body runs; stub them generously so requiring the file doesn't throw.
const noop = function () {};
const store = {};
const localStorageStub = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const win = {};
const docStub = new Proxy({}, { get: () => function () { return docStub; } });
const sandbox = {
  window: win, self: win, globalThis: win,
  document: docStub,
  localStorage: localStorageStub, sessionStorage: localStorageStub,
  navigator: { userAgent: 'node' },
  location: { search: '', href: 'http://localhost/', pathname: '/' },
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
  EventSource: function () { return { addEventListener: noop, close: noop }; },
  URLSearchParams,
  requestIdleCallback: fn => setTimeout(fn, 0),
};
win.window = win; win.self = win; win.document = docStub;
win.localStorage = localStorageStub; win.sessionStorage = localStorageStub;
win.location = sandbox.location; win.navigator = sandbox.navigator;
win.addEventListener = noop; win.removeEventListener = noop;
win.AppUIStorage = { getJSON: () => ({}), setJSON: noop };

vm.createContext(sandbox);
try {
  vm.runInContext(src, sandbox, { filename: 'app.js', timeout: 5000 });
} catch (e) {
  // The module may throw late (it tries to mount UI). We only need the pure
  // predicate to have been defined on window before any such throw.
}

const keep = win._treeStateKeepKey;
let failures = 0;
function assert(cond, msg) { if (!cond) { console.log('FAIL:', msg); failures++; } else { console.log('ok  :', msg); } }

if (typeof keep !== 'function') {
  console.log('FAIL: window._treeStateKeepKey was not exported from app.js');
  process.exit(1);
}

const BR = 'remote-ws-wsfolder-tree';   // multi-root Browse tree (requires __rootN/)
const WS = 'remote-ws-workspace-tree';  // may be single-root (no prefix required)

// --- Browse tree (prefix REQUIRED) ---
assert(keep(BR, '__root0/Users/me/proj') === true, 'BR keeps a normal prefixed local path');
assert(keep(BR, '__root1/etc/nginx') === true, 'BR keeps an endpoint-root prefixed path');
assert(keep(BR, 'Users/me/proj') === false, 'BR drops a non-prefixed (stale) key');
assert(keep(BR, '__root0/dev-host.lab.example.net') === false, 'BR drops a __root0/<FQDN> host-leak key');
assert(keep(BR, '__root0/devhost') === true, 'BR keeps a dotless first segment (a plain folder name)');
assert(keep(BR, '__root0/host.sub.example/sub') === false, 'BR drops a dotted-FQDN first segment under a root');
assert(keep(BR, '__glsrv/gitlab.example/repo') === false, 'BR drops a stale __glsrv endpoint-prefix key');
assert(keep(BR, '__ep/ssh/host') === false, 'BR drops a stale __ep/ key');

// --- shared rules (both trees) ---
assert(keep(WS, 'Users/me/proj') === true, 'WS keeps a non-prefixed key (single-root allowed)');
assert(keep(BR, '__root0/a/workspace/b/workspace/c') === false, 'compounded workspace/..workspace self-path dropped');
assert(keep(BR, '__root0/' + 'x/'.repeat(45)) === false, 'absurd depth dropped');
assert(keep(BR, '__root0/' + 'y'.repeat(700)) === false, 'absurdly long key dropped');
assert(keep(BR, 12345) === false, 'non-string key dropped');

console.log(failures === 0 ? '\nALL PASS' : '\n' + failures + ' FAILURE(S)');
process.exit(failures === 0 ? 0 : 1);
