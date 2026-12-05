import {state} from "../state.js";
import {el} from "../helpers.js";
import {applyContentVisibility} from "../document-state.js";
import {applyFitPage,applyFitWidth,toggleFitWidth} from "../zoom.js";
import {docRoot} from "../document-safety.js";
import {refreshSideText} from "../side-text.js";
import {visibleSlides} from './movement.js';
import {applyHidden} from './visibility.js';

function _applySidetextLayout() {
    const on = (state.viewMode === 'sidetext');
    const stPane = el('viewer-sidetext');
    if (stPane) {
      stPane.hidden = !on;
      // Set the pane's own size inline (no CSS-class dependency).
      stPane.style.flex = on ? '1 1 40%' : '';
      stPane.style.minWidth = on ? '260px' : '';
    }
    const out = el('output');
    const host = out && out.parentElement;   // #viewer-split
    if (host) {
      host.classList.toggle('with-sidetext', on);
      // Drive the layout via INLINE styles too, so it can't be defeated by CSS
      // specificity or the shell resetting classes — the row flips reliably.
      host.style.display = 'flex';
      host.style.flexDirection = on ? 'row' : 'column';
      host.style.alignItems = on ? 'stretch' : '';
    }
    if (out) { out.style.flex = '1 1 auto'; out.style.minWidth = on ? '0' : ''; }
  }

function setViewMode(mode) {
    if (mode === state.viewMode) return;
    state.viewMode = mode;
    try { AppUI.utils.storage.set('sysdoc_viewer.view_mode', mode); } catch (e) { /* storage */ }
    const out = el('output');
    if (out) {
      out.classList.toggle('single-view', mode === 'single');
      out.classList.toggle('split-view', mode === 'split');
    }
    // "Slides + Text" (sidetext): show the text pane beside #output + mark the
    // content container so CSS lays them out side-by-side.
    _applySidetextLayout();
    if (mode === 'sidetext') { if (out) { out.classList.add('single-view'); out.classList.remove('split-view'); } refreshSideText(); }
    if (!state.currentSlide) state.currentSlide = visibleSlides()[0] || state.slideNumbers[0] || 0;
    applyHidden();
    applyContentVisibility();
    if (mode !== 'scroll') { const t = docRoot()?.querySelector(`#slide-${state.currentSlide}`); if (t) t.scrollIntoView({block: 'start'}); }
    syncModeToggles();
    // Split benefits from fit-width by default so both slides are visible.
    if (mode === 'split' && !state.fitPage && !state.fitWidth) toggleFitWidth();
    else if (state.fitPage) applyFitPage(); else if (state.fitWidth) applyFitWidth();
  }

function syncModeToggles() {
    document.querySelectorAll('.ai-app-mode-toggle').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.mode === state.viewMode)));
  }

function setSplitCount(n) {
    state.splitCount = Math.max(2, Math.min(4, n | 0));
    try { AppUI.utils.storage.set('sysdoc_viewer.split_count', String(state.splitCount)); } catch (e) { /* storage */ }
    if (state.viewMode !== 'split') setViewMode('split');
    else { applyHidden(); if (state.fitPage) applyFitPage(); else if (state.fitWidth) applyFitWidth(); else if (!state.fitWidth && !state.fitPage) toggleFitWidth(); }
  }
export {_applySidetextLayout,setViewMode,syncModeToggles,setSplitCount};
