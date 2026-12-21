const test = require("node:test");
const assert = require("node:assert");
global.window = { AppUIProviderUri: require("../src/runtime/provider-uri.js") };
const L = require("../src/runtime/link-stub.js");

test("link stub names", () => {
  assert.equal(L.parseName("x.y.vfs.pylon").name, "x.y");
  assert.equal(L.isStub("a.twin.pylon"), false);
});
test("route: pylon chains, local targets", () => {
  let r = L.route({ layer: "vfs", address: "pylon://af/vfs:///x" });
  assert.equal(r.hostPath, "af//x");
  assert.equal(r.vfsUrl, "vfs://pylon://af//x");
  r = L.route({ layer: "vis", address: "pylon://af/pylon://s/vis://m://x" });
  assert.equal(r.hostPath, "af/pylon://s/m://x");
  r = L.route({ layer: "vfs", address: "vfs://ssh://h/x" });
  assert.equal(r.vfsUrl, "vfs://ssh://h/x");
  assert.equal(r.hostPath, "");
});
test("route: a ws:// target behind a pylon goes through that host's vfs (its workspaces resolve it)", () => {
  const r = L.route({ layer: "ws", address: "pylon://af/ws://MyWs/a.md" });
  assert.equal(r.layer, "vfs");
  assert.equal(r.vfsUrl, "vfs://pylon://af/ws://MyWs/a.md");
  assert.equal(r.hostPath, "af/ws://MyWs/a.md");
});
test("parse: a stub's own text -> the link object file/vfs emits", () => {
  const l = L.parse('{"target": "vfs://ssh://h/x", "title": "App", "role": "code", "link_kind": "ssh"}\n', "app.vfs.pylon");
  assert.deepEqual(l, { name: "app", layer: "vfs", target: "vfs://ssh://h/x", title: "App", role: "code", link_kind: "ssh", address: "vfs://ssh://h/x" });
  assert.equal(L.parse("nope", "app.vfs.pylon"), null);
  assert.equal(L.parse('{"target": "x"}', "plain.txt"), null);
});
test("nodeData: the reference-row contract (refKind / origin / target)", () => {
  const entry = { name: "app.vfs.pylon", kind: "file", target: "pylon://af/vfs://ssh://h/x", origin: "vfs", refKind: "ssh",
                  link: { name: "app", layer: "vfs", target: "vfs://ssh://h/x", address: "pylon://af/vfs://ssh://h/x", link_kind: "ssh" } };
  assert.deepEqual(L.nodeData(entry), { link: true, mount: false, refKind: "ssh", origin: "vfs", target: "pylon://af/vfs://ssh://h/x", stub: true });
  const bare = { name: "m.vis.pylon", kind: "file", link: { name: "m", layer: "vis", target: "vis://m://x", address: "vis://m://x" } };
  assert.deepEqual(L.nodeData(bare), { link: true, mount: false, refKind: "vis", origin: "vis", target: "vis://m://x", stub: true });
});
