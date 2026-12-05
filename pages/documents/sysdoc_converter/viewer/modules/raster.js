import { state } from './state.js';
import { SVG_NS, XHTML_NS, _acquireCanvas, _canvasToBlob, _rasterCache, _releaseCanvas, _shrinkCached, _shrinkImage, _thumbMime, thumbPng } from "./thumbnails.js";
import { docRoot } from "./document-safety.js";

async function slideToPng(n, opts) {
    const generation = state.generation;
    opts = opts || {};
    if (!opts.force && thumbPng.has(n)) return thumbPng.get(n).url;
    const live = docRoot()?.querySelector(`#slide-${n}`);
    if (!live) throw new Error('slide not in document');
    // Wait for web fonts to finish loading before snapshotting; otherwise text
    // is captured in a fallback font and looks wrong until a later re-render.
    // Timeout-guarded so a stuck font load can never hang the snapshot.
    const _withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
    if (document.fonts && document.fonts.ready) { try { await _withTimeout(document.fonts.ready, 1500); } catch (e) { /* ignore */ } }
    const pw = live.offsetWidth || state.slidePageW || 1280;
    const ph = live.offsetHeight || state.slidePageH || 720;
    // Target raster width: default ~480px; callers may request a higher-res
    // re-snapshot (e.g. a widened rail) via opts.targetW, capped to the slide's
    // own width and a hard ceiling to bound memory.
    const targetW = Math.min(pw, Math.max(240, Math.round(opts.targetW || 480)), 1280);
    const imgMaxW = Math.min(960, Math.max(360, Math.round(targetW * 1.4)));
    const doc = document.implementation.createDocument(SVG_NS, 'svg', null);
    const sv = doc.documentElement;
    sv.setAttribute('width', String(pw)); sv.setAttribute('height', String(ph));
    const fo = doc.createElementNS(SVG_NS, 'foreignObject');
    fo.setAttribute('width', '100%'); fo.setAttribute('height', '100%');
    const wrap = doc.createElementNS(XHTML_NS, 'div');   // MUST be XHTML-namespaced
    wrap.setAttribute('style', `position:relative;width:${pw}px;height:${ph}px;overflow:hidden`);
    // Include the deck's stylesheet so class-based rules (page background color,
    // text colors, logo styling) apply. The <style> element MUST also be created
    // in the XHTML namespace, otherwise the foreignObject renders its CSS as
    // visible text and drops all class-based styling.
    const styleText = [...docRoot().querySelectorAll('style')]
      .filter(s => !s.classList.contains('doc-zoom-style') && !s.classList.contains('doc-dark-style')
        && s.className !== 'doc-visibility-style')
      .map(s => s.textContent).join('\n');
    if (styleText) {
      const st = doc.createElementNS(XHTML_NS, 'style');
      st.textContent = styleText;
      wrap.appendChild(st);
    }
    const imported = doc.importNode(live, true);
    imported.removeAttribute('id');
    // Neutralize the page's own margin/shadow so it fills the snapshot exactly
    // (its default 20px top margin otherwise leaves a light strip at the top).
    imported.style.margin = '0';
    imported.style.boxShadow = 'none';
    // Downscale <img> rasters from their live (decoded) counterparts, so heavy
    // embedded images don't bloat the SVG (which then fails to paint). Reuse the
    // shared downscale cache so a repeated image is only rasterized once.
    const liveImgs = [...live.querySelectorAll('img')];
    await Promise.all(liveImgs.map(im => (im.complete && im.naturalWidth)
      ? Promise.resolve() : (im.decode ? _withTimeout(im.decode().catch(() => {}), 2000) : Promise.resolve())));
    const impImgs = [...imported.querySelectorAll('img')];
    impImgs.forEach((clone, i) => {
      const src = liveImgs[i];
      if (src && src.naturalWidth) { try { clone.setAttribute('src', _shrinkCached(src, imgMaxW)); } catch (e) { /* keep */ } }
    });
    // Downscale large CSS background-image data-URIs found in INLINE styles (kept
    // small so the SVG paints). Only elements whose inline style actually carries
    // a data:image background need scanning — target them directly instead of
    // walking every node with getComputedStyle (an O(nodes) style flush).
    const liveBgNodes = [live, ...live.querySelectorAll('[style*="data:image"]')]
      .filter(ln => ln.style && ln.style.backgroundImage && ln.style.backgroundImage.indexOf('data:image') >= 0);
    // Map each live bg node to its imported counterpart (importNode preserves
    // traversal order, so a parallel walk lines them up).
    const liveScan = [live, ...live.querySelectorAll('*')];
    const impScan = [imported, ...imported.querySelectorAll('*')];
    const impFor = new Map();
    liveScan.forEach((ln, i) => impFor.set(ln, impScan[i]));
    await Promise.all(liveBgNodes.map(ln => {
      const inlineBg = ln.style.backgroundImage;
      const j = inlineBg.indexOf('data:image'); const e = inlineBg.indexOf(')', j);
      const uri = inlineBg.slice(j, e).replace(/["']/g, '');
      const target = impFor.get(ln);
      if (!target) return null;
      const cacheKey = uri + '|bg700';
      const cached = _rasterCache.get(cacheKey);
      const cs = getComputedStyle(ln);
      const applyBg = small => {
        target.style.backgroundImage = `url("${small}")`;
        target.style.backgroundSize = cs.backgroundSize;
        target.style.backgroundPosition = cs.backgroundPosition;
        target.style.backgroundRepeat = cs.backgroundRepeat;
      };
      if (cached) { applyBg(cached); return null; }
      return new Promise(res => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; res(); } };
        const pi = new Image();
        pi.onload = () => {
          try { const small = _shrinkImage(pi, 700, 'image/jpeg', 0.78); if (uri.length < 200000) _rasterCache.set(cacheKey, small); applyBg(small); }
          catch (err) { /* leave as-is */ }
          finish();
        };
        pi.onerror = finish;
        pi.src = uri;
        setTimeout(finish, 2500);   // never hang the snapshot on a stuck bg image
      });
    }));
    wrap.appendChild(imported); fo.appendChild(wrap); sv.appendChild(fo);
    const svgStr = new XMLSerializer().serializeToString(doc);
    const tw = Math.min(pw, targetW), scale = tw / pw;
    const cw = Math.max(1, Math.round(pw * scale)), chh = Math.max(1, Math.round(ph * scale));
    const canvas = _acquireCanvas();
    canvas.width = cw; canvas.height = chh;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, chh);
    // Decode the SVG via an <img> with a `data:` URL. This is the origin-clean
    // path: drawing it leaves the canvas untainted so we can export it. (A
    // foreignObject SVG loaded via createImageBitmap or a blob: URL TAINTS the
    // canvas — toBlob/toDataURL then throw SecurityError.) Use the load event
    // with a timeout race rather than decode(): under load/throttling decode()
    // can stall indefinitely; onload fires reliably for a data-URI SVG.
    const svgImg = new Image();
    try {
      await new Promise((resolve, reject) => {
        let settled = false;
        svgImg.onload = () => { if (!settled) { settled = true; resolve(); } };
        svgImg.onerror = () => { if (!settled) { settled = true; reject(new Error('svg load failed')); } };
        svgImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
        setTimeout(() => { if (!settled) { settled = true; reject(new Error('svg load timeout')); } }, 5000);
      });
      ctx.drawImage(svgImg, 0, 0, cw, chh);
    } catch (err) {
      _releaseCanvas(canvas); throw err;
    }
    const blob = await _canvasToBlob(canvas, _thumbMime(), 0.82);
    _releaseCanvas(canvas);
    if (!blob) throw new Error('thumbnail encode failed');
    if (state.generation !== generation || (opts.isCurrent && !opts.isCurrent())) return null;
    const url = URL.createObjectURL(blob);
    // Replace any prior cached URL for this slide (higher-res re-snapshot).
    const prev = thumbPng.get(n);
    if (prev && prev.url) URL.revokeObjectURL(prev.url);
    thumbPng.set(n, { url, w: tw });
    return url;
  }
export { slideToPng };

