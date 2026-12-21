"""pylon_e2e.py - END-TO-END sealed calls between a member's browser and HIS PC through a shared frontend
(APPFORGE_MULTIUSER #33, prototype). The frontend only routes ciphertext: it sees which device is called, never the
app, op, arguments or reply.

Protocol (v1):
  * the PC holds a P-256 key pair (<token dir>/.e2e-key.pem, owner-only); its public key (uncompressed point,
    base64) travels in the bridge registration (meta e2e_pub) so the member's page can pin it;
  * the browser makes an ephemeral P-256 key, ECDH with the PC key, HKDF-SHA256(info 'pylon-e2e-v1') -> a 256-bit
    AES-GCM key, and sends envelope {eph, nonce, ct} where ct = AES-GCM(JSON {app, op, args}, aad 'pylon-e2e-v1');
  * cap:pylon.app.sealed opens it, applies the SAME checks as a plain call (caller attestation, deny / allow lists),
    runs the op and answers {sealed: {nonce, ct}} with the same key (a fresh nonce). WebCrypto does all of this
    natively (ECDH P-256, HKDF, AES-GCM) - the page needs no library.
Needs the ``cryptography`` package on the PC; without it ``available()`` is False and the method answers so.
"""
from __future__ import annotations

import base64
import json
import os
from pathlib import Path

INFO = b'pylon-e2e-v1'
MAX_CT = 4 * 1024 * 1024


def available():
    try:
        import cryptography  # noqa: F401
        return True
    except ImportError:
        return False


def _b64(b):
    return base64.b64encode(b).decode('ascii')


def _key(path):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    p = Path(path)
    if p.is_file():
        return serialization.load_pem_private_key(p.read_bytes(), password=None)
    k = ec.generate_private_key(ec.SECP256R1())
    pem = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    p.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(p), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(pem)
    return k


def public_key_b64(path):
    """The PC's public key (uncompressed point, base64) - created on first use."""
    from cryptography.hazmat.primitives import serialization
    return _b64(_key(path).public_key().public_bytes(serialization.Encoding.X962,
                                                      serialization.PublicFormat.UncompressedPoint))


def _derive(priv, peer_raw):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), peer_raw)
    shared = priv.exchange(ec.ECDH(), peer)
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=INFO).derive(shared)


def seal(obj, key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = os.urandom(12)
    return {'nonce': _b64(nonce), 'ct': _b64(AESGCM(key).encrypt(nonce, json.dumps(obj).encode('utf-8'), INFO))}


def unseal(env, key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return json.loads(AESGCM(key).decrypt(base64.b64decode(env['nonce']), base64.b64decode(env['ct']), INFO))


def open_envelope(env, key_path):
    """-> (request dict, aes key). Raises ValueError on anything malformed or tampered."""
    if not isinstance(env, dict) or not all(isinstance(env.get(k), str) for k in ('eph', 'nonce', 'ct')):
        raise ValueError('envelope: {eph, nonce, ct}')
    if len(env['ct']) > MAX_CT:
        raise ValueError('envelope too large')
    try:
        k = _derive(_key(key_path), base64.b64decode(env['eph']))
        req = unseal(env, k)
    except Exception as exc:  # noqa: BLE001 - InvalidTag, bad point, bad base64
        raise ValueError('the envelope does not open with this device key (%s)' % type(exc).__name__) from None
    if not isinstance(req, dict) or not isinstance(req.get('app'), str) or not isinstance(req.get('op'), str):
        raise ValueError('sealed request: {app, op, args?}')
    return req, k


def sealed(app, args, ctx, key_path):
    """cap:pylon.app.sealed: open, check like a plain call (PylonApp.call does the checks), run, seal the reply."""
    if not available():
        return {'ok': False, 'error': 'sealed calls need the cryptography package on this device',
                'error_category': 'unavailable'}
    try:
        req, k = open_envelope((args or {}).get('envelope'), key_path)
    except ValueError as exc:
        return {'ok': False, 'error': str(exc), 'error_category': 'validation'}
    r = app.call({'app': req['app'], 'op': req['op'], 'args': req.get('args') if isinstance(req.get('args'), dict) else {},
                  'trace': (args or {}).get('trace'), 'compress': False}, ctx)
    return {'ok': True, 'sealed': seal(r, k)}
