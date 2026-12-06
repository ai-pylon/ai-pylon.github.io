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
