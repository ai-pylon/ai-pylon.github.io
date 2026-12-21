/* AppUISealed - END-TO-END sealed op calls from a member's page to HIS device through a shared frontend
 * (APPFORGE_MULTIUSER_NEXT #7; the device side is daemons/pylon_e2e.py, protocol v1). The frontend routes only
 * ciphertext: it sees which device is called, never the app, op, arguments or reply.
 *
 *   ECDH P-256 (an ephemeral page key x the device key from the member home's devices[].e2e_pub)
 *   -> HKDF-SHA256 (info 'pylon-e2e-v1', no salt) -> AES-256-GCM (aad 'pylon-e2e-v1')
 *   envelope {eph, nonce, ct}; the device answers {sealed: {nonce, ct}} with the same key.
 *
 * Key pinning: the first key seen for a device is pinned in localStorage; a DIFFERENT key later is used only after
 * the person confirms ('device key changed') - a frontend that swapped the key would otherwise read everything.
 * Per-app opt-in: AppUISealed.setSealedOnly(app, true) makes AppUISealed.wants(app) true; a page that sees it calls
 * its ops through AppUISealed.call instead of the plain /v1/apps route.
 *
 * WebCrypto only (no library); needs a secure context (https or localhost).
 */
(function (root) {
  'use strict';
  var INFO = new TextEncoder().encode('pylon-e2e-v1');
  var PINS = 'pylon-e2e-pins';
  var ONLY = 'pylon-e2e-sealed-only';

  function b64(bytes) {
    var s = '';
    var a = new Uint8Array(bytes);
    for (var i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function store(key, fallback) {
    try { return JSON.parse(root.localStorage.getItem(key) || '') || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: no pin, ask again */ }
  }

  /** Pin (or check) the key of ``device``. Resolves true when it may be used; a changed key needs a confirmation. */
  function checkPin(device, pub, confirmFn) {
    var pins = store(PINS, {});
    if (!pins[device]) { pins[device] = pub; save(PINS, pins); return Promise.resolve(true); }
    if (pins[device] === pub) return Promise.resolve(true);
    var ask = confirmFn || function (msg) { return Promise.resolve(root.confirm ? root.confirm(msg) : false); };
    return Promise.resolve(ask('The end-to-end key of device ' + device + ' changed. Use the new key only if you ' +
                               're-installed or re-enrolled this device yourself.')).then(function (ok) {
      if (ok) { pins[device] = pub; save(PINS, pins); }
      return !!ok;
    });
  }

  function deriveKey(devicePub, eph) {
    var subtle = root.crypto.subtle;
    return subtle.importKey('raw', unb64(devicePub), { name: 'ECDH', namedCurve: 'P-256' }, false, []).then(function (peer) {
      return subtle.deriveBits({ name: 'ECDH', public: peer }, eph.privateKey, 256);
    }).then(function (bits) {
      return subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    }).then(function (hk) {
      return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: INFO }, hk,
                              { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }

  /** -> {envelope, key}: the sealed request for the device key ``devicePub`` (base64 uncompressed P-256 point). */
  function seal(devicePub, request) {
    var subtle = root.crypto.subtle;
    var eph, key;
    return subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']).then(function (k) {
      eph = k;
      return deriveKey(devicePub, eph);
    }).then(function (k) {
      key = k;
      return subtle.exportKey('raw', eph.publicKey);
    }).then(function (ephRaw) {
      var nonce = root.crypto.getRandomValues(new Uint8Array(12));
      var data = new TextEncoder().encode(JSON.stringify(request));
      return subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: INFO }, key, data).then(function (ct) {
        return { envelope: { eph: b64(ephRaw), nonce: b64(nonce), ct: b64(ct) }, key: key };
      });
    });
  }

  /** The device's sealed reply {nonce, ct} -> the reply object. */
  function open(sealed, key) {
    return root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.nonce), additionalData: INFO }, key,
                                      unb64(sealed.ct)).then(function (plain) {
      return JSON.parse(new TextDecoder().decode(plain));
    });
  }

  /**
   * Run app.op ON THE DEVICE, sealed end to end.
   * opts: {device: host name or endpoint id, devicePub: its e2e_pub, app, op, args, base ('' = this origin + prefix),
   *        fetch, confirm (a changed-key prompt -> Promise<bool>)}
   * -> the op's reply (as a plain call returns it), or throws.
   */
  function call(opts) {
    var f = opts.fetch || root.fetch.bind(root);
    var base = opts.base != null ? opts.base : (root.__PYLON_BASE__ || '');
    return checkPin(opts.device, opts.devicePub, opts.confirm).then(function (ok) {
      if (!ok) throw new Error('device key changed: not confirmed, nothing was sent');
      return seal(opts.devicePub, { app: opts.app, op: opts.op, args: opts.args || {} });
    }).then(function (s) {
      return f(base + '/v1/apps/providers/pylon/sealed_call', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: opts.device, envelope: s.envelope, confirm: true })
      }).then(function (r) { return r.json(); }).then(function (r) {
        if (!r || !r.sealed) throw new Error((r && (r.error || r._error)) || 'no sealed reply');
        return open(r.sealed, s.key);
      }).then(function (reply) {
        // the device answers like cap:pylon.app.call: {ok, status, reply} - hand back the op's own reply
        if (reply && reply.ok === false) throw new Error(reply.error || 'the sealed call failed');
        return reply && 'reply' in reply ? reply.reply : reply;
      });
    });
  }

  function sealedOnly() { return store(ONLY, {}); }
  function setSealedOnly(app, on) {
    var all = sealedOnly();
    if (on) all[app] = true; else delete all[app];
    save(ONLY, all);
  }
  function wants(app) { return !!sealedOnly()[app]; }

  var api = { call: call, seal: seal, open: open, checkPin: checkPin, wants: wants, setSealedOnly: setSealedOnly,
              available: function () { return !!(root.crypto && root.crypto.subtle); } };
  root.AppUISealed = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
