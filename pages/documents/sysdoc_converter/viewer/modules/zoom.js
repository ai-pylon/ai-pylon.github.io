import { state } from './state.js';
import { docRoot } from "./document-safety.js";
import { el } from "./helpers.js";
import { visibleSlides } from "./navigation.js";

// --- Zoom ---------------------------------------------------------------
  // Scale using the CSS `zoom` property INSIDE the (same-origin, Chromium/Edge)
  // frame rather than a transform on the iframe element. `zoom` reflows layout,
  // so the frame's own scrollbars stay accurate — a scaled-to-fit document shows
  // no spurious horizontal scrollbar (unlike transform, which keeps the original
  // box size and overflows its container).
  function applyZoom() {
    const root = docRoot();
    if (!root) return;
    let style = root.querySelector('style.doc-zoom-style');
    if (!style) { style = document.createElement('style'); style.className = 'doc-zoom-style'; root.appendChild(style); }
    style.textContent = state.zoom === 1 ? '' : `:host{zoom:${state.zoom}}`;
    const reset = el('zoom-reset');
    if (reset) reset.textContent = `${Math.round(state.zoom * 100)}%`;
  }
  function setZoom(value) {
    state.fitWidth = false;
    state.fitPage = false;
    el('fit-width')?.setAttribute('aria-pressed', 'false');
    el('fit-page')?.setAttribute('aria-pressed', 'false');
    try {
      AppUIStorage.set('sysdoc_viewer.fit_width', '0');
      AppUIStorage.set('sysdoc_viewer.fit_page', '0');
    } catch (e) { /* storage unavailable */ }
    state.zoom = Math.max(0.5, Math.min(3, Math.round(value * 100) / 100));
    try { AppUIStorage.set('sysdoc_viewer.zoom', String(state.zoom)); } catch (e) { /* storage unavailable */ }
    applyZoom();
  }

  // Fit the document to the width of the content pane (overrides manual zoom).
  function applyFitWidth() {
    const root = docRoot();
    if (!root || !state.fitWidth) return;
    // A continuous Word doc has NO fixed page width — it fits by WRAPPING at the
    // pane width, so a zoom-to-fit would scale it wrong (and clip both edges).
    // Treat fit-width as 100% (no scaling) for flowing docs.
    if (state.docIsWord) { state.zoom = 1; applyZoom(); return; }
    const paneWidth = (el('output')?.clientWidth || 0) - 24;
    // Use the deck's intrinsic page width (constant), not the live offsetWidth
    // which fluctuates during load — otherwise fit recomputes to slightly
    // different values and the slide visibly resizes.
    let docWidth = state.slidePageW || (root.querySelector('.page')?.offsetWidth) || 1280;
    if (state.viewMode === 'split' && visibleSlides().length > 1) {
      const cols = Math.min(state.splitCount, 2);   // 2-up single row; 3-4-up wrap to 2 cols
      docWidth = docWidth * cols + 10 * (cols - 1);
    }
    if (!docWidth || paneWidth <= 0) return;
    state.zoom = Math.max(0.3, Math.min(3, Math.round((paneWidth / docWidth) * 100) / 100));
    applyZoom();
  }
  function toggleFitWidth() {
    state.fitWidth = !state.fitWidth;
    if (state.fitWidth) { state.fitPage = false; el('fit-page')?.setAttribute('aria-pressed', 'false'); }
    try {
      AppUIStorage.set('sysdoc_viewer.fit_width', state.fitWidth ? '1' : '0');
      AppUIStorage.set('sysdoc_viewer.fit_page', state.fitPage ? '1' : '0');
    } catch (e) { /* storage unavailable */ }
    if (state.fitWidth) applyFitWidth(); else { state.zoom = 1; applyZoom(); }
  }

  // Fit a whole page (width and height) within the content pane, so an entire
  // slide is visible without scrolling. Overrides manual zoom and fit-width.
  function applyFitPage() {
    const root = docRoot();
    if (!root || !state.fitPage) return;
    // Flowing Word docs have no fixed page to fit — treat as 100% (see applyFitWidth).
    if (state.docIsWord) { state.zoom = 1; applyZoom(); return; }
    const pane = el('output');
    const paneW = (pane?.clientWidth || 0) - 24, paneH = (pane?.clientHeight || 0) - 24;
    // Use intrinsic page dimensions (constant) to avoid resize jitter during load.
    let docW = state.slidePageW || (root.querySelector('.page')?.offsetWidth) || 1280;
    let docH = state.slidePageH || (root.querySelector('.page')?.offsetHeight) || 720;
    if (state.viewMode === 'split' && visibleSlides().length > 1) {
      const cols = Math.min(state.splitCount, 2);
      const rows = Math.ceil(state.splitCount / cols);
      docW = docW * cols + 10 * (cols - 1);
      docH = docH * rows + 10 * (rows - 1);
    }
    if (!docW || !docH || paneW <= 0 || paneH <= 0) return;
    const scale = Math.min(paneW / docW, paneH / docH);
    state.zoom = Math.max(0.2, Math.min(3, Math.round(scale * 100) / 100));
    applyZoom();
  }
  function toggleFitPage() {
    state.fitPage = !state.fitPage;
    if (state.fitPage) { state.fitWidth = false; el('fit-width')?.setAttribute('aria-pressed', 'false'); }
    try {
      AppUIStorage.set('sysdoc_viewer.fit_page', state.fitPage ? '1' : '0');
      AppUIStorage.set('sysdoc_viewer.fit_width', state.fitWidth ? '1' : '0');
    } catch (e) { /* storage unavailable */ }
    if (state.fitPage) applyFitPage(); else { state.zoom = 1; applyZoom(); }
  }

  // Dark reading mode for the in-page document surface. Decks carry their own
  // designed backgrounds, so instead of inverting slide content we darken the
  // surround and gently dim the page surface, leaving slide colors intact.
  function applyDarkPreview() {
    const root = docRoot();
    if (!root) return;
    let style = root.querySelector('style.doc-dark-style');
    if (state.darkPreview) {
      if (!style) { style = document.createElement('style'); style.className = 'doc-dark-style'; root.appendChild(style); }
      style.textContent =
        `:host{background:#0f1420!important}`
        + `.page{box-shadow:0 2px 16px rgba(0,0,0,.6)!important;filter:brightness(.92)}`;
    } else if (style) {
      style.remove();
    }
  }
  function toggleDarkPreview() {
    state.darkPreview = !state.darkPreview;
    try { AppUIStorage.set('sysdoc_viewer.dark_preview', state.darkPreview ? '1' : '0'); } catch (e) { /* storage unavailable */ }
    applyDarkPreview();
  }
export { applyZoom, setZoom, applyFitWidth, toggleFitWidth, applyFitPage, toggleFitPage, applyDarkPreview, toggleDarkPreview };

