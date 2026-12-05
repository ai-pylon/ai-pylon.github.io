/*
 * ZipUtil — a tiny, dependency-free store-only ZIP codec for the browser.
 *
 * ONE canonical copy, shared across fleet apps (the sysdoc viewer's converted-
 * document bundles, and any future app that wants to download/open a `.zip` of
 * artifacts) so the codec isn't copy-pasted and can't drift. It builds and reads
 * STORE (uncompressed, method 0) ZIPs with no external library, and transparently
 * inflates DEFLATE (method 8) entries via the browser `DecompressionStream` when
 * present — so externally-made zips still open.
 *
 * Usage:
 *   const bytes = ZipUtil.zip([{ name: 'a.txt', bytes: u8 }, ...]);  // → Uint8Array
 *   const entries = await ZipUtil.unzip(bytes);                      // → { name: Uint8Array }
 *   const crc = ZipUtil.crc32(u8);
 *   const { bytes, ext } = ZipUtil.dataUriToBytes('data:image/png;base64,...');
 *
 * No DOM, no app state — pure data in / data out. App-specific bundle shaping
 * (what files go in, how they're displayed) stays in the app.
 */
(function (root) {
  'use strict';

  function crc32(bytes) {
    var c, t = crc32._t;
    if (!t) {
      t = crc32._t = [];
      for (var n = 0; n < 256; n++) {
        c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ t[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // Build a store-only (uncompressed) ZIP in-browser (no external lib).
  // files: [{ name, bytes(Uint8Array) }] → Uint8Array.
  function zip(files) {
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    function u16(n) { return [n & 255, (n >>> 8) & 255]; }
    function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
    files.forEach(function (f) {
      var nameB = enc.encode(f.name), data = f.bytes, crc = crc32(data);
      var local = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(nameB.length), u16(0));
      chunks.push(new Uint8Array(local), nameB, data);
      central.push({ nameB: nameB, crc: crc, size: data.length, offset: offset });
      offset += local.length + nameB.length + data.length;
    });
    var cdStart = offset, cd = [];
    central.forEach(function (c) {
      var h = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(c.crc), u32(c.size), u32(c.size), u16(c.nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset));
      cd.push(new Uint8Array(h), c.nameB);
      offset += h.length + c.nameB.length;
    });
    var cdSize = offset - cdStart;
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0),
      u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0)));
    var all = chunks.concat(cd, [end]);
    var total = all.reduce(function (s, a) { return s + a.length; }, 0);
    var out = new Uint8Array(total), p = 0;
    all.forEach(function (a) { out.set(a, p); p += a.length; });
    return out;
  }

  // Parse a ZIP into { name: Uint8Array }. STORED (method 0) entries are returned
  // directly; DEFLATE (method 8) is inflated via DecompressionStream when present.
  // Reads the central directory for robust name/size/method/offset. Throws on a
  // missing End Of Central Directory record (not a zip).
  async function unzip(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65536; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a zip (no EOCD)');
    var count = dv.getUint16(eocd + 10, true);
    var cdOffset = dv.getUint32(eocd + 16, true);
    var out = {}, p = cdOffset, dec = new TextDecoder();
    for (var e = 0; e < count; e++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;  // central dir header
      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commentLen = dv.getUint16(p + 32, true);
      var lhOffset = dv.getUint32(p + 42, true);
      var name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      var lhNameLen = dv.getUint16(lhOffset + 26, true);
      var lhExtraLen = dv.getUint16(lhOffset + 28, true);
      var dataStart = lhOffset + 30 + lhNameLen + lhExtraLen;
      var comp = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 8 && typeof DecompressionStream !== 'undefined') {
        var ds = new DecompressionStream('deflate-raw');
        var buf = await new Response(new Blob([comp]).stream().pipeThrough(ds)).arrayBuffer();
        out[name] = new Uint8Array(buf);
      } else {
        out[name] = comp.slice();  // method 0, or unknown method → keep raw
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  // Synchronous central-directory reader for STORED entries only — cannot throw
  // on our store-only bundles and needs no DecompressionStream. Returns
  // { name: Uint8Array } for method-0 entries, or null if no EOCD. A robust
  // fallback for the async `unzip` on store-only inputs.
  function unzipStored(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eo = -1;
    for (var qi = bytes.length - 22; qi >= 0; qi--) { if (dv.getUint32(qi, true) === 0x06054b50) { eo = qi; break; } }
    if (eo < 0) return null;
    var cnt = dv.getUint16(eo + 10, true), cp = dv.getUint32(eo + 16, true), dec = new TextDecoder();
    var out = {};
    for (var ei = 0; ei < cnt; ei++) {
      if (dv.getUint32(cp, true) !== 0x02014b50) break;
      var m = dv.getUint16(cp + 10, true), cs = dv.getUint32(cp + 20, true), nl = dv.getUint16(cp + 28, true),
          xl = dv.getUint16(cp + 30, true), cl = dv.getUint16(cp + 32, true), lo = dv.getUint32(cp + 42, true);
      var nm = dec.decode(bytes.subarray(cp + 46, cp + 46 + nl));
      var ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      if (m === 0) out[nm] = bytes.subarray(ds, ds + cs).slice();
      cp += 46 + nl + xl + cl;
    }
    return out;
  }

  // Decode a data: URI into { bytes(Uint8Array), ext } (ext normalised, e.g.
  // 'svg+xml' → 'svg'). Returns null for a non-data URI.
  function dataUriToBytes(uri) {
    var m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri);
    if (!m) return null;
    var isB64 = !!m[2], data = m[3];
    // Subtype (e.g. 'svg+xml' of 'image/svg+xml'); normalise 'svg+xml' → 'svg'
    // BEFORE stripping non-word chars (the '+' would otherwise be lost first).
    var sub = (m[1].split('/')[1] || 'bin').toLowerCase();
    var ext = sub === 'svg+xml' ? 'svg' : (sub.replace(/[^\w]/g, '') || 'bin');
    var bytes;
    if (isB64) {
      var bin = atob(data);
      bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(data));
    }
    return { bytes: bytes, ext: ext };
  }

  var ZipUtil = {
    crc32: crc32,
    zip: zip,
    unzip: unzip,
    unzipStored: unzipStored,
    dataUriToBytes: dataUriToBytes,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ZipUtil;
  root.ZipUtil = ZipUtil;
})(typeof window !== 'undefined' ? window : this);
