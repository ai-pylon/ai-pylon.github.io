import { state } from './state.js';
import { _setDownloadUrl, el, status } from "./helpers.js";
import { configureToolbar } from "./clipboard.js";
import { updateDetails } from "./details.js";
import { updateStatusBar } from "./navigation.js";

// --- Download the converted document as a ZIP (HTML + extracted images) ---
  // Takes the rendered document HTML, pulls inline data-URI images out into
  // separate files, rewrites the HTML to reference them, and bundles everything
  // into a store-only (uncompressed) ZIP built in-browser (no external lib).
  // Store-only ZIP codec: delegates to the shared window.ZipUtil (one canonical
  // copy vendored from appforge shared/web). Inline fallbacks remain below so the
  // viewer still works if ZipUtil failed to load.
  function _crc32(bytes) {
    if (typeof ZipUtil !== 'undefined' && ZipUtil.crc32) return ZipUtil.crc32(bytes);
    var c, t = _crc32.t;
    if (!t) { t = _crc32.t = []; for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ t[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  // Parse a ZIP into { name: Uint8Array }. Handles STORED (method 0) entries
  // directly (our bundles are store-only) and DEFLATE (method 8) via the browser
  // DecompressionStream when present (so externally-made zips still open). Reads
  // the central directory for robust name/size/method/offset.
  async function _unzip(bytes) {
    if (typeof ZipUtil !== 'undefined' && ZipUtil.unzip) return ZipUtil.unzip(bytes);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find End Of Central Directory (0x06054b50), scanning from the tail.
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
      // Local header: compute the data start (name+extra lengths live there too).
      var lhNameLen = dv.getUint16(lhOffset + 26, true);
      var lhExtraLen = dv.getUint16(lhOffset + 28, true);
      var dataStart = lhOffset + 30 + lhNameLen + lhExtraLen;
      var comp = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        out[name] = comp.slice();
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        var ds = new DecompressionStream('deflate-raw');
        var buf = await new Response(new Blob([comp]).stream().pipeThrough(ds)).arrayBuffer();
        out[name] = new Uint8Array(buf);
      } else {
        out[name] = comp.slice();  // unknown method — keep raw (best-effort)
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }
  // Display a converted-bundle's document.html directly in the viewer (no
  // re-conversion). Rewrites in-bundle image refs (images/..) to data URIs from
  // the bundle so pictures show, renders into the shadow surface, and records
  // _previewHtml so Export ZIP / find / pager keep working.
  function _displayBundleHtml(zipName, html, token, entries) {
    var mimeFor = function (ext) {
      ext = (ext || '').toLowerCase();
      return ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
        : ext === 'gif' ? 'image/gif' : 'image/' + (ext || 'png');
    };
    var holder = document.createElement('div');
    holder.innerHTML = html;
    if (entries) {
      holder.querySelectorAll('img[src]').forEach(function (img) {
        var src = img.getAttribute('src') || '';
        if (/^(data:|https?:|\/)/i.test(src)) return;
        var key = src.replace(/^\.?\//, '');
        var bytes = entries[key] || entries['images/' + key.split('/').pop()];
        if (!bytes) return;
        var ext = (key.split('.').pop() || 'png');
        var b64 = '';
        for (var i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        img.setAttribute('src', 'data:' + mimeFor(ext) + ';base64,' + btoa(b64));
      });
    }
    var cleanHtml = holder.innerHTML;
    state._previewHtml = cleanHtml;
    state.source = zipName; state.lastOpenedFile = null;
    var _fn = el('filename'); if (_fn) _fn.textContent = zipName;
    var _vf = el('view-format'); if (_vf) _vf.value = 'html';
    // Render the converted HTML directly into #output inside a shadow root (for
    // style isolation) WITHOUT the streaming slide-visibility machinery (which
    // hides pages it doesn't recognise). A single visible container shows the
    // whole converted document — simple + reliable for a pre-converted bundle.
    try {
      var out = el('output');
      out.replaceChildren();
      out.hidden = false;
      var surface = document.createElement('div');
      surface.id = 'doc-surface'; surface.className = 'doc-surface';
      var sr = surface.attachShadow({ mode: 'open' });
      state.docShadow = sr; state.docFrame = surface;
      var hostStyle = document.createElement('style');
      hostStyle.textContent = ':host{display:block;background:#fff;padding:8px}';
      sr.appendChild(hostStyle);
      var page = document.createElement('div');
      page.innerHTML = cleanHtml;
      sr.appendChild(page);
      out.appendChild(surface);
      // Un-hide the viewer chrome (hidden until the first document opens).
      var vs = out.closest('.viewer-state') || document.querySelector('.viewer-state');
      if (vs) { vs.hidden = false; vs.setAttribute('aria-hidden', 'false'); }
    } catch (e) {
      // Last-resort: plain innerHTML (no shadow isolation) so content still shows.
      el('output').innerHTML = cleanHtml; el('output').hidden = false;
    }
    status('Opened converted bundle ' + zipName + ' (no re-conversion)');
    try {
      var pageCountB = (state.docShadow ? state.docShadow.querySelectorAll('.page,[data-page]').length : 0) || null;
      updateDetails(pageCountB, 'html');
    } catch (e) { /* best-effort */ }
    try { updateStatusBar(); } catch (e) { /* best-effort */ }
  }
  // Display a bundle whose primary artifact is NOT html (the chosen converted
  // format: md/md-marp/txt/pdf/pptx/png/…). Renders by type into #output; falls
  // back to the bundled HTML preview when a format can't render inline; always
  // offers the primary artifact as a download. No re-conversion.
  function _displayBundleArtifact(zipName, fmt, primaryName, primaryBytes, htmlBytes, token, entries) {
    var ext = (primaryName.split('.').pop() || '').toLowerCase();
    var out = el('output');
    out.replaceChildren(); out.hidden = false;
    state.source = zipName; state.lastOpenedFile = null;
    var _fn = el('filename'); if (_fn) _fn.textContent = zipName;
    var _vf = el('view-format'); if (_vf) { try { _vf.value = (fmt && fmt.indexOf('md') === 0) ? 'md' : fmt; } catch (e) { } }
    // A download link for the real artifact (always available).
    var mime = ext === 'pdf' ? 'application/pdf'
      : ext === 'png' ? 'image/png' : ext === 'svg' ? 'image/svg+xml'
      : ext === 'md' ? 'text/markdown' : ext === 'txt' ? 'text/plain'
      : ext === 'pptx' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      : ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/octet-stream';
    var blobUrl = URL.createObjectURL(new Blob([primaryBytes], { type: mime }));
    _setDownloadUrl(blobUrl);
    var dl = el('download');
    if (dl) { dl.href = blobUrl; dl.download = (zipName.replace(/\.zip$/i, '') + '.' + ext); state.downloadReady = true; }
    var rendered = false;
    try {
      if (ext === 'md' || ext === 'txt' || /^md/.test(fmt || '')) {
        var pre = document.createElement('pre');
        pre.textContent = new TextDecoder().decode(primaryBytes);
        out.replaceChildren(pre); rendered = true;
        try { configureToolbar(ext === 'txt' ? 'txt' : 'md'); } catch (e) { }
      } else if (ext === 'png' || ext === 'svg' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif') {
        var img = document.createElement('img');
        img.src = blobUrl; img.alt = zipName; img.style.maxWidth = '100%';
        out.replaceChildren(img); rendered = true;
      } else if (ext === 'pdf') {
        var emb = document.createElement('embed');
        emb.src = blobUrl; emb.type = 'application/pdf';
        emb.style.width = '100%'; emb.style.height = '80vh';
        out.replaceChildren(emb); rendered = true;
      }
    } catch (e) { rendered = false; }
    if (!rendered) {
      // Can't render this format inline (e.g. pptx/docx) → show the HTML preview
      // if the bundle carries one, else a clear download prompt.
      if (htmlBytes) {
        _displayBundleHtml(zipName, new TextDecoder().decode(htmlBytes), token, entries);
        status('Opened converted bundle ' + zipName + ' — ' + (fmt || ext).toUpperCase()
               + ' (showing HTML preview; download the ' + ext + ' from the toolbar)');
        return;
      }
      var box = document.createElement('div');
      box.style.cssText = 'padding:24px;font-family:sans-serif';
      var a = document.createElement('a');
      a.href = blobUrl; a.download = (zipName.replace(/\.zip$/i, '') + '.' + ext);
      a.textContent = 'Download ' + zipName.replace(/\.zip$/i, '') + '.' + ext;
      box.appendChild(document.createTextNode('Converted ' + (fmt || ext).toUpperCase()
        + ' artifact (not previewable inline). '));
      box.appendChild(a);
      out.replaceChildren(box);
    }
    var vs = out.closest('.viewer-state') || document.querySelector('.viewer-state');
    if (vs) { vs.hidden = false; vs.setAttribute('aria-hidden', 'false'); }
    status('Opened converted bundle ' + zipName + ' · ' + (fmt || ext).toUpperCase() + ' (no re-conversion)');
    try { updateDetails(null, (fmt || ext)); } catch (e) { /* best-effort */ }
    try { updateStatusBar(); } catch (e) { /* best-effort */ }
  }
export { _crc32, _unzip, _displayBundleHtml, _displayBundleArtifact };

