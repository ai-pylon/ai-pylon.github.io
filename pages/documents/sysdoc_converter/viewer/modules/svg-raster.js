  // --- #1 client-side SVG -> PNG rasterization --------------------------
  const _svgRasterCache = new Map(); // svg data-URI -> png data-URL (dedup)
  function _scheduleSvgRaster(img) {
    const run = () => _rasterizeSvgImg(img);
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 0);
  }
  function _rasterizeSvgImg(img) {
    try {
      const src = img.getAttribute('src') || '';
      // Rasterize BOTH inline SVG data-URIs AND external .svg references (the
      // combined spec externalizes SVGs to _files/ and the viewer rewrites them
      // to a same-origin /v1/original?...&inline=1 URL — same-origin so the
      // canvas isn't tainted). Anything else (png/jpg/data:png) is left alone.
      const isSvg = src.startsWith('data:image/svg+xml')
        || /\.svg(\?|$)/i.test(src)
        || /[?&]path=[^&]*\.svg(&|$)/i.test(src);   // /v1/original?path=…​.svg&inline=1
      if (!isSvg) return;
      const cached = _svgRasterCache.get(src);
      if (cached) { img.src = cached; return; }

      // Determine a target pixel size. Prefer the element's DISPLAYED size; many
      // of our SVGs have their width/height STRIPPED (only a viewBox remains), so
      // a detached probe Image has no intrinsic size and would rasterize to a
      // 0×0 / 300×150 default. Fetch the SVG text, read its viewBox aspect, and
      // give the rasterized <img> an explicit size so the PNG is correct.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const _rasterizeFrom = (svgUrlOrData, vb) => {
        const probe = new Image();
        probe.decoding = 'async';
        probe.onload = () => {
          try {
            const rect = img.getBoundingClientRect();
            // displayed width → else viewBox width → else natural → else 300
            let cw = rect.width || (vb && vb.w) || probe.naturalWidth || 300;
            let ch = rect.height;
            if (!ch) {
              // keep the SVG's aspect ratio from the viewBox when height unknown
              ch = (vb && vb.w) ? cw * (vb.h / vb.w)
                 : (probe.naturalHeight || 150);
            }
            const w = Math.max(1, Math.round(cw * dpr));
            const h = Math.max(1, Math.round(ch * dpr));
            if (w * h > 8_000_000) return;   // guard a pathological canvas
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(probe, 0, 0, w, h);
            const png = canvas.toDataURL('image/png');
            if (png && png.length > 'data:image/png;base64,'.length) {
              _svgRasterCache.set(src, png);
              img.src = png;
            }
          } catch (e) { /* tainted/oversized → keep the SVG */ }
        };
        probe.onerror = () => {};
        probe.src = svgUrlOrData;
      };

      if (src.startsWith('data:image/svg+xml')) {
        // Inline: decode, read viewBox. SKIP rasterization if it carries <text>
        // (see below).
        let vb = null, txt = '';
        try {
          const bi = src.indexOf('base64,');
          txt = bi >= 0 ? atob(src.slice(bi + 7)) : decodeURIComponent(src.slice(src.indexOf(',') + 1));
          vb = _parseViewBox(txt);
        } catch (e) {}
        if (_svgHasText(txt)) return;   // keep live SVG — text must stay vector
        _rasterizeFrom(src, vb);
      } else {
        // External .svg (served same-origin via /v1/original): fetch the text so
        // we can read its viewBox + guarantee an intrinsic size, then rasterize
        // from a sized data-URI (also avoids any image-vs-fetch caching quirk).
        fetch(src).then(r => r.ok ? r.text() : null).then(txt => {
          if (txt == null) { _rasterizeFrom(src, null); return; }   // fall back to URL
          // DON'T rasterize a TEXT-BEARING SVG: rendering an SVG via <img>→canvas
          // runs in a sandboxed image context with NO access to page fonts, which
          // routinely DROPS the <text> — turning a readable vector diagram (e.g.
          // the PlantUML NRM class diagrams: box outlines + black class-name
          // text) into blank white boxes. Those must stay LIVE SVG (text renders
          // perfectly as vector). Only text-free SVGs (pure shapes) are safe to
          // rasterize. This is the adaptive rule: vector-with-text → keep SVG;
          // vector-without-text → PNG.
          if (_svgHasText(txt)) return;
          const vb = _parseViewBox(txt);
          let sized = txt;
          if (vb && !/<svg\b[^>]*\bwidth=/i.test(txt)) {
            sized = txt.replace(/<svg\b/i, `<svg width="${vb.w}" height="${vb.h}"`);
          }
          const dataUri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized);
          _rasterizeFrom(dataUri, vb);
        }).catch(() => { /* keep the SVG on any failure */ });
      }
    } catch (e) { /* best-effort; keep the SVG on any failure */ }
  }

  // True if an SVG carries <text>/<tspan> — rasterizing those via <img>→canvas
  // drops the text (sandboxed, no page fonts), so they must stay live SVG.
  function _svgHasText(svgText) {
    return /<text\b|<tspan\b/i.test(svgText || '');
  }

  // Parse the width/height from an SVG's viewBox ("minX minY w h"), or null.
  function _parseViewBox(svgText) {
    const m = /viewBox\s*=\s*["']\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)/i.exec(svgText || '');
    if (!m) return null;
    const w = Math.abs(parseFloat(m[3])), h = Math.abs(parseFloat(m[4]));
    if (!(w > 0 && h > 0)) return null;
    return { w, h };
  }

  // LAZY SVG→PNG rasterization: rasterize each SVG <img> only when it's about to
  // enter the viewport (IntersectionObserver), NOT all up front. The old eager
  // pass scheduled every SVG in the whole 30MB doc on open (34+ fetches + canvas
  // draws), which made the page slow. Now an SVG far down the doc costs nothing
  // until the user scrolls near it. `root` is the shadow root; the scroll
  // container is #output, so observe against the viewport (root:null) with a
  // generous rootMargin to rasterize a bit ahead of scroll.
  const _svgObservers = new WeakMap();   // root -> IntersectionObserver
  function rasterizeSvgsIn(root) {
    if (!root || !root.querySelectorAll) return;
    const imgs = root.querySelectorAll('img[src^="data:image/svg+xml"], img[src*=".svg"]');
    if (!imgs.length) return;
    if (!('IntersectionObserver' in window)) {
      // No IO → fall back to idle scheduling (still deferred, not sync).
      imgs.forEach(_scheduleSvgRaster);
      return;
    }
    // One observer per root; disconnect a previous one (new doc opened).
    _svgObservers.get(root)?.disconnect();
    const io = new IntersectionObserver((entries, obs) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        obs.unobserve(e.target);          // rasterize once, then stop watching
        _scheduleSvgRaster(e.target);     // draw at idle (off the observer cb)
      }
    }, { root: null, rootMargin: '400px 0px', threshold: 0 });
    imgs.forEach(im => io.observe(im));
    _svgObservers.set(root, io);
  }


export { rasterizeSvgsIn, _parseViewBox, _svgHasText };
