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
