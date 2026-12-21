"""Verify a signed ai-pylon release (APPFORGE_MULTIUSER_NEXT #5). Stdlib only (no cryptography package on a PC).

The deploy host signs ``ai-pylon-release:v1:<archive_sha256>`` with RSA PKCS#1 v1.5 / SHA-256 (platform/deploy's
release step, key in its vault). The PUBLIC key ships in every release at pylon-client/daemons/release_signing.pub.pem,
so an installed PC pins the key of the release it runs: a frontend that serves a different archive with a matching
meta (its SHA-256) cannot produce the signature and is refused.

    py -3 release_verify.py <meta.json> <public key pem>   -> exit 0 when the meta's signature is valid
"""
import base64
import hashlib
import json
import sys
from pathlib import Path

PREFIX = 'ai-pylon-release:v1:'
KEY_FILE = 'release_signing.pub.pem'
# DER DigestInfo prefix for SHA-256 (RFC 8017 9.2)
_SHA256_INFO = bytes.fromhex('3031300d060960864801650304020105000420')


def _der(buf, pos):
    """-> (tag, value, next position) of one DER element."""
    tag = buf[pos]
    n = buf[pos + 1]
    pos += 2
    if n & 0x80:
        k = n & 0x7f
        n = int.from_bytes(buf[pos:pos + k], 'big')
        pos += k
    return tag, buf[pos:pos + n], pos + n


def load_public_key(pem):
    """PEM 'PUBLIC KEY' (SubjectPublicKeyInfo, RSA) -> (n, e)."""
    text = pem.decode('ascii') if isinstance(pem, bytes) else pem
    body = ''.join(l for l in text.splitlines() if l and not l.startswith('-----'))
    der = base64.b64decode(body)
    _t, spki, _ = _der(der, 0)                  # SEQUENCE
    _t, _alg, p = _der(spki, 0)                 # AlgorithmIdentifier
    _t, bits, _ = _der(spki, p)                 # BIT STRING
    _t, rsa, _ = _der(bits[1:], 0)              # RSAPublicKey SEQUENCE (skip the unused-bits byte)
    _t, n, p = _der(rsa, 0)
    _t, e, _ = _der(rsa, p)
    return int.from_bytes(n, 'big'), int.from_bytes(e, 'big')


def key_id(pem):
    n, e = load_public_key(pem)
    return hashlib.sha256(('%x:%x' % (n, e)).encode()).hexdigest()[:16]


def _check(text, sig, pem):
    if not isinstance(sig, str) or not sig:
        return False, 'not signed'
    try:
        n, e = load_public_key(pem)
        s = int.from_bytes(base64.b64decode(sig), 'big')
    except (ValueError, IndexError, TypeError):
        return False, 'unreadable key or signature'
    k = (n.bit_length() + 7) // 8
    if s >= n:
        return False, 'bad signature'
    em = pow(s, e, n).to_bytes(k, 'big')
    digest = hashlib.sha256(text.encode('ascii')).digest()
    want = b'\x00\x01' + b'\xff' * (k - 3 - len(_SHA256_INFO) - 32) + b'\x00' + _SHA256_INFO + digest
    import hmac
    return (True, 'signed by %s' % key_id(pem)) if hmac.compare_digest(em, want) else (False, 'bad signature')


DELTA_PREFIX = 'ai-pylon-delta:v1:'
KEY_PREFIX = 'ai-pylon-key:v1:'


def key_fingerprint(pem):
    """SHA-256 over the RSA public numbers - what a key-rotation vouch signs."""
    n, e = load_public_key(pem)
    return hashlib.sha256(('%x:%x' % (n, e)).encode()).hexdigest()


