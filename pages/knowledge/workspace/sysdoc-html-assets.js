/* Buffered document asset resolution and sanitization. Load before sysdoc-html.js. */
window.SysdocDocumentAssets = (() => {
  function create({assetBase, _dedup}) {
assetBase = (assetBase || '').replace(/\/$/, '') + '/';
var _abs = function (u) {
  if (!u) return u;
  if (/^(https?:|data:|blob:|\/\/)/i.test(u)) return u;   // already absolute/data
  // Stateless lazy preview-image URLs are served by THIS app and must resolve
  // against the PAGE url, not the artifact assetBase — leave them as-is (they're
  // relative to the app base on both local + AppForge):
  //   v1/ws/asset?src=…&page=n       — PDF per-page render
  //   v1/ws/asset-zip?src=…&entry=…  — office (pptx/docx) sibling image
  if (/(^|\/)v1\/ws\/asset(-zip)?(\/|\?)/.test(u)) return u;
  return assetBase + u.replace(/^\.?\//, '');
};
// DPR-aware preview: append the device pixel ratio to the PDF per-page asset
// URL so a standard screen renders smaller (faster + lighter) while retina gets
// full fidelity. Clamp+quantize to match the server's cache-key band [1.0,2.0]
// in 0.5 steps. Only the PDF per-page endpoint (v1/ws/asset?...&page=) takes
// scale; the office asset-zip path does not.
var _withDpr = function (u) {
  if (!u || u.indexOf('v1/ws/asset?') < 0 || u.indexOf('page=') < 0) return u;
  if (/[?&]scale=/.test(u)) return u;   // already has one
  var dpr = (window.devicePixelRatio || 1);
  dpr = Math.max(1.0, Math.min(2.0, Math.round(dpr * 2) / 2));
  return u + '&scale=' + dpr;
};
  var sanitize = function (el) {
    el.querySelectorAll('script').forEach(function (s) { s.remove(); });
    el.querySelectorAll('*').forEach(function (n) {
      [].slice.call(n.attributes || []).forEach(function (a) {
        if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
      });
    });
    // Resolve DEDUP placeholders. The converter stores a repeated image ONCE in
    // the `window.__sysdocDedup` map (extracted into `_dedup` above) and emits
    // FOUR placeholder variants (NOT just <img src>): the resolver script would
    // fill each on load, but we strip scripts, so we do it here on every mounted
    // page clone. Previously ONLY `img[data-sysdoc-dedup-src]` was handled, so a
    // deck whose background/logo rides on an SVG <image href>/<image xlink:href>
    // or a CSS-`style` url() stayed BLANK even when the map was present.
    //   data-sysdoc-dedup-src        -> src="<data-uri>"   (<img>/<source>)
    //   data-sysdoc-dedup-href       -> href="<data-uri>"  (SVG <image>, <use>)
    //   data-sysdoc-dedup-xlink-href -> xlink:href="…"     (SVG <image>)
    //   data-sysdoc-dedup-style      -> style="… data:sysdoc-dedup;<id> …"
    //                                   (one+ tokens expanded inline)
    var _dedupResolved = [];   // elements we set a data: src/href on → decode-kick
    el.querySelectorAll('[data-sysdoc-dedup-src]').forEach(function (im) {
      var k = im.getAttribute('data-sysdoc-dedup-src');
      if (k && _dedup[k]) { im.setAttribute('src', _dedup[k]); _dedupResolved.push(im); }
      im.removeAttribute('data-sysdoc-dedup-src');
    });
    el.querySelectorAll('[data-sysdoc-dedup-href]').forEach(function (im) {
      var k = im.getAttribute('data-sysdoc-dedup-href');
      if (k && _dedup[k]) { im.setAttribute('href', _dedup[k]); _dedupResolved.push(im); }
      im.removeAttribute('data-sysdoc-dedup-href');
    });
    el.querySelectorAll('[data-sysdoc-dedup-xlink-href]').forEach(function (im) {
      var k = im.getAttribute('data-sysdoc-dedup-xlink-href');
      if (k && _dedup[k]) {
        try { im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', _dedup[k]); } catch (e) {}
        im.setAttribute('href', _dedup[k]);   // modern SVG honors plain href too
        _dedupResolved.push(im);
      }
      im.removeAttribute('data-sysdoc-dedup-xlink-href');
    });
    el.querySelectorAll('[data-sysdoc-dedup-style]').forEach(function (n) {
      var raw = n.getAttribute('data-sysdoc-dedup-style') || '';
      var resolved = raw.replace(/data:sysdoc-dedup;([A-Za-z0-9_]+)/g, function (whole, id) {
        return _dedup[id] || whole;
      });
      n.setAttribute('style', resolved);
      n.removeAttribute('data-sysdoc-dedup-style');
    });
    // Rewrite RELATIVE asset refs to the artifact base so images load. (A
    // resolved dedup `src`/`href` is a data: URI → `_abs` leaves it untouched.)
    el.querySelectorAll('img, source').forEach(function (im) {
      if (im.getAttribute('src')) im.setAttribute('src', _withDpr(_abs(im.getAttribute('src'))));
      if (im.getAttribute('srcset')) im.setAttribute('srcset', _abs(im.getAttribute('srcset')));
    });
    el.querySelectorAll('image').forEach(function (im) {
      var h = im.getAttribute('href') || im.getAttribute('xlink:href');
      if (h) { im.setAttribute('href', _abs(h)); try { im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', _abs(h)); } catch (e) {} }
    });
    // Inline style url(...) refs (background images etc.).
    el.querySelectorAll('[style*="url("]').forEach(function (n) {
      n.setAttribute('style', (n.getAttribute('style') || '').replace(/url\((['"]?)([^'")]+)\1\)/g, function (_m, q, u) { return 'url(' + q + _abs(u) + q + ')'; }));
    });
    // Force the dedup-resolved data: images EAGER + kick decode() so they paint
    // immediately. Their src/href is set HERE (in the clone, before _mountPage's
    // decode loop), and a large inline JPEG/PNG (e.g. the 2933x1650 gradient
    // background) otherwise defers decode inside the transform-scaled scroller →
    // a black slide (same root cause documented in _mountPage). Belt-and-braces
    // with the _mountPage pass, which only catches <img src^=data:>.
    _dedupResolved.forEach(function (im) {
      try {
        if (im.tagName && im.tagName.toLowerCase() === 'img') {
          im.setAttribute('loading', 'eager');
          im.setAttribute('decoding', 'async');
          if (typeof im.decode === 'function') { im.decode().catch(function () {}); }
        }
      } catch (e) { /* best-effort */ }
    });
    if (el.getAttribute && el.getAttribute('src')) el.setAttribute('src', _abs(el.getAttribute('src')));
    return el;
  };
    return {sanitize, resolveUrl: _abs, withDpr: _withDpr};
  }
  return {create};
})();
