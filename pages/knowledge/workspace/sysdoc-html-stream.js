/* Incremental document renderer. Load after sysdoc-html.js. */
(function (global) {
  'use strict';
  var layout = global.renderSysdocHtml._layout;
  var _fitDocumentPage = layout.fit;
  var _scopeDocumentCss = layout.scopeCss;
// STREAMING variant: mount pages ONE AT A TIME as they arrive over the SSE
// preview stream, instead of buffering the whole deck and rendering once. The
// buffered path (showDocHtml at `done`) was adopted earlier to stop the deck
// BLINKING — the old code re-rendered the GROWING page set on every page event
// (full teardown+rebuild each time). This appender fixes that root cause the
// right way: it builds the host + a scoped <style> for the <head> CSS ONCE, then
// each addPage() APPENDS one fitted page shell WITHOUT touching the pages already
// mounted — so pages appear progressively AND nothing blinks.
//
// The per-page frames from the stream are already self-contained (the server
// resolves the __sysdocDedup map + rewrites per-page image refs to
// content-addressed asset URLs before splitting), so this does only light
// sanitization (strip <script>/on* ) + fit-to-width (reusing the same
// paneW/naturalWidth scale as the whole-doc renderer).
//
// Usage:
//   var s = renderSysdocHtmlStream(pv, headCss, totalPages);
//   s.addPage(htmlOfOnePage);   // call per `page` SSE event
//   s.done();                   // call on `done`
// Returns { addPage, done, host }. Falls back gracefully: on any error the
// caller can still use the buffered renderSysdocHtml.
function renderSysdocHtmlStream(pv, headCss, totalPages) {
  pv.innerHTML = '';
  var host = document.createElement('div');
  host.className = 'fs-doc';
  // Scope the <head> CSS to .fs-doc (same contract as the whole-doc renderer)
  // via a detached stylesheet parse, so document-global rules can't leak out.
  function _scopeCss(cssText) {
    return _scopeDocumentCss(cssText, { selector: '.fs-doc', omitDarkMedia: true });
  }
  var styleEl = document.createElement('style');
  try { styleEl.textContent = _scopeCss(headCss || ''); } catch (e) { styleEl.textContent = ''; }
  host.appendChild(styleEl);
  // Same background override as the whole-doc renderer (transparent host; pages
  // keep their own bg; default white only when a page declares none).
  var ov = document.createElement('style');
  ov.textContent =
    '.fs-doc, .fs-doc > .fs-doc-body { background: transparent !important; }' +
    '.fs-doc .page:not([style*="background"]), ' +
    '.fs-doc .docx-page-frame, .fs-doc .pdf-page-frame { background: #fff; }' +
    '.fs-doc .page { position: relative !important; }';
  host.appendChild(ov);
  var wrap = document.createElement('div');
  wrap.className = 'fs-doc-body';
  host.appendChild(wrap);
  pv.appendChild(host);
  try { pv.style.scrollbarGutter = 'stable'; if (!pv.style.overflowY) pv.style.overflowY = 'scroll'; } catch (e) {}

  var _mounted = [];   // {ph, content} for re-fit on resize — MOUNTED pages only
  var _shells = [];    // ALL shells {ph, html, mounted} in document order
  var _io = null;      // IntersectionObserver lazy-mounting shells near view
  var _EAGER_STREAM = 3;   // eager-mount the first screenful; lazy-mount the rest
  var _perH = 0;       // learned per-page fitted height (first page) for estimates
  var _spacer = null;  // reserves remaining height so the scrollbar is stable
  // Does the stream's <head> CSS define the slide box `.page{width:…}`? pptx
  // slides are sized by that doc-level rule; the STREAM often omits it (empty
  // head), leaving `.page` with only absolutely-positioned children → it
  // collapses to the pane width with the WRONG aspect/layout. When absent we
  // derive each page's box from its children's extent and PIN it explicitly so
  // the slide lays out at its true size, then fit-to-width scales it correctly.
  var _headHasPageBox = /\.page[^{]*\{[^}]*\bwidth\b/i.test(String(headCss || ''));

  function _paneW() { return Math.max(1, (pv.clientWidth || 800) - 4); }
  // Derive + PIN a dimensionless .page's box from the max extent of its
  // absolutely-positioned children, snapped to the converter's standard slide
  // box (16:9 1280×720 / 4:3 960×720 / 1024×768 / 1920×1080) when close. Only
  // runs when the head lacks a `.page{width}` rule and the element itself has no
  // explicit width. Idempotent (sets data-boxed).
  function _applyDeclaredBox(c) {
    if (_headHasPageBox) return;
    if (!c || c.getAttribute && c.getAttribute('data-boxed')) return;
    var st = (c.getAttribute && c.getAttribute('style')) || '';
    if (/\bwidth\s*:/i.test(st)) { if (c.setAttribute) c.setAttribute('data-boxed', '1'); return; }
    var maxR = 0, maxB = 0;
    try {
      c.querySelectorAll('[style*="left"],[style*="top"]').forEach(function (el) {
        var s = el.getAttribute('style') || '';
        var L = /(?:^|;)\s*left\s*:\s*([\d.]+)px/.exec(s);
        var T = /(?:^|;)\s*top\s*:\s*([\d.]+)px/.exec(s);
        var W = /(?:^|;)\s*width\s*:\s*([\d.]+)px/.exec(s);
        var H = /(?:^|;)\s*height\s*:\s*([\d.]+)px/.exec(s);
        var r = (L ? parseFloat(L[1]) : 0) + (W ? parseFloat(W[1]) : 0);
        var b = (T ? parseFloat(T[1]) : 0) + (H ? parseFloat(H[1]) : 0);
        if (r > maxR) maxR = r; if (b > maxB) maxB = b;
      });
    } catch (e) {}
    if (maxR <= 1 || maxB <= 1) return;
    var box = null, std = [[1280, 720], [960, 720], [1024, 768], [1920, 1080]];
    for (var i = 0; i < std.length; i++) {
      var sw = std[i][0], sh = std[i][1];
      if (maxR <= sw * 1.02 && maxR >= sw * 0.86 && maxB <= sh * 1.04 && maxB >= sh * 0.78) { box = std[i]; break; }
    }
    var bw = box ? box[0] : Math.ceil(maxR), bh = box ? box[1] : Math.ceil(maxB);
    c.style.position = 'relative';
    c.style.width = bw + 'px';
    c.style.height = bh + 'px';
    if (c.setAttribute) c.setAttribute('data-boxed', '1');
  }
  function _fitOne(ph, c, paneW) {
    _fitDocumentPage(ph, c, paneW, true);
  }
  function _sanitize(el) {
    el.querySelectorAll('script').forEach(function (s) { s.remove(); });
    el.querySelectorAll('*').forEach(function (n) {
      [].slice.call(n.attributes || []).forEach(function (a) {
        if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
      });
    });
    // Per-page stream frames carry data-URI backgrounds / asset-URL images that
    // are reliable to eager-load (same black-slide avoidance as _mountPage).
    el.querySelectorAll('img').forEach(function (im) {
      var s = im.getAttribute('src') || '';
      if (/^data:/.test(s)) { im.setAttribute('loading', 'eager'); im.setAttribute('decoding', 'async'); }
      else { im.setAttribute('loading', 'lazy'); im.setAttribute('decoding', 'async'); }
    });
    return el;
  }
  function _reserve(nTotal) {
    if (!nTotal || !_perH) { if (_spacer) { _spacer.style.height = '0px'; } return; }
    // Pages already APPENDED (mounted OR placeholder) each reserve their own
    // height in the DOM; the spacer only covers pages still to ARRIVE over the
    // stream (nTotal - appended).
    var remaining = Math.max(0, nTotal - _shells.length);
    if (!_spacer) { _spacer = document.createElement('div'); _spacer.setAttribute('data-stream-spacer', '1'); wrap.appendChild(_spacer); }
    else if (_spacer.parentNode !== wrap) { wrap.appendChild(_spacer); }   // keep it last
    _spacer.style.height = (remaining * (_perH + 8)) + 'px';
  }

  // Lazily mount ONE shell's real content into its placeholder (clone-sanitize,
  // apply the slide box, fit-to-width, kick inline-image decode). Idempotent.
  // Mounting is DEFERRED from addPage to here so a long deck keeps only the
  // on-screen pages in the DOM (big DOM-node + layout win on 100+ page docs);
  // the placeholder already reserves the fitted height so nothing jumps.
  function _mountShell(sh) {
    if (!sh || sh.mounted) return;
    sh.mounted = true;
    var content = sh.content;
    if (!content) { sh.ph.removeAttribute('data-placeholder'); return; }
    sh.ph.appendChild(content);
    sh.ph.removeAttribute('data-placeholder');
    _applyDeclaredBox(content);   // pin the slide box when the head lacks .page dims
    _fitOne(sh.ph, content, _paneW());
    try { global.AppUIDocumentLayout.wireCollapsibles(content); } catch (e) {}
    _mounted.push({ ph: sh.ph, content: content });
    // Kick decode on inline data images so a big slide background paints now
    // (same black-slide fix as the whole-doc renderer).
    try {
      content.querySelectorAll('img[src^="data:"]').forEach(function (im) {
        if (typeof im.decode === 'function') im.decode().then(function () { try { _fitOne(sh.ph, content, _paneW()); } catch (e) {} }).catch(function () {});
      });
    } catch (e) {}
    if (!_perH) { var h = sh.ph.offsetHeight || sh.ph.getBoundingClientRect().height || 0; if (h > 1) _perH = h; }
  }

  function _ensureIO() {
    if (_io || !('IntersectionObserver' in window)) return _io;
    try {
      // root = the #ws-prevbox scroller; a generous margin pre-mounts pages
      // just before they enter view (the whole-doc renderer uses 600px here,
      // proven to fire inside this transform-scaled container).
      _io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          var sh = en.target.__shell;
          if (sh) { _mountShell(sh); try { _io.unobserve(en.target); } catch (e) {} }
        });
      }, { root: pv, rootMargin: '800px 0px' });
    } catch (e) { _io = null; }
    return _io;
  }

  // Estimate a not-yet-mounted shell's fitted height so the scrollbar is stable
  // before the real mount. Prefer the page's DECLARED box (via the shared
  // _declaredDims helper) run through the SAME fit scale; else reuse the
  // first-page measured height; else a 16:9-ish guess from the pane width.
  function _estimateHeight(node) {
    try {
      var paneW = _paneW();
      var dim = (window.renderSysdocHtml && renderSysdocHtml._declaredDims)
        ? renderSysdocHtml._declaredDims(node) : null;
      if (dim && dim.w > 1 && dim.h > 1) {
        return Math.round(dim.h * Math.min(4, paneW / dim.w));
      }
    } catch (e) {}
    if (_perH > 1) return _perH;
    return Math.round(_paneW() * 0.62);   // slide-ish fallback
  }

  function addPage(pageHtml) {
    if (pageHtml == null) return;
    var tmp;
    try { tmp = new DOMParser().parseFromString('<div class="__p">' + pageHtml + '</div>', 'text/html'); } catch (e) { tmp = null; }
    var wrapEl = tmp && tmp.body ? tmp.body.querySelector('.__p') : null;
    var node = wrapEl ? wrapEl.firstElementChild : null;
    // A FLOWING body (several top-level blocks - a web/wiki page) is ONE "page" of many elements: keep them all,
    // not just the first one (which showed only a page's <h1>).
    if (wrapEl && (wrapEl.childElementCount > 1 || (node && (wrapEl.textContent || '').trim() !== (node.textContent || '').trim()))) {
      node = wrapEl; node.className = 'fs-doc-flow';
    }
    if (!node) { node = document.createElement('div'); node.innerHTML = pageHtml; node = node.firstElementChild; }
    if (!node) return;
    var content = _sanitize(node);
    var idx = _shells.length;
    var ph = document.createElement('div');
    ph.className = 'fs-doc-page';
    ph.setAttribute('data-pi', String(idx));
    // Insert BEFORE the spacer so new pages stack above the reserved tail.
    if (_spacer && _spacer.parentNode === wrap) wrap.insertBefore(ph, _spacer);
    else wrap.appendChild(ph);
    var sh = { ph: ph, content: content, mounted: false };
    ph.__shell = sh;
    _shells.push(sh);
    // EAGER for the first screenful (so page 1+ paint instantly), LAZY for the
    // rest: reserve an estimated height now and mount on scroll via the IO.
    if (idx < _EAGER_STREAM || !('IntersectionObserver' in window)) {
      _mountShell(sh);
    } else {
      ph.setAttribute('data-placeholder', '1');
      ph.style.height = _estimateHeight(content) + 'px';
      var io = _ensureIO();
      if (io) { try { io.observe(ph); } catch (e) { _mountShell(sh); } }
      else _mountShell(sh);   // no IO support → mount now
    }
    _reserve(totalPages || 0);
  }

  // Mount the shell holding element id ``wantId`` (for an in-document TOC/anchor
  // link to a lazy, not-yet-mounted page), then return it. Best-effort.
  function _revealShell(wantId) {
    if (!wantId) return null;
    var sel = '#' + (window.CSS && CSS.escape ? CSS.escape(wantId) : wantId)
      + ', [name="' + String(wantId).replace(/"/g, '\\"') + '"]';
    for (var i = 0; i < _shells.length; i++) {
      var sh = _shells[i], hit = false;
      try { hit = !!(sh.content && (sh.content.querySelector(sel) || sh.content.id === wantId)); } catch (e) { hit = false; }
      if (hit) { _mountShell(sh); return sh; }
    }
    return null;
  }

  function done() {
    if (_spacer) { try { _spacer.remove(); } catch (e) {} _spacer = null; }
    var paneW = _paneW();
    _mounted.forEach(function (it) { try { _fitOne(it.ph, it.content, paneW); } catch (e) {} });
  }

  // Re-fit on WIDTH change only (same oscillation guard as the whole-doc path).
  if ('ResizeObserver' in window) {
    var _lastW = _paneW(), _roT = false;
    try {
      var _ro = new ResizeObserver(function () {
        if (_roT) return; _roT = true;
        requestAnimationFrame(function () {
          _roT = false;
          var w = _paneW();
          if (Math.abs(w - _lastW) < 2) return;
          _lastW = w;
          // Re-estimate NOT-yet-mounted placeholders at the new width (so the
          // scrollbar stays accurate) and re-fit the mounted pages.
          _shells.forEach(function (sh) {
            if (!sh.mounted && sh.content) {
              try { sh.ph.style.height = _estimateHeight(sh.content) + 'px'; } catch (e) {}
            }
          });
          _mounted.forEach(function (it) { try { _fitOne(it.ph, it.content, w); } catch (e) {} });
        });
      });
      _ro.observe(pv);
    } catch (e) {}
  }

  // Intercept IN-DOCUMENT anchor clicks (TOC/index links href="#id"): the target
  // page may be a not-yet-mounted placeholder, so mount it on demand then scroll
  // (native fragment navigation can't reach an unmounted page). Mirrors the
  // whole-doc renderer's _revealAnchor.
  try {
    host.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var id = decodeURIComponent((a.getAttribute('href') || '').replace(/^#/, ''));
      if (!id) return;
      var sh = _revealShell(id);
      if (sh) {
        ev.preventDefault();
        requestAnimationFrame(function () {
          var sel = '#' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + ', [name="' + id.replace(/"/g, '\\"') + '"]';
          var node = null;
          try { node = sh.ph.querySelector(sel); } catch (e) {}
          try { (node || sh.ph).scrollIntoView({ block: 'start' }); } catch (e) {}
        });
      }
    });
  } catch (e) { /* best-effort */ }

  return { addPage: addPage, done: done, host: host, reveal: _revealShell };
}
global.renderSysdocHtmlStream = renderSysdocHtmlStream;
})(typeof window !== 'undefined' ? window : this);
