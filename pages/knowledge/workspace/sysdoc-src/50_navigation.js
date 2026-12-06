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
