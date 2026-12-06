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
