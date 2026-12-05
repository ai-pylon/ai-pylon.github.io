import { state } from './state.js';
import { activateRightTab, el } from "./helpers.js";
import { docRoot } from "./document-safety.js";
import { gotoSlide, markCurrent } from "./navigation.js";

// --- Slide navigation + thumbnails (HTML view) --------------------------
  // The combined document renders in a single same-origin iframe (scripts stay
  // disabled via sandbox, so untrusted content still cannot execute). Same-origin
  // lets the parent scroll to a slide and toggle visibility. A lazy thumbnail
  // rail in the left sidebar mirrors each slide with a show/hide checkbox.
  
  
  const hiddenSlides = new Set();
  
  
  
  
  
     // slide numbers present (export re-derives HTML from the live shadow node)
        // shared <head> for standalone slide export
    // native page pixel size (for thumbnails)

        // highlighted match elements in the doc frame
  
  
          // scale the document to the content pane width
           // scale a whole page to fit within the pane
       // dark background inside the document frame

  function slideDoctype(doc) { return '<!doctype html>' + doc.documentElement.outerHTML; }
  function thumbsRail() { return el('thumbs'); }

  // --- Per-document view state (item 8) -----------------------------------
  // Remember the last-viewed slide per source so reopening a deck resumes where
  // you left off. Keyed by source path; view mode + zoom are already persisted
  // globally, so we only need the last slide here. Kept small (40 most-recent).
  const _DOC_STATE_KEY = 'sysdoc_viewer.doc_state';
  let _docStateSaveTimer = 0;
  let _pendingRestoreSlide = null;   // slide to resume to once the doc renders
  let _pendingRestoreTab = null;     // right-sidebar tab to restore once rendered
  let _pendingRestoreScroll = null;  // scroll offset (flowing docs) to resume to
     // last-activated right sidebar tab id
          // saves enabled only after restore is applied
  function _readDocState() {
    try { return JSON.parse(AppUIStorage.get(_DOC_STATE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  // Capture the persisted last-slide for `src` BEFORE rendering, so the initial
  // render's markCurrent(firstSlide) can't overwrite it. Called from open().
  function captureDocRestore(src) {
    _pendingRestoreSlide = null;
    _pendingRestoreTab = null;
    _pendingRestoreScroll = null;
    state._docStateReady = false;
    const st = src && _readDocState()[src];
    if (st && Number.isFinite(st.slide)) _pendingRestoreSlide = st.slide;
    if (st && Number.isFinite(st.scroll)) _pendingRestoreScroll = st.scroll;
    if (st && st.rightTab) _pendingRestoreTab = st.rightTab;
  }
  function saveDocState() {
    if (!state._docStateReady || !state.source) return;
    clearTimeout(_docStateSaveTimer);
    _docStateSaveTimer = setTimeout(() => {
      try {
        const all = _readDocState();
        const entry = { mode: state.viewMode, rightTab: state._activeRightTab, at: Date.now() };
        // FLOWING doc (continuous Word / combined spec): there is no "current
        // slide" — persist the SCROLL OFFSET of the reading pane so reopening
        // resumes the exact position. Paged decks persist the current slide.
        if (state.docIsWord) {
          const out = el('output');
          entry.scroll = out ? Math.round(out.scrollTop) : 0;
        } else {
          if (!state.currentSlide) return;
          entry.slide = state.currentSlide;
        }
        all[state.source] = entry;
        const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
        const trimmed = {};
        keys.slice(0, 40).forEach(k => { trimmed[k] = all[k]; });
        AppUIStorage.set(_DOC_STATE_KEY, JSON.stringify(trimmed));
      } catch (e) { /* storage unavailable / quota */ }
    }, 400);
  }
  // After a document renders, jump to the slide captured at open (if still in
  // range), then enable saves so subsequent navigation persists.
  function restoreDocState() {
    const target = _pendingRestoreSlide;
    const tab = _pendingRestoreTab;
    const scrollTo = _pendingRestoreScroll;
    // Restore the right-sidebar tab (if it isn't the default) once rendered.
    if (tab && tab !== 'details') {
      window.requestAnimationFrame(() => setTimeout(() => {
        const label = tab === 'notes' ? 'Notes' : tab === 'comments' ? 'Comments' : 'Details';
        activateRightTab(tab, label);
      }, 60));
    }
    // FLOWING doc: restore the SCROLL OFFSET + wire a scroll listener that
    // persists it (markCurrent/scroll-detection is gated off for flowing docs,
    // so saveDocState must be driven from the scroll here). Content-visibility
    // frames can shift geometry as they lay out, so apply on a couple of frames.
    if (state.docIsWord) {
      const out = el('output');
      // A ?find=<clause> deep-link open wants to jump to that clause, NOT to a
      // previously-saved scroll position — so skip scroll-restore when find= is
      // present (the find jump runs after open and should win).
      let _hasFind = false;
      try { _hasFind = new URLSearchParams(location.search).has('find'); } catch (e) {}
      if (out) {
        if (!_hasFind && Number.isFinite(scrollTo) && scrollTo > 0) {
          const apply = () => { out.scrollTop = scrollTo; };
          window.requestAnimationFrame(() => { apply(); setTimeout(apply, 120); setTimeout(apply, 400); });
        }
        if (state._docScrollHandler) out.removeEventListener('scroll', state._docScrollHandler);
        state._docScrollHandler = () => { saveDocState(); };
        out.addEventListener('scroll', state._docScrollHandler, { passive: true });
      }
      state._docStateReady = true;
      return;
    }
    if (target == null || !state.slideNumbers.length || !state.slideNumbers.includes(target)
        || target === (state.slideNumbers[0] || 0)) {
      state._docStateReady = true;
      return;
    }
    window.requestAnimationFrame(() => setTimeout(() => {
      if (state.slideNumbers.includes(target)) { gotoSlide(target); markCurrent(target); }
      state._docStateReady = true;
    }, 80));
  }

  // Off-screen page perf (item 25): let the browser skip rendering work for
  // pages not near the viewport via content-visibility:auto, with an intrinsic
  // size so scroll geometry stays correct. Only meaningful in continuous-scroll
  // mode (single/split hide other pages with display:none anyway). Applied via a
  // dedicated shadow <style> so it can be toggled with the view mode.
  
  function applyContentVisibility() {
    const root = docRoot();
    if (!root) return;
    if (!state._cvStyleEl) { state._cvStyleEl = document.createElement('style'); state._cvStyleEl.className = 'doc-cv-style'; root.appendChild(state._cvStyleEl); }
    if (state.viewMode === 'scroll' && state.slideNumbers.length > 12) {
      const w = state.slidePageW || 1280, h = state.slidePageH || 720;
      state._cvStyleEl.textContent = `.page{content-visibility:auto;contain-intrinsic-size:${w}px ${h}px}`;
    } else {
      state._cvStyleEl.textContent = '';   // small decks / single / split: no gating
    }
  }
export { hiddenSlides, thumbsRail, captureDocRestore, saveDocState, restoreDocState, applyContentVisibility };

