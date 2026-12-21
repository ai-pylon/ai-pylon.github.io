// APPFORGE_MULTIUSER_NEXT #7: the page's WebCrypto sealing (appui/src/runtime/sealed.js) interoperates with the
// device side (daemons/pylon_e2e.py): a request sealed here opens on the "device", its sealed reply opens here,
// a tampered envelope does not, and a changed device key is used only after a confirmation.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
const S = require('../src/runtime/sealed.js');
const DAEMONS = path.resolve(__dirname, '..', '..', 'daemons');
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
const PYARGS = process.platform === 'win32' && !process.env.PYTHON ? ['-3'] : [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sealed-'));
const keyPath = path.join(dir, '.e2e-key.pem');

function py(code, input) {
  return execFileSync(PY, [...PYARGS, '-c', 'import sys; sys.path.insert(0, sys.argv[1]); ' + code, DAEMONS, keyPath],
                      { input: input || '', encoding: 'utf-8' }).trim();
}
function hasCryptography() {
  try { py('import cryptography'); return true; } catch (e) { return false; }
}

test('sealed request opens on the device and the sealed reply opens on the page', { skip: !hasCryptography() }, async () => {
  const pub = py('import pylon_e2e as E; print(E.public_key_b64(sys.argv[2]))');
  const { envelope, key } = await S.seal(pub, { app: 'ai/llm_server', op: 'backends', args: { secret: 'x' } });
  assert.ok(!JSON.stringify(envelope).includes('llm_server') && !JSON.stringify(envelope).includes('secret'));
  // the device: open, "run", seal the reply (as cap:pylon.app.sealed does)
  const sealedReply = py(
    'import json, pylon_e2e as E; env = json.load(sys.stdin); req, k = E.open_envelope(env, sys.argv[2]); ' +
    "print(json.dumps(E.seal({'ok': True, 'status': 200, 'reply': {'echo': req}}, k)))", JSON.stringify(envelope));
  const reply = await S.open(JSON.parse(sealedReply), key);
  assert.deepStrictEqual(reply.reply.echo, { app: 'ai/llm_server', op: 'backends', args: { secret: 'x' } });
  // tampered: a flipped byte of the ciphertext does not open on the device
  const ct = Buffer.from(envelope.ct, 'base64'); ct[0] ^= 1;
  assert.throws(() => py('import json, pylon_e2e as E; E.open_envelope(json.load(sys.stdin), sys.argv[2])',
                         JSON.stringify({ ...envelope, ct: ct.toString('base64') })));
});

test('call() pins the device key and asks before using a changed one', { skip: !hasCryptography() }, async () => {
  const pub = py('import pylon_e2e as E; print(E.public_key_b64(sys.argv[2]))');
  const sent = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push([url, body.host]);
    const out = py('import json, pylon_e2e as E; env = json.load(sys.stdin); req, k = E.open_envelope(env, sys.argv[2]); ' +
                   "print(json.dumps({'ok': True, 'sealed': E.seal({'ok': True, 'status': 200, 'reply': {'op': req['op']}}, k)}))",
                   JSON.stringify(body.envelope));
    return { json: async () => JSON.parse(out) };
  };
  const r = await S.call({ device: 'pc1', devicePub: pub, app: 'ai/llm_server', op: 'backends', base: '/p', fetch });
  assert.deepStrictEqual(r, { op: 'backends' });
  assert.deepStrictEqual(sent, [['/p/v1/apps/providers/pylon/sealed_call', 'pc1']]);
  // another key for pc1 (a swapped key): refused unless confirmed - nothing is sent
  const other = py('import pylon_e2e as E; print(E.public_key_b64(sys.argv[2] + ".other"))');
  await assert.rejects(S.call({ device: 'pc1', devicePub: other, app: 'a/b', op: 'x', fetch, confirm: async () => false }),
                       /key changed/);
  assert.strictEqual(sent.length, 1);
  assert.ok(await S.checkPin('pc1', other, async () => true));     // confirmed: the new key is pinned
  S.setSealedOnly('ai/llm_server', true);
  assert.ok(S.wants('ai/llm_server') && !S.wants('office/outlook'));
});
