import { state } from './state.js';
import { _layoutDocxHeaders, _substituteDocxFields } from "./docx-layout.js";
import { applyContentVisibility, hiddenSlides, restoreDocState } from "./document-state.js";
import { applyDarkPreview, applyFitPage, applyFitWidth, applyZoom, setZoom } from "./zoom.js";
import { applyHidden, gotoSlide, jumpToAnnotated, markCurrent, stepSlide, visibleSlides } from "./navigation.js";
import {scheduleDetection} from './navigation/frames.js';
import { configureToolbar } from "./clipboard.js";
import { el } from "./helpers.js";
import { populateThumbRail } from "./thumbnail-rail.js";
import { renderOutlineList, slideTitleFrom } from "./outline.js";
import { runSearch } from "./search.js";
import { sanitizeDoc, hydrateOnScroll } from "./document-safety.js";
import { rasterizeSvgsIn } from "./streaming.js";
import { updateDetails } from "./details.js";
import { updateNotes } from "./annotations.js";

function renderDocument(doc) {
    state.streaming = false; state.streamStylesDone = false;
    const pages = [...doc.querySelectorAll('.page[data-page]')];
    pages.forEach(page => { page.id = `slide-${page.getAttribute('data-page')}`; });
    const hideStyle = doc.createElement('style');
    hideStyle.id = 'viewer-slide-visibility';
    doc.head.append(hideStyle);
    const headHtml = doc.head.innerHTML;

    hiddenSlides.clear();
    state.thumbObserver?.disconnect();
    state.slideNumbers = pages.map(page => Number(page.getAttribute('data-page')));
    state.currentSlide = 0;
    state.slideHeadHtml = headHtml;
    // Native page pixel size (for correctly-proportioned thumbnails). Prefer the
    // <html data-converter> metadata, fall back to the first page's inline size.
    try {
      const meta = JSON.parse(doc.documentElement.getAttribute('data-converter') || '{}');
      state.slidePageW = Math.round(meta.page_width) || state.slidePageW;
      state.slidePageH = Math.round(meta.page_height) || state.slidePageH;
    } catch (e) { /* keep defaults */ }
    if (pages[0]) {
      const w = parseFloat(pages[0].style.width), h = parseFloat(pages[0].style.height);
      if (w > 0) state.slidePageW = Math.round(w);
      if (h > 0) state.slidePageH = Math.round(h);
    }
    state.slideSeen = new Set(pages.map(page => Number(page.getAttribute('data-page'))));
    state.pptxHidden = new Set(pages.filter(page => page.getAttribute('data-hidden') === '1')
      .map(page => Number(page.getAttribute('data-page'))));
    state.slideComments = new Map();
    pages.forEach(page => {
      const cj = page.getAttribute('data-comments');
      if (cj) { try { const arr = JSON.parse(cj); if (arr && arr.length) state.slideComments.set(Number(page.getAttribute('data-page')), arr); } catch (e) { /* malformed */ } }
    });
    state.slideTitles = new Map(pages.map(page => [Number(page.getAttribute('data-page')), slideTitleFrom(page)]));
    state.slideNotes = new Map(pages.map(page => {
      const n = Number(page.getAttribute('data-page'));
      const notes = (page.getAttribute('data-notes') || page.querySelector('.slide-notes')?.textContent || '').trim();
      return [n, notes];
    }));
    updateDetails(pages.length);
    renderOutlineList();
    updateNotes();

    // Render the converted document in a SHADOW ROOT on #doc-surface. Sanitize
    // first (strip scripts/handlers); the shadow root then isolates the deck's
    // styles natively so nothing leaks into the viewer chrome.
    sanitizeDoc(doc);
    const surface = document.createElement('div');
    surface.id = 'doc-surface';
    surface.className = 'doc-surface';
    const shadow = surface.attachShadow({mode: 'open'});
    state.docShadow = shadow;

    // The deck's own <style> blocks go into the shadow VERBATIM — the shadow
    // boundary scopes body/*/@media/.page rules to the document only.
    doc.querySelectorAll('style').forEach(s => {
      const st = document.createElement('style');
      st.textContent = s.textContent;
      shadow.appendChild(st);
    });
    // Neutralize a deck `body{background}` (there is no <body> inside a shadow
    // root) by mapping it onto the host, and give the host a light default so
    // the surface itself is never dark unless the deck's pages are.
    const hostStyle = document.createElement('style');
    hostStyle.textContent =
      ':host{display:block;background:#fff}'
      + 'mark[data-viewer-hit]{background:#fde68a;color:inherit}'
      + 'mark[data-viewer-current]{background:#f59e0b;outline:2px solid #b45309}';
    // Continuous (flowing) docs — e.g. the combined whole-spec <prefix>.htm:
    // clamp widths so a wide Word table can't stretch the whole column off-screen
    // (same guard as the block-stream path), and ensure the flowing page fills
    // its frame. Harmless for paged decks (selectors are docx-continuous-scoped).
    if (state.docIsWord) {
      hostStyle.textContent +=
        // #2: first-open cost of the ~30MB combined doc. The dominant drivers —
        // DOMParser + node-move — scale with NODE COUNT/bytes, which #14 (span
        // coalescing in the combine step) already cuts substantially, and the
        // content-visibility:auto on each page-frame below defers off-screen
        // layout so only the first screenful lays out on open. Those two
        // together bring first-open back into range without a streamed-injection
        // rewrite of renderDocument (kept as a future option if profiling on a
        // huge spec still shows a long first task).
        // padding !important OVERRIDES the per-page inline padding-left (the
        // continuous render emits e.g. padding-left:42.55pt, which is SMALLER
        // than Word hanging indents like margin-left:56.7pt;text-indent:-56.7pt
        // → the first line is pulled left of the page edge and CLIPPED). Force
        // ~72pt (96px) side padding so hanging indents always fit.
        '.page.docx-continuous-page{width:100% !important;max-width:100% !important;box-sizing:border-box;overflow-wrap:anywhere;padding-left:96px !important;padding-right:96px !important}'
        + '.docx-page-frame.docx-continuous{width:100%;max-width:900px;box-sizing:border-box;content-visibility:auto;contain-intrinsic-size:auto 1200px}'
        + '.page.docx-continuous-page table{max-width:100% !important;table-layout:fixed;word-break:break-word;overflow-wrap:anywhere}'
        + '.page.docx-continuous-page td,.page.docx-continuous-page th{overflow-wrap:anywhere;word-break:break-word}'
        // Transparent SVG diagrams (PlantUML NRM figures have white box fills
        // but a TRANSPARENT background) must sit on WHITE, not the page/theme
        // surface — else they look like white-on-black. White backing + size clamp.
        // #11 (evaluated): this reads correctly in DARK PREVIEW too — dark
        // preview darkens the SURROUND (:host) and dims the page ~8%, but the
        // .page surface itself stays WHITE, so a white-backed text SVG sits on a
        // white page in both modes. No themed frame is needed.
        + '.page.docx-continuous-page img{max-width:100%;height:auto;background:#fff}';
    }
    shadow.appendChild(hostStyle);

    // A dedicated style element for per-slide visibility toggling (inside shadow).
    state.slideStyleEl = document.createElement('style');
    state.slideStyleEl.className = 'doc-visibility-style';
    shadow.appendChild(state.slideStyleEl);

    // Move the sanitized body content into the shadow (drop <style>, kept above).
    const body = doc.body;
    if (body) {
      [...body.childNodes].forEach(node => {
        if (node.nodeType === 1 && node.tagName === 'STYLE') return;
        shadow.appendChild(document.importNode(node, true));
      });
    }
    // Off-screen images decode lazily in a long scroll (item 25).
    shadow.querySelectorAll('img').forEach(im => { if (!im.getAttribute('loading')) im.setAttribute('loading', 'lazy'); im.decoding = 'async'; });
    // #1: rasterize inline SVG → PNG IN THE BROWSER for a flowing doc (the
    // combined spec .htm is SVG-heavy — EMF graphics render as inline SVG). Runs
    // at idle over the shadow once content has real geometry; keeps the server
    // off GDI+/COM. Same path the streaming render uses, now shared here.
    if (state.rasterizeSvg) { try { rasterizeSvgsIn(shadow); } catch (e) {} }
    // Lazy decks (IMPROVEMENTS #11): hydrate each slide's deferred image
    // data-URIs from the dedup manifest as the slide scrolls into view, now that
    // the nodes live in the shadow root with real geometry.
    hydrateOnScroll(shadow);

    state.docFrame = surface;  // keep the variable name; now the shadow host element
    // The converter emits per-page PAGE/NUMPAGES field spans + a <script> that
    // fills them, but sanitizeDoc() strips that script (security). So substitute
    // the field values here (same approach as rehydrateDedup): set each
    // [data-field=PAGE] to its page's 1-based index and [data-field=NUMPAGES] to
    // the total page count. Without this the header shows the docx's cached
    // "1 (1)" on every page.
    _substituteDocxFields(shadow);
    // Run the ported header-layout pass after the browser has laid out the
    // shadow content (getBoundingClientRect needs real geometry) — the
    // converter's own layout <script> was stripped on inject.
    requestAnimationFrame(function () { _layoutDocxHeaders(shadow); });
    configureToolbar('html');
    el('output').replaceChildren(surface);
    el('output').classList.toggle('single-view', state.viewMode === 'single'); el('output').classList.toggle('split-view', state.viewMode === 'split');

    applyHidden();
    applyContentVisibility();
    applyZoom();
    if (state.fitWidth) applyFitWidth();
    else if (state.fitPage) applyFitPage();
    applyDarkPreview();
    // The scroll container is #output (the content-body scroller).
    const scroller = el('output');
    if (state.scrollHandler && scroller) scroller.removeEventListener('scroll', state.scrollHandler);
    state.scrollHandler = scheduleDetection;
    scroller?.addEventListener('scroll', state.scrollHandler, {passive: true});
    markCurrent(state.slideNumbers[0] || 0);
    {
      const query = el('search-input')?.value.trim();
      if (query) runSearch(query);
    }
    populateThumbRail();
    restoreDocState();
    // Word: the heading-based chapter outline needs the content in the shadow
    // DOM (it walks h1..h6), which only exists now — re-render it here. Also
    // refresh Details now that the shadow is populated (chapter count reads it).
    if (state.docIsWord) { try { renderOutlineList(); } catch (e) {} try { updateDetails(null); } catch (e) {} }

    if (state.keyHandler) document.removeEventListener('keydown', state.keyHandler);
    state.keyHandler = event => {
      if (!state.docFrame || event.defaultPrevented) return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      // FLOWING doc (continuous Word / combined spec): it's ONE scroll, not a
      // deck. PageUp/PageDown/Space/Arrows/Home/End must do NATIVE SCROLLING of
      // the reading pane, NOT jump between the synthetic page sections. So for a
      // flowing doc we DON'T intercept the scroll keys — only the zoom shortcuts.
      if (state.docIsWord) {
        if (event.key === '+' || event.key === '=') { setZoom(state.zoom + 0.1); event.preventDefault(); }
        else if (event.key === '-') { setZoom(state.zoom - 0.1); event.preventDefault(); }
        else if (event.key === '0') { setZoom(1); event.preventDefault(); }
        else if (event.key === 'c') { jumpToAnnotated('comment', 1); event.preventDefault(); }
        else if (event.key === 'C') { jumpToAnnotated('comment', -1); event.preventDefault(); }
        else if (event.key === 'n') { jumpToAnnotated('note', 1); event.preventDefault(); }
        else if (event.key === 'N') { jumpToAnnotated('note', -1); event.preventDefault(); }
        // Home/End/PageUp/PageDown/Space/Arrows fall through → browser scrolls.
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
export { renderDocument };
