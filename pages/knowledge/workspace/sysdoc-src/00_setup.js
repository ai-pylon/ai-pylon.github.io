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
