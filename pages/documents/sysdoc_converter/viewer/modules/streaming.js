import { rasterizeSvgsIn } from "./svg-raster.js";
import { state } from './state.js';
import { appendThumb } from "./thumbnail-rail.js";
import { applyContentVisibility, hiddenSlides } from "./document-state.js";
import { applyDarkPreview, applyFitPage, applyFitWidth, applyZoom, setZoom } from "./zoom.js";
import { applyHidden, gotoSlide, jumpToAnnotated, markCurrent, stepSlide, updatePager, visibleSlides } from "./navigation.js";
import {scheduleDetection} from './navigation/frames.js';
import { configureToolbar } from "./clipboard.js";
import { docRoot } from "./document-safety.js";
import { el } from "./helpers.js";
import { renderOutlineList, slideTitleFrom } from "./outline.js";
import { updateDetails } from "./details.js";
import { updateNotes } from "./annotations.js";

// --- Progressive (streaming) HTML render --------------------------------
  // The converter streams each finished page as its own on-demand artifact
  // (page_completed event → data.on_demand_artifact). Because we render into a
  // live shadow DOM (not an iframe blob), we can inject each page as it arrives
  // instead of waiting for the combined output.html. beginStreamRender() sets up
  // an empty shadow surface once; appendStreamPage() injects a single page and
  // updates the rail/outline/notes incrementally.
           // a progressive render is in progress
    // deck <style> blocks adopted into the shadow

  function initShadowSurface() {
    const surface = document.createElement('div');
    surface.id = 'doc-surface';
    surface.className = 'doc-surface';
    const shadow = surface.attachShadow({mode: 'open'});
    state.docShadow = shadow;
    const hostStyle = document.createElement('style');
    hostStyle.textContent =
      ':host{display:block;background:#fff}'
      + 'mark[data-viewer-hit]{background:#fde68a;color:inherit}'
      + 'mark[data-viewer-current]{background:#f59e0b;outline:2px solid #b45309}';
    shadow.appendChild(hostStyle);
    state.slideStyleEl = document.createElement('style');
    state.slideStyleEl.className = 'doc-visibility-style';
    shadow.appendChild(state.slideStyleEl);
    state.docFrame = surface;
    el('output').replaceChildren(surface);
    el('output').classList.toggle('single-view', state.viewMode === 'single'); el('output').classList.toggle('split-view', state.viewMode === 'split');
    return shadow;
  }

  function attachDocHandlers() {
    const scroller = el('output');
    if (state.scrollHandler && scroller) scroller.removeEventListener('scroll', state.scrollHandler);
    state.scrollHandler = scheduleDetection;
    scroller?.addEventListener('scroll', state.scrollHandler, {passive: true});
    if (state.keyHandler) document.removeEventListener('keydown', state.keyHandler);
    state.keyHandler = event => {
      if (!state.docFrame || event.defaultPrevented) return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      // FLOWING doc → native scroll for PageUp/Down/Space/Arrows/Home/End; only
      // intercept zoom + annotation jumps. (See rendering.js for the rationale.)
      if (state.docIsWord) {
        if (event.key === '+' || event.key === '=') { setZoom(state.zoom + 0.1); event.preventDefault(); }
        else if (event.key === '-') { setZoom(state.zoom - 0.1); event.preventDefault(); }
        else if (event.key === '0') { setZoom(1); event.preventDefault(); }
        else if (event.key === 'c') { jumpToAnnotated('comment', 1); event.preventDefault(); }
        else if (event.key === 'C') { jumpToAnnotated('comment', -1); event.preventDefault(); }
        else if (event.key === 'n') { jumpToAnnotated('note', 1); event.preventDefault(); }
        else if (event.key === 'N') { jumpToAnnotated('note', -1); event.preventDefault(); }
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === ' ') { stepSlide(1); event.preventDefault(); }
      else if (event.key === 'ArrowUp' || event.key === 'PageUp') { stepSlide(-1); event.preventDefault(); }
      else if (event.key === 'Home') { const v = visibleSlides(); if (v.length) { gotoSlide(v[0]); markCurrent(v[0]); } event.preventDefault(); }
      else if (event.key === 'End') { const v = visibleSlides(); if (v.length) { gotoSlide(v[v.length - 1]); markCurrent(v[v.length - 1]); } event.preventDefault(); }
      else if (event.key === '+' || event.key === '=') { setZoom(state.zoom + 0.1); event.preventDefault(); }
      else if (event.key === '-') { setZoom(state.zoom - 0.1); event.preventDefault(); }
      else if (event.key === '0') { setZoom(1); event.preventDefault(); }
      else if (event.key === 'c') { jumpToAnnotated('comment', 1); event.preventDefault(); }
      else if (event.key === 'C') { jumpToAnnotated('comment', -1); event.preventDefault(); }
      else if (event.key === 'n') { jumpToAnnotated('note', 1); event.preventDefault(); }
      else if (event.key === 'N') { jumpToAnnotated('note', -1); event.preventDefault(); }
    };
    document.addEventListener('keydown', state.keyHandler);
  }

  // Record per-page state (title, notes, thumbnail HTML, page pixel size) from a
  // parsed .page element, keeping slideNumbers in ascending order.
  function ingestPageEl(pageEl) {
    const n = Number(pageEl.getAttribute('data-page'));
    if (!Number.isFinite(n) || state.slideSeen.has(n)) return n;
    pageEl.id = `slide-${n}`;
    // Page pixel size from the first page seen (for proportioned thumbnails).
    if (!state.slideSeen.size) {
      const w = parseFloat(pageEl.style.width), h = parseFloat(pageEl.style.height);
      if (w > 0) state.slidePageW = Math.round(w);
      if (h > 0) state.slidePageH = Math.round(h);
    }
    state.slideSeen.add(n);
    state.slideTitles.set(n, slideTitleFrom(pageEl));
    if (pageEl.getAttribute('data-hidden') === '1') state.pptxHidden.add(n);
    { const cj = pageEl.getAttribute('data-comments'); if (cj) { try { const arr = JSON.parse(cj); if (arr && arr.length) state.slideComments.set(n, arr); } catch (e) { /* malformed */ } } }
    const notes = (pageEl.getAttribute('data-notes') || pageEl.querySelector('.slide-notes')?.textContent || '').trim();
    state.slideNotes.set(n, notes);
    // Keep slideNumbers sorted as pages may arrive out of order.
    if (!state.slideNumbers.includes(n)) {
      state.slideNumbers.push(n);
      state.slideNumbers.sort((a, b) => a - b);
    }
    return n;
  }

  function beginStreamRender() {
    state.streaming = true;
    state.streamStylesDone = false;
    hiddenSlides.clear();
    state.thumbObserver?.disconnect(); state.thumbObserver = null;
    state.slideNumbers = []; state.currentSlide = 0;
    state.slideSeen = new Set(); state.slideTitles = new Map(); state.slideNotes = new Map(); state.pptxHidden = new Set(); state.slideComments = new Map();
    state.slideHeadHtml = '';
    initShadowSurface();
    configureToolbar('html');
    attachDocHandlers();
    renderOutlineList();
    updateNotes();
  }

  // Inject one streamed page (parsed from its on-demand artifact) into the live
  // shadow DOM. Adopts the deck's <style> blocks the first time.
  function appendStreamPage(pageDoc) {
    const shadow = docRoot();
    if (!shadow) return;
    const pageEl = pageDoc.querySelector('.page[data-page]');
    if (!pageEl) return;
    if (!state.streamStylesDone) {
      // Adopt deck CSS from the first page's <head> (shared across all pages).
      const styles = [...pageDoc.querySelectorAll('style')];
      state.slideHeadHtml = pageDoc.head ? pageDoc.head.innerHTML : '';
      styles.forEach(s => {
        const st = document.createElement('style');
        st.textContent = s.textContent;
        // Insert deck styles before the visibility style so it can still override.
        shadow.insertBefore(st, state.slideStyleEl);
      });
      try {
        const meta = JSON.parse(pageDoc.documentElement.getAttribute('data-converter') || '{}');
        if (Math.round(meta.page_width)) state.slidePageW = Math.round(meta.page_width);
        if (Math.round(meta.page_height)) state.slidePageH = Math.round(meta.page_height);
      } catch (e) { /* keep defaults */ }
      state.streamStylesDone = true;
    }
    const first = !state.slideSeen.size;
    const n = ingestPageEl(pageEl);
    // Append the live node (importNode into this document) in page order.
    const liveNode = document.importNode(pageEl, true);
    const existing = [...shadow.querySelectorAll('.page[data-page]')];
    const after = existing.find(p => Number(p.getAttribute('data-page')) > n);
    // Off-screen images decode lazily in a long scroll (item 25).
    liveNode.querySelectorAll('img').forEach(im => { if (!im.getAttribute('loading')) im.setAttribute('loading', 'lazy'); im.decoding = 'async'; });
    if (after) shadow.insertBefore(liveNode, after); else shadow.appendChild(liveNode);
    // Incrementally refresh the rail/outline/details.
    updateDetails(state.slideNumbers.length);
    renderOutlineList();
    appendThumb(n);
    if (first) {
      applyZoom();
      if (state.fitWidth) applyFitWidth(); else if (state.fitPage) applyFitPage();
      applyDarkPreview();
      markCurrent(state.slideNumbers[0] || 0);
    }
    // Recompute off-screen page gating once the deck grows past the threshold.
    applyContentVisibility();
    // In single-view keep only the current slide visible as pages stream in
    // (otherwise the deck visibly appends slide-by-slide before switching).
    if (state.viewMode !== 'scroll') applyHidden();
    updatePager();
  }

  // Port of the converter's layoutHeaderBodyContent() (template.py _JS). The
  // converter ships this as a <script> that positions each page's header-body
  // box + sizes the header clearance divs so body content sits BELOW the header
  // grid. The viewer strips scripts on inject, so without this the clearance
  // divs stay 0-height and body content OVERLAPS the header grid — the header's
  // thin border lines then cut through content as a "black line", and tables
  // under the header render on top of it (looking blank/wrong). Runs over the
  // shadow root after layout. Mirrors the stripped-script workaround pattern.
  // CONTINUOUS block-streaming (Word): build ONE flowing page from block_rendered
  // fragments as they arrive — no server round-trips, each block (paragraph/
  // table/image with inline base64) appended to the live shadow DOM so the doc
  // renders top-to-bottom progressively. Sets up the surface + doc CSS on the
  // first block (state._blockCss shipped in document_started). Marks
  // state._blockStreamed so page_completed doesn't re-inject (dup guard).
  function appendStreamBlock(html, _unusedStyle) {
    if (!state._blockStreamed) {
      state._blockStreamed = true;
      state.streaming = true;
      const surface = document.createElement('div');
      surface.id = 'doc-surface'; surface.className = 'doc-surface';
      const shadow = surface.attachShadow({ mode: 'open' });
      state.docShadow = shadow;
      const hostStyle = document.createElement('style');
      hostStyle.textContent = ':host{display:block;background:#fff}'
        + 'mark[data-viewer-hit]{background:#fde68a;color:inherit}'
        + 'mark[data-viewer-current]{background:#f59e0b;outline:2px solid #b45309}'
        // #5: content-visibility lazy render DONE RIGHT. Offscreen blocks skip
        // layout+paint (huge win on a 1500-block doc) but ONLY blocks tagged
        // .cv-defer get it — the FIRST screenful is never deferred, so first
        // paint is never blank (the bug that killed the earlier attempt). The
        // contain-intrinsic-size gives each skipped block a placeholder height
        // so the scrollbar + layout stay stable (no jump) until it scrolls in.
        + '.cv-defer{content-visibility:auto;contain-intrinsic-size:auto 60px}'
        // CLIP FIX (the real cause): the continuous doc is ONE flow, so a single
        // WIDE table (Word tables carry absolute pt column widths that sum wider
        // than the reader column) stretches the whole <section> past its
        // max-width — then every paragraph lays out at that width with its right
        // edge off-screen, and the frame's margin:0 auto centering pushes the
        // LEFT edge off-screen too (→ both sides cropped). Constrain tables (and
        // any stray wide child) to the page content width so they can NEVER
        // widen the column: a too-wide table wraps its cell text / lays out
        // fixed within 100%, instead of forcing the page wide. Belt-and-braces:
        // also hard-cap the page + frame width here (specificity beats the
        // injected template .docx-continuous rules which use width:auto).
        + '.page.docx-continuous-page{width:100% !important;max-width:100% !important;box-sizing:border-box;overflow-wrap:anywhere}'
        + '.docx-page-frame.docx-continuous{width:100%;max-width:900px;box-sizing:border-box}'
        + '.page.docx-continuous-page table{max-width:100% !important;table-layout:fixed;word-break:break-word;overflow-wrap:anywhere}'
        + '.page.docx-continuous-page td,.page.docx-continuous-page th{overflow-wrap:anywhere;word-break:break-word}'
        + '.page.docx-continuous-page img{max-width:100%;height:auto}';
      shadow.appendChild(hostStyle);
      if (state._blockCss) { const cs = document.createElement('style'); cs.textContent = state._blockCss; shadow.appendChild(cs); }
      state.slideStyleEl = document.createElement('style'); state.slideStyleEl.className = 'doc-visibility-style';
      shadow.appendChild(state.slideStyleEl);
      // one continuous flowing frame/page the blocks append into.
      const frame = document.createElement('div');
      frame.className = 'docx-page-frame docx-continuous';
      // box-sizing so max-width INCLUDES padding; the frame never exceeds its
      // column so it can't push its left edge off-screen.
      frame.style.cssText = 'position:relative;margin:0 auto;overflow:visible;max-width:900px;box-sizing:border-box';
      const page = document.createElement('section');
      page.className = 'page docx-continuous-page'; page.setAttribute('data-page', '1'); page.id = 'slide-1';
      // LEFT-CLIP FIX: Word blocks carry hanging indents (margin-left + a
      // NEGATIVE text-indent, e.g. margin-left:56.7pt;text-indent:-56.7pt) and
      // leading tabs that position the first line WITHIN Word's ~72pt page
      // margin. The old 60px (~45pt) left padding was SMALLER than those
      // indents, so the first line was pulled left of the page edge and clipped.
      // Use ~72pt (96px) horizontal padding to absorb the hanging indents, with
      // box-sizing:border-box so the page fills the frame. Keep overflow VISIBLE
      // (not hidden) — an overflow:hidden/auto here would make the page a scroll
      // container and break the continuous scroll + scrollIntoView used by the
      // outline/search; wide tables already wrap via the docx table CSS.
      page.style.cssText = 'position:relative;background:#fff;color:#000;'
        + 'overflow:visible;padding:48px 96px;'
        + 'box-sizing:border-box;width:100%;max-width:100%';
      frame.appendChild(page); shadow.appendChild(frame);
      state._blockPage = page;
      state.docFrame = surface;
      el('output').replaceChildren(surface);
      el('output').classList.remove('single-view', 'split-view');
      // minimal page bookkeeping so outline/search/nav don't choke.
      state.slideNumbers = [1]; state.currentSlide = 1; state.slideSeen = new Set([1]);
      configureToolbar('html');
      attachDocHandlers();
    }
    const page = state._blockPage;
    if (!page) return;
    // Parse the block fragment + import its nodes into the shadow (sanitized).
    // A block (or a block-level child of a wrapper) with a NEGATIVE inline
    // text-indent hangs its first line outside its own box.
    const _hangs = (el) => {
      const neg = (n) => /^\s*-/.test((n.style && n.style.textIndent) || '');
      if (neg(el)) return true;
      return el.tagName !== 'TABLE' && !!(el.querySelector && el.querySelector('[style*="text-indent:-"],[style*="text-indent: -"]'));
    };
    const frag = new DOMParser().parseFromString('<div id="_b">' + html + '</div>', 'text/html');
    const holder = frag.getElementById('_b');
    if (!holder) return;
    [...holder.childNodes].forEach(node => {
      const live = document.importNode(node, true);
      if (live.querySelectorAll) live.querySelectorAll('img').forEach(im => { if (!im.getAttribute('loading')) im.setAttribute('loading', 'lazy'); im.decoding = 'async'; });
      // #5: defer offscreen layout/paint for blocks past the first screenful.
      // The first ~15 appended blocks render eagerly (first paint stays filled);
      // later element blocks get .cv-defer so the browser skips their work until
      // they scroll near the viewport. Only ELEMENT nodes (not text/whitespace).
      if (live.nodeType === 1) {
        state._blockAppendCount = (state._blockAppendCount || 0) + 1;
        // NOT for a HANGING-INDENT block (Word headings / list paras carry
        // e.g. margin-left:70.9pt;text-indent:-70.9pt): content-visibility:auto
        // implies PAINT CONTAINMENT, which clips the first line where it hangs
        // left of the block's own box ("…SSION RESOURCE SETUP REQUEST"). Cheap
        // inline-style check, no layout; those blocks just render eagerly.
        if (state._blockAppendCount > 15 && !_hangs(live)) live.classList.add('cv-defer');
      }
      page.appendChild(live);
      // #1: rasterize inline/external SVG → PNG IN THE BROWSER, LAZILY (only
      // when the image nears the viewport — see rasterizeSvgsIn's observer), so
      // a long doc doesn't rasterize every SVG up front (that made the page slow).
      if (state.rasterizeSvg) {
        try { rasterizeSvgsIn(live); } catch (e) {}
      }
    });
  }

  // Progressive render of a PRE-RENDERED combined continuous HTML doc (3gpp_spec's
  // <stem>.htm). The doc is ALREADY final — we do NOT re-convert it (that mangles
  // it). But injecting a 30MB doc in one synchronous DOMParser+move stalls the
  // main thread + shows a blank screen until done. Instead we extract its doc CSS
  // + its top-level BLOCKS (every block inside each `.page docx-continuous-page`,
  // which the continuous writer emits newline-separated) and feed them through
  // appendStreamBlock IN BATCHES across animation frames — so the cover paints
  // first and the huge annexes stream in without freezing the UI. `assetRewrite`
  // (optional) maps a relative <stem>_files/ src → an absolute server URL.
  function streamRenderHtmlDoc(fullHtml, { assetRewrite = null, token = null } = {}) {
    // Parse once (unavoidable for a local file), then inject progressively.
    const doc = new DOMParser().parseFromString(fullHtml, 'text/html');
    // Doc CSS → _blockCss (appendStreamBlock injects it into the shadow on the
    // first block). Concatenate every <style> in <head> + body.
    let css = '';
    doc.querySelectorAll('style').forEach(s => { css += s.textContent + '\n'; });
    state._blockCss = css;
    // Collect top-level blocks from every continuous page section, in order.
    // Walk the PAGES (which live inside the spec-part sections) — not the
    // spec-parts themselves — so each block is collected exactly once.
    const pages = [...doc.querySelectorAll('.page.docx-continuous-page')];
    const blocks = [];
    if (pages.length) {
      pages.forEach(page => { [...page.children].forEach(b => blocks.push(b)); });
    } else {
      // Fallback: no continuous-page wrapper → take the body's top-level blocks,
      // unwrapping any frame/page containers we do find.
      const scope = doc.querySelector('section.spec-part') ? doc : doc.body;
      [...(scope.body ? scope.body.children : scope.children)].forEach(child => {
        const inner = child.querySelector && child.querySelector('.docx-continuous-page');
        if (inner) { [...inner.children].forEach(b => blocks.push(b)); }
        else { blocks.push(child); }
      });
    }
    if (!blocks.length) { blocks.push(...[...doc.body.children]); }
    // Rewrite relative asset srcs up front (cheap) so each block carries a
    // resolvable image URL before it's appended.
    if (assetRewrite) {
      blocks.forEach(b => {
        if (!b.querySelectorAll) return;
        b.querySelectorAll('img[src]').forEach(im => {
          const s = im.getAttribute('src') || '';
          if (/^(data:|https?:|blob:|\/)/i.test(s)) return;
          im.setAttribute('src', assetRewrite(s));
        });
      });
    }
    // Append in batches across frames. First batch (a screenful) is injected
    // immediately so first paint is instant; the rest stream in per frame.
    let i = 0;
    const FIRST = 20, BATCH = 40;
    function pump(limit) {
      if (token != null && token !== state.generation) return;   // superseded open
      const end = Math.min(blocks.length, i + limit);
      for (; i < end; i++) {
        try { appendStreamBlock(blocks[i].outerHTML || ''); } catch (e) { /* skip bad block */ }
      }
      // Refresh the chapter outline as headings stream in (throttled) so the
      // sidebar fills progressively instead of showing "No chapters" until the
      // whole ~20k-block doc finishes. renderOutlineList walks docRoot() (the
      // shadow), which is populated from the first block onward.
      try { renderOutlineList(); } catch (e) {}
      if (i < blocks.length) {
        requestAnimationFrame(() => pump(BATCH));
      } else {
        // Done — settle streaming state + final outline/details over the flow.
        state.streaming = false;
        try { renderOutlineList(); } catch (e) {}
        try { updateDetails(state.slideNumbers ? state.slideNumbers.length : null); } catch (e) {}
      }
    }
    pump(FIRST);
    return blocks.length;
  }

export { beginStreamRender, appendStreamPage, appendStreamBlock, streamRenderHtmlDoc, rasterizeSvgsIn };
