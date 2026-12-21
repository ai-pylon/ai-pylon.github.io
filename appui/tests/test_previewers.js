const test = require("node:test");
const assert = require("node:assert");

let calls = 0, reply = null;
global.fetch = async () => { calls++; return reply(); };
global.window = {};
const P = require("../src/runtime/previewers.js");

const SPECS = [
  { app_id: "a/md", ext: [".md"], url: "/apps/a/md/" },
  { app_id: "a/marp", ext: [".marp.md"], url: "/apps/a/marp/?x=1" },
  { app_id: "a/vid", ext: ["mp4", ".mkv"], url: "/apps/a/vid/" },
];

test("extMatchLen: the longest extension wins, with or without the dot, case-insensitive", () => {
  assert.equal(P.extMatchLen("Talk.MARP.md", [".md", ".marp.md"]), 8);
  assert.equal(P.extMatchLen("a.mp4", ["mp4"]), 4);
  assert.equal(P.extMatchLen("mp4", ["mp4"]), 0);              // a bare name is not an extension
  assert.equal(P.extMatchLen("a.txt", [".md"]), 0);
});

test("forName: best match first, ties keep the host's priority order", () => {
  assert.deepEqual(P.forName("x.marp.md", SPECS).map(s => s.app_id), ["a/marp", "a/md"]);
  assert.deepEqual(P.forName("x.mkv", SPECS).map(s => s.app_id), ["a/vid"]);
  assert.deepEqual(P.forName("x.zip", SPECS), []);
});

test("pageUrl: src, embed, panes and params are encoded; an existing ? is continued", () => {
  assert.equal(P.pageUrl(SPECS[0], "vfs://x/a b"), "/apps/a/md/?src=vfs%3A%2F%2Fx%2Fa%20b");
  assert.equal(P.pageUrl(SPECS[1], "s", { embed: true, panes: "content,right", params: { t: 5 } }),
    "/apps/a/marp/?x=1&src=s&t=5&embed=1&panes=content%2Cright");
});

test("load: fetched once and shared; a failed load is retried, not cached", async () => {
  reply = () => ({ ok: false });
  assert.deepEqual(await P.load(), []);
  assert.equal(calls, 1);
  reply = () => ({ ok: true, json: async () => ({ ok: true, previewers: SPECS }) });
  assert.equal((await P.load()).length, 3);                    // the failure was not cached
  assert.equal(calls, 2);
  const [a, b] = await Promise.all([P.load(), P.load()]);
  assert.equal(calls, 2);                                      // one request for every caller
  assert.equal(a, b);
  assert.equal(P.list().length, 3);
});