def signing_key(meta, pinned):
    """The key a release meta may be signed with, starting from the PINNED one (APPFORGE_MULTIUSER_NEXT2 #11): the
    meta's key_chain [{pem, vouch}] is followed while each next key is vouched for by the current one (an RSA
    signature over 'ai-pylon-key:v1:<its fingerprint>'); the first link that does not verify ends the walk.
    -> (pem, how many rotations were followed)."""
    cur, hops = pinned, 0
    chain = (meta or {}).get('key_chain')
    if not isinstance(chain, list):
        return cur, 0
    for link in chain[:16]:
        if not isinstance(link, dict) or not isinstance(link.get('pem'), str):
            break
        try:
            if key_fingerprint(link['pem']) == key_fingerprint(cur):
                continue                         # the pinned key itself (a chain that starts before it)
            ok, _ = _check(KEY_PREFIX + key_fingerprint(link['pem']), link.get('vouch'), cur)
        except (ValueError, IndexError, TypeError):
            break
        if not ok:
            break
        cur, hops = link['pem'].encode('ascii'), hops + 1
    return cur, hops


def _with_chain(fn, meta, pem):
    ok, why = fn(meta, pem)
    if ok or not isinstance((meta or {}).get('key_chain'), list):
        return ok, why
    key, hops = signing_key(meta, pem)
    if not hops:
        return ok, why
    ok2, why2 = fn(meta, key)
    return (ok2, why2 + ' (rotated %d time(s), vouched from the pinned key)' % hops) if ok2 else (ok, why)


def verify_delta(meta, pem):
    """-> (ok, why) for the DELTA a release meta names (APPFORGE_MULTIUSER_NEXT #33): its signature covers
    'ai-pylon-delta:v1:<from>:<to>:<delta sha256>'. A rotated signing key is accepted through key_chain (#11)."""
    return _with_chain(_verify_delta, meta, pem)


def verify(meta, pem):
    """-> (ok, why) for a release meta {archive_sha256, signature (base64)}, signed with the pinned key or with a key
    the pinned one vouched for (key_chain, APPFORGE_MULTIUSER_NEXT2 #11)."""
    return _with_chain(_verify, meta, pem)


def _verify_delta(meta, pem):
    """The delta signature with exactly ``pem``."""
    d = (meta or {}).get('delta') if isinstance((meta or {}).get('delta'), dict) else None
    to = (meta or {}).get('archive_sha256')
    if not d or not isinstance(to, str) or not isinstance(d.get('from'), str) or not isinstance(d.get('sha256'), str):
        return False, 'no delta'
    return _check('%s%s:%s:%s' % (DELTA_PREFIX, d['from'], to, d['sha256']), d.get('signature'), pem)


def _verify(meta, pem):
    """-> (ok, why) for a release meta {archive_sha256, signature (base64)}."""
    sha = (meta or {}).get('archive_sha256')
    sig = (meta or {}).get('signature')
    if not isinstance(sha, str) or len(sha) != 64:
        return False, 'no archive_sha256'
    if not isinstance(sig, str) or not sig:
        return False, 'the release is not signed'
    try:
        n, e = load_public_key(pem)
        s = int.from_bytes(base64.b64decode(sig), 'big')
    except (ValueError, IndexError, TypeError):
        return False, 'unreadable key or signature'
    k = (n.bit_length() + 7) // 8
    if s >= n:
        return False, 'bad signature'
    em = pow(s, e, n).to_bytes(k, 'big')
    digest = hashlib.sha256((PREFIX + sha).encode('ascii')).digest()
    want = b'\x00\x01' + b'\xff' * (k - 3 - len(_SHA256_INFO) - 32) + b'\x00' + _SHA256_INFO + digest
    import hmac
    return (True, 'signed by %s' % key_id(pem)) if hmac.compare_digest(em, want) else (False, 'bad signature')


def pinned_key(home):
    """The public key of the release installed in ``home`` (None before the first signed release)."""
    p = Path(home) / 'pylon-client' / 'daemons' / KEY_FILE
    try:
        return p.read_bytes()
    except OSError:
        return None


if __name__ == '__main__':
    # release_verify.py <meta.json> <key.pem> [--delta]
    meta = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
    ok, why = (verify_delta if '--delta' in sys.argv[3:] else verify)(meta, Path(sys.argv[2]).read_bytes())
    print(why)
    sys.exit(0 if ok else 1)
