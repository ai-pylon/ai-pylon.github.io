// Link stubs in the Workspace tree backends (src/37_workspace_backends.js): a stub the server shows as a folder-like pylon
// 'link' entry must list / read / open its TARGET (it used to list <ws>/<stub name> -> 'not a directory' -> an empty
// folder). Both backends: selfWsBackend (a workspace on this host) and remoteScopeBackend (a remote ssh workspace, where
// a stub's file:/// target is on that ssh host). A stub to a FILE expands to that one file.
// Run: node tests/link_stub_backends.test.js   (from pages/knowledge/workspace)
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const SRC = path.join(__dirname, "..", "src");
const APPUI = path.join(__dirname, "..", "..", "..", "..", "appui", "src", "runtime");

const same = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);   // vm-realm arrays: compare by value
const ctx = { console, setTimeout, Promise, JSON, Object, String, RegExp, Array, Error };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["provider-uri.js", "link-stub.js"]) {
  const p = path.join(APPUI, f);
  if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, "utf8"), ctx, { filename: f });
}
assert.ok(ctx.AppUILinkStub, "AppUILinkStub loaded");
vm.runInContext(fs.readFileSync(path.join(SRC, "08_listing_markers.js"), "utf8"), ctx, { filename: "08_listing_markers.js" });
vm.runInContext(fs.readFileSync(path.join(SRC, "37_workspace_backends.js"), "utf8") + "\n;this._create = _createWorkspaceTreeBackends;",
                ctx, { filename: "37_workspace_backends.js" });
ctx.AppUIAsyncCache = { create: () => ({ get: (k, fn) => fn(), clear: () => {} }) };

// the fake server: /v1/vfs/list by url
const LISTS = {};
const seen = [];
function fakeFetch(url, opts) {
  const body = JSON.parse(opts.body);
  seen.push(body.url);
  const j = LISTS[body.url] || { ok: false, error: "not a directory", missing: true };
  return Promise.resolve({ ok: true, json: () => Promise.resolve(j) });
}
ctx.fetch = fakeFetch;
const stub = (name, target) => ({ name, kind: "dir", hasChildren: true, link: true, ref: true, mount: true, refKind: "link", target,
  pylon: { kind: "link", name, target, stub: name + ".vfs.pylon" }, pylon_kind: "link" });

const state = { host: "remote", user: "u" };
const B = ctx._create({ state, BASE: "", listingCache: { get: (k, fn) => fn(), clear() {} },
  _prefetchTake: () => null, _prefetchPending: () => null, _nodeArchiveUrl: () => null, sshUrl: u => u,
  _vfsWriteOps: () => ({}), _ensureSshSession: () => Promise.resolve(true), _wsGitCache: {}, _wsGitProbe: null, _vfsListFetch: fakeFetch });

(async () => {
  // ---- this host's workspace ----
  LISTS["vfs://C:/ws/"] = { ok: true, entries: [stub("docs", "vfs://file:///C:/repo/docs"), stub("agents", "vfs://file:///C:/repo/AGENTS.md"),
                                                 { name: "plain", kind: "dir" }] };
  LISTS["vfs://file:///C:/repo/docs"] = { ok: true, entries: [{ name: "a.md", kind: "file" }, { name: "sub", kind: "dir" }] };
  LISTS["vfs://file:///C:/repo/docs/sub"] = { ok: true, entries: [{ name: "b.md", kind: "file" }] };
  const be = B.selfWsBackend("C:/ws", true);
  const top = await be.list("");
  const docs = top.entries.find(e => e.name === "docs");
  assert.ok(docs.hasChildren && docs.type === "dir" && docs.data.stub && docs.data.target === "vfs://file:///C:/repo/docs", "self: stub marked");
  same((await be.list("docs")).entries.map(e => e.name), ["a.md", "sub"], "self: stub lists its target");
  same((await be.list("docs/sub")).entries.map(e => e.name), ["b.md"], "self: a folder under the target");
  assert.strictEqual(be.absPath({ path: "docs/sub/b.md" }), "vfs://file:///C:/repo/docs/sub/b.md", "self: a file under it opens the target");
  const ag = await be.list("agents");
  same(ag.entries.map(e => e.name), ["AGENTS.md"], "self: a stub to a file shows that file");
  assert.strictEqual(be.absPath({ path: "agents/AGENTS.md" }), "vfs://file:///C:/repo/AGENTS.md", "self: and opens it");
  assert.strictEqual(be.absPath({ path: "plain/x.md" }), "vfs://C:/ws/plain/x.md", "self: a plain folder is not rerouted");

  // ---- a remote ssh workspace (remote) ----
  LISTS["vfs://ssh://remote/repo/"] = { ok: true, entries: [stub("lib", "vfs://file:///srv/lib"), stub("cfg", "vfs:///etc/app.conf")] };
  LISTS["vfs://ssh://remote/srv/lib"] = { ok: true, entries: [{ name: "x.py", kind: "file" }] };
  const rb = B.remoteScopeBackend("/repo", true);
  const rtop = await rb.list("");
  const lib = rtop.entries.find(e => e.name === "lib");
  assert.ok(lib.type === "dir" && lib.data.stub && lib.data.target === "vfs://ssh://remote/srv/lib", "remote: stub target is on the ssh host");
  same((await rb.list("lib")).entries.map(e => e.name), ["x.py"], "remote: stub lists its target");
  assert.strictEqual(rb.absPath({ path: "lib/x.py" }), "vfs://ssh://remote/srv/lib/x.py", "remote: a file under it opens the target");
  same((await rb.list("cfg")).entries.map(e => e.name), ["app.conf"], "remote: a stub to a file shows that file");
  assert.strictEqual(rb.absPath({ path: "cfg/app.conf" }), "vfs://ssh://remote/etc/app.conf", "remote: and opens it");
  assert.strictEqual(rb.absPath({ path: "other/y" }), "vfs://ssh://remote/repo/other/y", "remote: a plain path is not rerouted");
  console.log("ok - link stubs list / open their targets in both Workspace tree backends (" + seen.length + " listings)");
})().catch(e => { console.error("FAIL", e && e.message || e); process.exit(1); });
