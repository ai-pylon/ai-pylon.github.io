/* Vendored from file_storage modules/sysdoc-html.js — inline (no-iframe)
 * renderer for converter HTML: resolves the __sysdocDedup image map, scopes CSS,
 * paginates + fits-to-width + lazy-mounts. Exposed as window.renderSysdocHtml for
 * the classic (non-module) remote_ws page. Keep in sync with file_storage. */
(function (global) {
  'use strict';
  // Resolve lazily: portable pages load the generated shim after renderer scripts.
  function _scopeDocumentCss(cssText, options) {
    return global.AppUIDocumentStyles.scope(cssText, options);
  }
// Shared page measurement/cache/fit; streaming preserves explicitly boxed slides.
  function _fitDocumentPage(ph, content, paneWidth, preserveDeclaredBox) {
    return global.AppUIDocumentLayout.fit(ph, content, paneWidth, preserveDeclaredBox);
  }

function renderSysdocHtml(pv, html, assetBase) { var _setStat = function (text) {
  var status = pv.querySelector("#fs-doc-status");
  if (status) status.textContent = text;
};
// Render the converter HTML INLINE (no iframe), LAZILY (on demand): the
// document is split into its page sections and each page's content is
// injected only when it scrolls into view (IntersectionObserver), so a
// large doc (50+ pages) doesn't build all its DOM up front.
// ``assetBase`` is the URL that RELATIVE asset refs (img src 't/image1.svg')
// resolve against — the job's artifacts dir — rewritten absolute so images
// load (they'd 404 against the file_storage page URL otherwise).
pv.innerHTML = '';
var host = document.createElement('div');
host.className = 'fs-doc';
try {
  var doc = new DOMParser().parseFromString(html, 'text/html');
  // Preserve the converter's exact per-page source-line map (a hidden
  // #sysdoc-src-lines data-lines element) — it lives OUTSIDE the .page elements
  // the page-extraction keeps, so copy it onto the mounted host (and expose it
  // on pv) for the editor↔slide alignment. Survives script-stripping (it's a
  // data attribute, not a script).
  try {
    var _slEl = doc.getElementById('sysdoc-src-lines');
    if (_slEl) {
      var _clone = document.createElement('div');
      _clone.id = 'sysdoc-src-lines';
      _clone.style.display = 'none';
      _clone.setAttribute('data-lines', _slEl.getAttribute('data-lines') || '');
      host.appendChild(_clone);
    }
  } catch (e) {}
  // The converter DEDUPLICATES repeated images into a JS map
  // `window.__sysdocDedup = {"d0":"data:image/...", …}` and references them
  // as `<img data-sysdoc-dedup-src="d0">` (no src) — its own script would
  // set img.src at runtime. We strip scripts (safety), so EXTRACT that map
  // first and resolve the images ourselves in sanitize().
  var _dedup = {};
  doc.querySelectorAll('script').forEach(function (s) {
    var t = s.textContent || '';
    var at = t.indexOf('__sysdocDedup');
    if (at < 0) return;
    var open = t.indexOf('{', at);
    if (open < 0) return;
    // Brace-match to the CORRECT closing brace. A non-greedy /\{[\s\S]*?\}/
    // stops at the FIRST '}', but SVG/CSS base64 data-URIs can contain '}'
    // → the JSON was truncated and JSON.parse threw, leaving those images
    // unresolved ("missing some images"). Walk braces (ignoring those
    // inside the "…" string values) to find the real end.
    var depth = 0, inStr = false, esc = false, end = -1;
    for (var i = open; i < t.length; i++) {
      var ch = t[i];
      if (inStr) {
        if (esc) { esc = false; }
        else if (ch === '\\') { esc = true; }
        else if (ch === '"') { inStr = false; }
      } else if (ch === '"') { inStr = true; }
      else if (ch === '{') { depth++; }
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end > open) {
      try { Object.assign(_dedup, JSON.parse(t.slice(open, end + 1))); } catch (e) {}
    }
  });
  doc.querySelectorAll('script').forEach(function (s) { s.remove(); });
  // Keep the document's own styling, but SCOPE it to this preview
  // container so global rules (body/*/element selectors) can't leak out and
  // clobber the file_storage page layout. External <link> stylesheets are
  // dropped (can't be scoped; the converter embeds its CSS inline anyway).
  var _scopeCss = function (cssText) {
    return _scopeDocumentCss(cssText, { selector: '.fs-doc', omitDarkMedia: true });
  };
  doc.querySelectorAll('style').forEach(function (st) {
    var scoped = document.createElement('style');
    scoped.textContent = _scopeCss(st.textContent || '');
    host.appendChild(scoped);
  });
  // Override: the document's own body/html background (e.g. a dark theme
  // #1a1a2e) was scoped onto .fs-doc and painted the whole container as a
  // "black area" behind/around the pages. Force the host + body-wrap
  // TRANSPARENT so only the page frames show their own background.
  var _ov = document.createElement('style');
  _ov.textContent =
    '.fs-doc, .fs-doc > .fs-doc-body { background: transparent !important; }' +
    // A page defaults to white ONLY when it declares no background of its own.
    // Do NOT use !important here: pptx slides carry their real background inline
    // (e.g. background:#181818) and pdf pages draw a background shape — forcing
    // #fff !important painted every first slide WHITE, hiding white-on-dark text.
    '.fs-doc .page:not([style*="background"]), ' +
    '.fs-doc .docx-page-frame, .fs-doc .pdf-page-frame { background: #fff; }' +
    // Ensure the page is the positioning context so the DocumentTitle
    // (absolute, positioned by _runDocxHeaderLayout) lands relative to the
    // page, not an outer container.
    '.fs-doc .page { position: relative !important; }';
  host.appendChild(_ov);
  var _assets = global.SysdocDocumentAssets.create({assetBase, _dedup});
  var sanitize = _assets.sanitize, _abs = _assets.resolveUrl, _withDpr = _assets.withDpr;
  // Identify page sections. Fall back to the whole body when the doc isn't
  // paginated (e.g. a flowing HTML fragment).
  var pages = [].slice.call((doc.body || doc).querySelectorAll('.page, [data-page], .docx-page-frame, .pdf-page-frame, section'));
  // De-nest: keep only top-level page nodes (not sections inside a page).
  pages = pages.filter(function (p) { return !pages.some(function (q) { return q !== p && q.contains(p); }); });
  var wrap = document.createElement('div');
  wrap.className = 'fs-doc-body';
  if (!pages.length) {
    wrap.appendChild(sanitize(doc.body ? doc.body.cloneNode(true) : document.createElement('div')));
    host.appendChild(wrap);
    pv.appendChild(host);
    try { global.AppUIDocumentLayout.wireCollapsibles(wrap); } catch (e) {}
    return;
  }
  // The pane's available content width (fit-to-width basis).
  var paneW = Math.max(1, (pv.clientWidth || 800) - 4);
  var _toScale = [];   // {ph, content} mounted pages to re-fit on resize
  // Read a source page's DECLARED pixel box WITHOUT mounting it, so we can
  // reserve an accurate placeholder height up front (stable scrollbar). The
  // converter emits explicit dimensions on page/slide nodes; check (in order)
  // inline style width/height, width/height attributes, and common CSS vars.
  // Hoisted to IIFE scope + exposed as renderSysdocHtml._declaredDims so the
  // pt→px reservation logic (the "stuck after ~4 pages" fix) is unit-testable.
  var _declaredDims = renderSysdocHtml._declaredDims;
  // PROGRESSIVE RENDER: build empty placeholder shells first (cheap), then
  // mount+measure+scale each page's content in small rAF batches. This
  // shows the FIRST page(s) immediately and fills in the rest without
  // freezing the UI on a large (50+ page) document — fixes the
  // "Rendering page 1…" then long all-at-once stall.
  var _shells = [];
  pages.forEach(function (pg, i) {
    var ph = document.createElement('div');
    ph.className = 'fs-doc-page';
    ph.setAttribute('data-pi', String(i));
    // Reserve the page's ESTIMATED fitted height so the scrollbar is correct
    // from the START (no resize/jump as pages lazily mount). We read the page's
    // DECLARED box (slides/pages carry explicit px dimensions in the converter
    // output) WITHOUT mounting it, and apply the same fit-to-width scale _fitOne
    // will use. If dimensions can't be read, fall back to a 16:9-ish guess sized
    // to the pane (far closer than a flat 200px). The exact height is set when
    // the page mounts (_fitOne), but by then it's a sub-pixel correction, not a
    // visible jump.
    var _dim = _declaredDims(pg);
    var _paneW = Math.max(1, (pv.clientWidth || 800) - 4);
    var _estH;
    if (_dim && _dim.w > 1 && _dim.h > 1) {
      _estH = Math.round(_dim.h * Math.min(4, _paneW / _dim.w));
    } else {
      // No declared box → guess from the page SHAPE. PDF/Word pages are PORTRAIT
      // (A4 ≈ 1.414 h/w) — a 16:9 landscape guess was far too SHORT, so the
      // scrollbar visibly grew as each portrait page mounted. Detect a
      // page/doc-frame class and use a portrait ratio; slides stay 16:9.
      var _cls = (pg.className || '') + ' ' + ((pg.parentNode && pg.parentNode.className) || '');
      var _portrait = /pdf-page-frame|docx-page-frame|\bpage\b/.test(_cls) &&
                      !/slide|pptx|landscape/i.test(_cls);
      _estH = Math.round(_paneW * (_portrait ? 1.414 : 0.5625));
    }
    ph.style.height = _estH + 'px';
    wrap.appendChild(ph);
    _shells.push({ ph: ph, pg: pg });
  });
  host.appendChild(wrap);
  pv.appendChild(host);
  var paneW0 = Math.max(1, (pv.clientWidth || 800) - 4);
  // Mount + fit ONE page: clone/sanitize its content, measure natural box,
  // scale to the pane width, lock the placeholder height.
  var _mountPage = function (shell) {
    if (shell.ph.getAttribute('data-mounted')) return;
    var content = sanitize(shell.pg.cloneNode(true));
    content.querySelectorAll('img').forEach(function (im) {
      var s = im.getAttribute('src') || '';
      // The pdfium PAGE background image is the faithful render of the page. We
      // already lazily MOUNT pages (IntersectionObserver), so by the time this
      // runs the page is near/in the viewport → load its page image EAGERLY.
      // Leaving it loading="lazy" double-lazied it, and native lazy-load's
      // viewport check is unreliable inside this transform-SCALED scroll
      // container (#ws-prevbox) — so deep pages (e.g. page 34) often never
      // triggered their image load and showed only the text overlay on the bare
      // page box, which looked like a wrong/broken aspect ratio. Eager-load the
      // page image; keep OTHER non-data images lazy.
      var isPageImg = im.classList && im.classList.contains('pdf-pdfium-img');
      if (isPageImg) {
        im.setAttribute('loading', 'eager');
        im.setAttribute('decoding', 'async');
      } else if (/^data:/.test(s)) {
        // INLINE data-URI images (pptx/docx slide backgrounds, logos, the
        // deduped master images folded in on the stream path) carry
        // loading="lazy" from the converter. A lazy data-URI is pointless (the
        // bytes are already inline) AND actively broken here: this content clone
        // is position:absolute + transform:scale()-ed inside the transform-SCALED
        // #ws-prevbox scroller, where native lazy-load's viewport intersection
        // check is unreliable (same root cause documented above for the pdfium
        // page image). The browser then DEFERS decode/raster of a large inline
        // JPEG/PNG (e.g. the 2933x1650 gradient background) indefinitely — the
        // img reports complete:true (data URIs "load" synchronously) but never
        // paints, so the slide shows only the page div's own dark background
        // (#181818) → a SOLID BLACK slide with just the white text visible, until
        // some later idle-decode/scroll finally rasterizes it (the intermittent
        // "sometimes it renders" behavior). Force these EAGER so the browser
        // fetches/rasterizes them now instead of deferring on the broken lazy
        // check. Use decoding="async" (NOT "sync"): sync decode blocks the main
        // thread while a large JPEG/PNG rasterizes, delaying first paint of the
        // slide; the explicit img.decode() promise below schedules the raster
        // off-thread and re-fits when ready, so the slide paints fast AND the
        // image appears (no black slide) without the synchronous stall.
        im.setAttribute('loading', 'eager');
        im.setAttribute('decoding', 'async');
      } else {
        im.setAttribute('loading', 'lazy');
        im.setAttribute('decoding', 'async');
      }
    });
    shell.ph.appendChild(content);
    shell.ph.setAttribute('data-mounted', '1');
    // Belt-and-braces: explicitly kick decode() on the inline data-URI images so
    // the compositor rasterizes them immediately after mount, independent of the
    // lazy/eager heuristic above. decode() on an already-"complete" data URI
    // resolves fast and schedules the paint — this is what reliably flips the
    // black slide to its real background on first paint (verified via CDP).
    try {
      content.querySelectorAll('img[src^="data:"]').forEach(function (im) {
        if (typeof im.decode === 'function') {
          im.decode().then(function () {
            try { _applyFit(); } catch (e) {}
          }).catch(function () {});
        }
      });
    } catch (e) { /* best-effort inline-image decode */ }
    // Pixel-align the PDF selection layer: each `.pdf-tok` carries its exact
    // pdfium box width in data-w (page-local px). The browser's substitute-font
    // text won't match that width, so stretch each token with scaleX so the
    // selection highlight fills the visible glyphs. offsetWidth is the token's
    // UNtransformed layout width (page scale is a CSS transform, so it doesn't
    // affect offsetWidth), directly comparable to data-w. Scripts are stripped
    // from the preview, so this must run here (not via the doc's own <script>).
    try {
      var _toks = content.querySelectorAll('.pdf-tok');
      for (var _ti = 0; _ti < _toks.length; _ti++) {
        var _tk = _toks[_ti];
        var _tw = parseFloat(_tk.getAttribute('data-w')) || 0;
        if (!_tw) continue;
        _tk.style.transform = 'none';
        var _nat = _tk.offsetWidth;
        if (_nat > 0.5) _tk.style.transform = 'scaleX(' + (_tw / _nat) + ')';
      }
    } catch (e) { /* best-effort alignment */ }
    // TEXT-FIRST / IMAGE-OVERLAY (PDF): the page's selectable text layer starts
    // VISIBLE so the page is readable instantly, before the (lazy) pixel-faithful
    // page image loads. When that image finishes loading, flip the text layer to
    // transparent (.img-ready) so the faithful render becomes the visible layer
    // and the text stays as the invisible selection overlay. If the image never
    // loads (expired lazy token / offline), the text stays visible — never blank.
    // (Inline onload= is stripped by sanitize(), so we wire it here in JS.)
    try {
      content.querySelectorAll('.pdf-pdfium-img').forEach(function (im) {
        var page = im.closest('.page');
        if (!page) return;
        // The transparency flip is keyed on `.img-ready`. In the PDF renderer
        // path the `.pdf-text-layer` class is on the PAGE itself; in the docx
        // path it's a child <div class="pdf-text-layer">. Mark whichever exists.
        var child = page.querySelector('.pdf-text-layer');
        var mark = function () {
          page.classList.add('img-ready');
          if (child) child.classList.add('img-ready');
        };
        if (im.complete && im.naturalWidth > 0) mark();
        else { im.addEventListener('load', mark, { once: true }); }
      });
    } catch (e) { /* best-effort overlay flip */ }
    // The placeholder already carries an estimated height (set at creation from
    // the page's declared box) so the scrollbar didn't jump; _fitOne now snaps
    // it to the exact measured height (a sub-pixel correction, not a visible
    // resize).
    _fitOne(shell.ph, content, Math.max(1, (pv.clientWidth || 800) - 4));
    try { global.AppUIDocumentLayout.wireCollapsibles(content); } catch (e) {}
    _toScale.push({ ph: shell.ph, content: content });
  };
  // Progressive batch loop: mount a few pages per animation frame.
  var _BATCH = 2;
  var _mi = 0;
  // LAZY MOUNTING: once the first screenful of pages is mounted eagerly
  // (for instant first-paint), the REMAINING pages are mounted on demand
  // via IntersectionObserver — a page builds its DOM + fit-scales only
  // when it scrolls near the viewport. On a 50+ page document this avoids
  // ~25 frames of eager work the user may never scroll to, cutting
  // first-interaction cost. Falls back to the rAF batch loop when
  // IntersectionObserver is unavailable.
  var _EAGER = 3;            // pages mounted up front (first ~screenful)
  var _io = null;
  var _mountViaIO = function () {
    _io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var pi = parseInt(en.target.getAttribute('data-pi'), 10);
        var shell = _shells[pi];
        if (shell && !shell.ph.getAttribute('data-mounted')) {
          try { _mountPage(shell); } catch (e) {}
        }
        _io.unobserve(en.target);
      });
    }, { root: pv, rootMargin: '600px 0px' });  // prefetch ~600px ahead
    for (var k = _EAGER; k < _shells.length; k++) {
      try { _io.observe(_shells[k].ph); } catch (e) {}
    }
    var s = pv.querySelector('#fs-doc-status'); if (s) s.remove();
    requestAnimationFrame(_applyFit);
    setTimeout(_applyFit, 350);
    _bgPrefetchImages();   // warm the browser cache for all pages during idle
  };
  // BACKGROUND PREFETCH (ALL pages): after first paint, warm the browser cache
  // for EVERY page's content-addressed image (same URL the lazy <img> uses), so
  // scrolling ANYWHERE — even a fast jump to the end — finds the image already
  // cached → instant. Deferred so it never blocks first paint, but it drives
  // through the FULL page list (not a slow trickle). The server serializes the
  // pdfium renders behind its own lock, so a moderate client concurrency just
  // keeps that pipeline fed. Stops if the preview is torn down.
  var _bgPrefetchImages = function () {
    try {
      // Collect (pageIndex → url) in document order.
      var items = [];
      _shells.forEach(function (sh, idx) {
        var im = sh.pg && sh.pg.querySelector && sh.pg.querySelector('img.pdf-pdfium-img[src]');
        var u = im && im.getAttribute('src');
        if (u && u.indexOf('v1/ws/asset') >= 0) {
          // Prefetch the SAME DPR-scaled URL the mounted <img> will request, so
          // the prefetch warms the exact cache entry (not a different-scale one).
          items.push({ idx: idx, url: _withDpr(_abs(u)) });
        }
      });
      if (!items.length) return;
      // Prefetch OUTWARD from the page currently nearest the viewport top, not
      // strictly 0→N: if the user opened a deep-link at page 20, warm 20,21,19,
      // 22,18… so the pages they're most likely to view next arrive first. A
      // fast jump elsewhere still finds everything eventually (we cover them all).
      var _curIdx = 0;
      try {
        var pvTop = pv.getBoundingClientRect().top;
        var best = Infinity;
        _shells.forEach(function (sh, idx) {
          var ph = sh.ph;
          if (!ph) return;
          var d = Math.abs(ph.getBoundingClientRect().top - pvTop);
          if (d < best) { best = d; _curIdx = idx; }
        });
      } catch (e) { _curIdx = 0; }
      items.sort(function (a, b) {
        return Math.abs(a.idx - _curIdx) - Math.abs(b.idx - _curIdx);
      });
      var urls = items.map(function (it) { return it.url; });
      // CONNECTION-AWARE concurrency: a full 4-wide prefetch is right on a LAN
      // but can contend with the visible page on a slow/metered link. Respect
      // the Network Information API when present: skip entirely on Save-Data or
      // 2g (the user clearly doesn't want bulk background fetches), throttle to 1
      // on 3g, full 4 on 4g/unknown. The visible page always loads via its own
      // <img> regardless — this only paces the BACKGROUND warm-up.
      var MAXC = 4;
      try {
        var _c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (_c) {
          var et = (_c.effectiveType || '').toLowerCase();
          if (_c.saveData || et === 'slow-2g' || et === '2g') { return; }   // skip bulk prefetch
          else if (et === '3g') { MAXC = 1; }
        }
      } catch (e) { /* no connection API → full prefetch */ }
      var i = 0, active = 0;
      var stop = false;
      var alive = function () { return pv && pv.isConnected && document.body.contains(pv); };
      var pump = function () {
        if (stop || !alive()) { stop = true; return; }
        while (active < MAXC && i < urls.length) {
          var u = urls[i++]; active++;
          var pre = new Image();
          try { pre.fetchPriority = 'low'; } catch (e) {}
          // Keep the pump moving through ALL urls as each completes.
          pre.onload = pre.onerror = function () { active--; if (!stop && alive()) pump(); };
          pre.src = u;
        }
      };
      // Defer the first wave so it doesn't compete with first-paint / visible
      // pages, then prefetch the ENTIRE deck (nearest-first).
      setTimeout(function () { if (alive()) pump(); }, 800);
    } catch (e) { /* best-effort prefetch */ }
  };
  var _mountNext = function () {
    var end = Math.min(_shells.length, _mi + _BATCH);
    for (; _mi < end; _mi++) { try { _mountPage(_shells[_mi]); } catch (e) {} }
    if (_mi < _shells.length) {
      _setStat('Rendering page ' + _mi + ' / ' + _shells.length + '…');
      requestAnimationFrame(_mountNext);
    } else {
      var s = pv.querySelector('#fs-doc-status'); if (s) s.remove();
      // Re-apply fit + header layout after all pages mount and after a
      // short delay, so late image/font layout shifts are accounted for
      // (the DocumentTitle position depends on the header table's final
      // rendered height).
      requestAnimationFrame(_applyFit);
      setTimeout(_applyFit, 350);
    }
  };
  // FIT TO WIDTH by MEASUREMENT, applied per page.
  var _applyFit = function () {
    var paneW = Math.max(1, (pv.clientWidth || 800) - 4);
    _toScale.forEach(function (it) { _fitOne(it.ph, it.content, paneW); });
  };
  // Show the FIRST page IMMEDIATELY (synchronously) so the user sees
  // content at once instead of waiting a frame on "Rendering page 1…".
  if (_shells.length) {
    try { _mountPage(_shells[0]); } catch (e) {}
    _mi = 1;
    // VIRTUAL HEIGHT: now that page 1 is mounted + measured, use ITS real
    // rendered height as the per-page estimate for ALL not-yet-mounted pages —
    // so the scrollbar reserves ~ firstPageHeight × pageCount up front and does
    // NOT grow as pages lazily mount (slides/pages in a deck are uniform-sized,
    // so this is accurate; _fitOne later makes only sub-pixel corrections). This
    // is more reliable than reading declared px dims (which the converter HTML
    // may omit).
    try {
      var _firstH = _shells[0].ph.offsetHeight || _shells[0].ph.getBoundingClientRect().height || 0;
      if (_firstH > 1) {
        for (var _bi = 1; _bi < _shells.length; _bi++) {
          var _bph = _shells[_bi].ph;
          if (!_bph.getAttribute('data-mounted')) _bph.style.height = _firstH + 'px';
        }
      }
    } catch (e) {}
    // First page is visible — drop the status line now; subsequent pages
    // fill in progressively below without blocking the view.
    var _s0 = pv.querySelector('#fs-doc-status'); if (_s0) _s0.remove();
  }
  if ('IntersectionObserver' in window && _shells.length > _EAGER) {
    // Eager-mount the first screenful, then lazy-mount the rest on scroll.
    for (; _mi < _EAGER && _mi < _shells.length; _mi++) {
      try { _mountPage(_shells[_mi]); } catch (e) {}
    }
    _mountViaIO();
  } else if (_mi < _shells.length) {
    // No IntersectionObserver (or a short doc): progressive rAF batches.
    requestAnimationFrame(_mountNext);
  }
  // Re-fit whenever the pane resizes.
  if ('ResizeObserver' in window) {
    // Pin a STABLE scrollbar gutter so the vertical scrollbar appearing/
    // disappearing does NOT change pv.clientWidth — that width change was the
    // root of the "vibrating preview": fit-to-width read clientWidth, the
    // re-fit toggled the scrollbar, which changed clientWidth, which re-fit… an
    // every-frame oscillation. A reserved gutter (or always-on scroll) keeps
    // the content width constant. scrollbar-gutter is honored by modern engines;
    // overflow-y:scroll is the universal fallback.
    try {
      pv.style.scrollbarGutter = 'stable';
      if (!pv.style.overflowY) pv.style.overflowY = 'scroll';
    } catch (e) {}
    var _roT = false;
    // Only re-fit when the WIDTH actually changed (fit-to-width depends on width,
    // not height). Height-only changes — which is exactly what a scrollbar
    // toggle or lazy page mount produces — must NOT trigger a re-fit, or the
    // oscillation returns. Tolerate sub-pixel jitter.
    var _lastFitW = Math.max(1, (pv.clientWidth || 800) - 4);
    var _ro = new ResizeObserver(function () {
      if (_roT) return; _roT = true;
      requestAnimationFrame(function () {
        _roT = false;
        var w = Math.max(1, (pv.clientWidth || 800) - 4);
        if (Math.abs(w - _lastFitW) < 2) return;   // width unchanged → skip
        _lastFitW = w;
        _applyFit();
      });
    });
    try { _ro.observe(pv); } catch (e) {}
  }
  // TOC / bookmark deep-link (#_Toc…, #_Ref…, or any element id).
  // Word TOC links target bookmark ids deep in the document — on pages
  // that are NOT mounted yet (lazy IntersectionObserver). Left to the
  // browser's native fragment navigation, it repeatedly recomputes layout
  // over the large, transform-scaled, progressively-mounting DOM trying to
  // locate a target that keeps moving — which freezes the tab. Resolve it
  // ONCE, deterministically: find the page that holds the id, mount that
  // page, scroll to it, then clear the fragment so the browser stops
  // re-resolving it.
  // Reusable resolver: find the shell/page holding ``wantId`` (by id or Word's
  // <a name=…>), MOUNT it (lazy-load otherwise leaves it an empty placeholder,
  // so an index/chapter link can't scroll to it), then scroll. Returns true if
  // handled. Shared by the initial #hash AND in-document link clicks.
  function _revealAnchor(wantId) {
    if (!wantId) return false;
    var sel = '#' + (window.CSS && CSS.escape ? CSS.escape(wantId) : wantId)
      + ', [name="' + wantId.replace(/"/g, '\\"') + '"]';
    var target = null;
    for (var i = 0; i < _shells.length; i++) {
      var pg = _shells[i].pg, hit = false;
      try { hit = !!(pg.querySelector(sel) || pg.id === wantId); } catch (e) { hit = false; }
      if (hit) { target = _shells[i]; break; }
    }
    if (!target) return false;
    try { _mountPage(target); } catch (e) {}
    requestAnimationFrame(function () {
      var node = null;
      try { node = target.ph.querySelector(sel); } catch (e) {}
      if (!node) node = target.ph;
      try { node.scrollIntoView({ block: 'start' }); } catch (e) { try { node.scrollIntoView(); } catch (e2) {} }
    });
    return true;
  }
  // Intercept IN-DOCUMENT anchor clicks (index/chapter/TOC links href="#id").
  // Native navigation thrashes the lazy, transform-scaled DOM (the target page
  // may be unmounted) → the link appears to do nothing / freezes. We mount +
  // scroll deterministically instead.
  try {
    host.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      var id = decodeURIComponent(href.replace(/^#/, ''));
      if (!id) return;
      if (_revealAnchor(id)) { ev.preventDefault(); }
    });
  } catch (e) { /* best-effort */ }
  try {
    var _rawHash = (window.location.hash || '').replace(/^#/, '');
    if (_rawHash) {
      var _wantId = decodeURIComponent(_rawHash);
      if (_revealAnchor(_wantId)) {
        // Clear the fragment so native navigation can't thrash while our single
        // scroll runs (keeps the query string intact).
        try { history.replaceState(history.state, '', window.location.pathname + window.location.search); } catch (e) {}
      }
    }
  } catch (e) { /* best-effort: never let anchor handling break the view */ }
  return;

} catch (e) {
  host.innerHTML = '<div class="fs-md-uml-err">could not render the document</div>';
}
pv.appendChild(host); }
    // Fit ONE page: measure its natural (unscaled) box, scale to the pane width,
    // and lock the placeholder to the scaled size. Shared by the progressive
    // mount loop and the ResizeObserver re-fit.
    function _fitOne(ph, c, paneW) {
      _fitDocumentPage(ph, c, paneW, false);
    }

  // Static, DOM-light helper (no closure deps): read a page node's DECLARED
  // box in px OR pt. The converter emits docx/pdf page frames in pt and slides
  // in px; convert pt→px at 96/72 so pt-sized pages reserve an accurate height.
  // Reading only px made every pt page fall back to a portrait GUESS → the
  // scrollbar kept resizing and far pages never scrolled into view ("stuck
  // after ~4 pages"). Exposed for unit tests; used by the shell-reserve loop.
  renderSysdocHtml._declaredDims = function (page) {
    return global.AppUIDocumentLayout.declaredDimensions(page);
  };

  global.renderSysdocHtml = renderSysdocHtml;

  renderSysdocHtml._layout = { fit: _fitDocumentPage, scopeCss: _scopeDocumentCss };
})(typeof window !== 'undefined' ? window : this);
