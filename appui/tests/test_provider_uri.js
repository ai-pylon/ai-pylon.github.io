// AppUIProviderUri against the shared address cases of framework/layer_uri.py.
//   node --test framework/appui/tests/test_provider_uri.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const U = require('../src/runtime/provider-uri.js');
// the shared cases live with framework/layer_uri.py: pylon-server/fwk/tests (split workspace) or framework/tests
const CASES = [path.join(__dirname, '..', '..', '..', 'pylon-server', 'fwk', 'tests', 'layer_uri_cases.json'),
  path.join(__dirname, '..', '..', 'tests', 'layer_uri_cases.json')].find(p => require('fs').existsSync(p));
const { cases, pylon } = CASES ? require(CASES) : { cases: [], pylon: [] };

test('tool:// addresses: the shared cases of framework/tool_uri', () => {
  const tools = CASES ? (require(CASES).tool || []) : [];
  assert.ok(!CASES || tools.length > 0, 'the shared file has tool cases');
  for (const c of tools) {
    const t = U.toolSplit(c.in);
    if (c.split === null) { assert.strictEqual(t, null, c.in); assert.strictEqual(U.isTool(c.in), false, c.in); continue; }
    assert.deepStrictEqual([t.hosts, t.app, t.op], [c.hosts, c.app, c.op], c.in);
    assert.strictEqual(U.toolFormat(t.app, t.op, t.hosts), c.normalized, c.in);
  }
  assert.throws(() => U.toolFormat('pptx_diagrams'));
  assert.strictEqual(U.split('tool://documents/pptx_diagrams'), null);       // not a vfs / vis / vrs address
});

test('shared pylon:// written / routing forms', () => {
  assert.ok(!CASES || (pylon || []).length > 0, 'the shared file has pylon cases');
  for (const c of pylon || []) {
    if (c.to_only) { assert.strictEqual(U.toPylon(c.routing), c.to, c.routing); continue; }
    assert.strictEqual(U.fromPylon(c.written), c.routing, c.written);
    if (c.routing !== null) assert.strictEqual(U.toPylon(c.routing), c.written, c.routing);
  }
  assert.deepStrictEqual(U.pylonSplit('pylon://AF/vfs:///x'), { host: 'af', address: 'vfs:///x' });
  assert.strictEqual(U.providerOf('pylon://af/vis://mom://x'), 'pylon');
});

test('shared layer_uri cases', () => {
  for (const c of cases) {
    const a = U.split(c.in);
    if (c.canonical === null) {
      assert.strictEqual(a, null, c.in);
      assert.strictEqual(U.canonical(c.in), c.in, c.in);
      continue;
    }
    assert.deepStrictEqual([a.endpoint, a.path, a.legacy], [c.endpoint, c.path, c.legacy], c.in);
    assert.strictEqual(U.canonical(c.in), c.canonical, c.in);
    assert.ok(U.same(c.in, c.canonical), c.in);
  }
});

test('providerOf / format / vfs', () => {
  assert.strictEqual(U.providerOf('vrs://gemini://abc'), 'gemini');
  assert.strictEqual(U.providerOf('vrs://gemini/abc'), 'gemini');
  assert.strictEqual(U.providerOf('vfs://C:/x'), '');
  assert.strictEqual(U.format('vis', 'mom', ''), 'vis://mom://');
  assert.throws(() => U.format('x', 'a'));
  assert.deepStrictEqual(U.split('vfs://git://ih/master/a.md'), { layer: 'vfs', endpoint: 'git', path: 'ih/master/a.md', legacy: false });
  assert.strictEqual(U.canonical('vfs://C:/x'), 'vfs://C:/x');
});


test('openUrl: one batched router.open_url call per tick, cached after (PROVIDERS_NEXT #9)', async () => {
  const calls = [];
  global.fetch = (url, init) => {
    calls.push({url, body: JSON.parse(init.body)});
    const uris = JSON.parse(init.body).uris;
    return Promise.resolve({json: () => Promise.resolve({ok: true, results: uris.map(u => ({uri: u,
      open_url: u.startsWith('vrs') ? '/apps/ai/vrs/?uri=' + encodeURIComponent(u) : '/apps/knowledge/workspace/?vfs=' + encodeURIComponent(u)}))})});
  };
  const [a, b, c] = await Promise.all([U.openUrl('vis://mom://X'), U.openUrl('vrs://glean://all'), U.openUrl('vis://mom://X')]);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, '/v1/apps/platform/provider_router/open_url');
  assert.deepStrictEqual(calls[0].body.uris, ['vis://mom://X', 'vrs://glean://all']);
  assert.strictEqual(a, c);
  assert.ok(b.startsWith('/apps/ai/vrs/?uri='));
  await U.openUrl('vis://mom://X');
  assert.strictEqual(calls.length, 1, 'a second ask is served from the cache');
  assert.strictEqual(await U.openUrl(''), null);
  delete global.fetch;
});
