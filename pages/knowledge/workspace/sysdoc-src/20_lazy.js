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
