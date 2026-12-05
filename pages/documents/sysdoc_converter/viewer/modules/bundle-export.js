import { state } from './state.js';
import { _crc32 } from "./bundle-read.js";
import { _refreshFiles } from "./files.js";
import { docRoot } from "./document-safety.js";
import { el, notify, status } from "./helpers.js";
import { fleetBase } from "./fleet.js";

function _zip(files) {
    if (typeof ZipUtil !== 'undefined' && ZipUtil.zip) return ZipUtil.zip(files);
    // files: [{name, bytes(Uint8Array)}] → Uint8Array of a store-only zip.
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    function u16(n) { return [n & 255, (n >>> 8) & 255]; }
    function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
    files.forEach(function (f) {
      var nameB = enc.encode(f.name), data = f.bytes, crc = _crc32(data);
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
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0)));
    var all = chunks.concat(cd, [end]);
    var total = all.reduce(function (s, a) { return s + a.length; }, 0);
    var out = new Uint8Array(total), p = 0;
    all.forEach(function (a) { out.set(a, p); p += a.length; });
    return out;
  }
  function _dataUriToBytes(uri) {
    if (typeof ZipUtil !== 'undefined' && ZipUtil.dataUriToBytes) return ZipUtil.dataUriToBytes(uri);
    var m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri);
    if (!m) return null;
    var isB64 = !!m[2], data = m[3], ext = (m[1].split('/')[1] || 'bin').replace(/[^\w]/g, '') || 'bin';
    var bytes;
    if (isB64) { var bin = atob(data); bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else { bytes = new TextEncoder().encode(decodeURIComponent(data)); }
    return { bytes: bytes, ext: ext === 'svg+xml' ? 'svg' : ext };
  }
  // Build the converted-document bundle (metadata.json + the chosen-format
  // artifact + an HTML preview + images/) as { bytes, name, count } or null.
  // Captures the ACTUAL converted format the user selected (pdf/pptx/md/md-marp/
  // png/txt), not just the HTML preview — so a saved <original>.zip round-trips
  // as that format on reopen. Async because binary artifacts (pdf/pptx/png) are
  // fetched from the converter on demand. Shared by exportZip + saveBundleToStorage.
  async function _buildBundle() {
    var enc = new TextEncoder();
    // The HTML preview (always available once something rendered) — serialised
    // with inlined images, both as a viewable fallback and as the primary
    // artifact for the html View.
    var html = state._previewHtml || '';
    var root = docRoot();
    if (!html && root) html = root.innerHTML;
    if (!html) { var o = el('output'); html = o ? o.innerHTML : ''; }
    var lc = state.lastConverted;
    if (!html && !(lc && (lc.text != null || lc.url))) {
      status('Nothing to export — render a document first.'); return null;
    }
    var files = [], images = [];
    if (html) {
      var holder = document.createElement('div'); holder.innerHTML = html;
      var seen = {}, n = 0;
      holder.querySelectorAll('img[src^="data:"]').forEach(function (img) {
        var uri = img.getAttribute('src');
        var conv = _dataUriToBytes(uri);
        if (!conv) return;
        if (!seen[uri]) { n++; var fname = 'images/img-' + n + '.' + conv.ext; seen[uri] = fname; files.push({ name: fname, bytes: conv.bytes }); images.push(fname); }
        img.setAttribute('src', seen[uri]);
      });
      var fullHtml = '<!doctype html>\n<meta charset="utf-8">\n' + holder.innerHTML;
      files.push({ name: 'document.html', bytes: enc.encode(fullHtml) });
    }
    // Primary artifact in the chosen format (when it isn't html, which the
    // document.html above already covers).
    var converted = [];
    var fmt = lc && lc.format ? lc.format : 'html';
    var ext = lc && lc.ext ? lc.ext : 'html';
    if (lc && fmt !== 'html' && ext !== 'html') {
      var primaryName = 'document.' + ext;
      var bytes = null;
      if (lc.text != null) {
        bytes = enc.encode(lc.text);
      } else if (lc.url) {
        try {
          var resp = await fetch(lc.url);
          if (resp.ok) bytes = new Uint8Array(await resp.arrayBuffer());
        } catch (e) { /* fall back to html-only below */ }
      }
      if (bytes) { files.push({ name: primaryName, bytes: bytes }); converted.push(primaryName); }
    }
    // Record the viewable html as a converted artifact too (primary for html View).
    if (files.some(function (f) { return f.name === 'document.html'; })) converted.push('document.html');
    if (!converted.length) { status('Nothing to export — render a document first.'); return null; }
    var orig0 = (el('filename').textContent || 'document').trim() || 'document';
    var meta = {
      kind: 'sysdoc.viewer.bundle', version: 2,
      original: orig0.replace(/\.zip$/i, ''),
      format: fmt,                 // the chosen converted format (html|md|pdf|pptx|png|…)
      converted: converted,        // [primary artifact, … , document.html fallback]
      images: images,
      converted_at: new Date().toISOString()
    };
    files.unshift({ name: 'metadata.json', bytes: enc.encode(JSON.stringify(meta, null, 2)) });
    var name = /\.zip$/i.test(orig0) ? orig0 : orig0 + '.zip';
    return { bytes: _zip(files), name: name, count: files.length };
  }

  async function exportZip() {
    var b;
    try { b = await _buildBundle(); } catch (e) { status('ZIP export failed: ' + (e && e.message || e)); return; }
    if (!b) return;
    var blob = new Blob([b.bytes], { type: 'application/zip' });
    AppUICore.downloadBlob(blob, b.name, { revokeDelay: 2000 });
    notify('Exported ' + b.name + ' (' + b.count + ' file' + (b.count === 1 ? '' : 's') + ')', 'success');
  }

  // Save the converted bundle (metadata.json + document.html + images/) to the
  // account's file-storage as <original>.zip. Reloading that stored .zip later
  // shows the CONVERTED artifact directly (open() detects the bundle) — no
  // re-conversion. Round-trips with openStorageFile → open() → _displayBundleHtml.
  async function saveBundleToStorage() {
    var b;
    try { b = await _buildBundle(); } catch (e) { status('Bundle build failed: ' + (e && e.message || e)); return; }
    if (!b) return;
    var fb = fleetBase('file-storage');
    if (!fb) { status('file storage unavailable (fleet-only).'); return; }
    status('Saving ' + b.name + ' to file storage…');
    fetch(fb + '/v1/files?name=' + encodeURIComponent(b.name), {
      method: 'POST', headers: { 'X-User': state.currentUser, 'Content-Type': 'application/zip' },
      body: new Blob([b.bytes], { type: 'application/zip' })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok && (res.j.id || res.j.name)) {
          notify('Saved converted bundle: ' + (res.j.name || b.name), 'success');
          state.storageOrigin = { user: state.currentUser, name: res.j.name || b.name, download_url: res.j.download_url || ('/v1/files/' + res.j.id) };
          _refreshFiles();
        } else {
          notify('Save to file storage failed (' + (res.j.error || '') + ')', 'error');
        }
      })
      .catch(function () { status('file storage unreachable (is file-storage deployed?).'); });
  }
export { exportZip, saveBundleToStorage };

