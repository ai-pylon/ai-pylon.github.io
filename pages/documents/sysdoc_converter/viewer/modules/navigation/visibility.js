import {state} from "../state.js";
import {status} from "../helpers.js";
import {hiddenSlides,thumbsRail} from "../document-state.js";
import {docRoot} from "../document-safety.js";
import {refreshOutlineState} from "../outline.js";
import {scheduleDetection} from './frames.js';
import {updatePager} from './pager.js';
import {visibleSlides} from './movement.js';

function applyHidden() {
    if (!state.slideStyleEl) return;
    let rules = [...hiddenSlides].map(n => `#slide-${n}{display:none!important}`).join('');
    if (state.viewMode !== 'scroll' && state.slideNumbers.length) {
      const visible = visibleSlides();
      const cur = state.currentSlide || visible[0] || state.slideNumbers[0];
      // Which slides to show: single = [cur]; split = a non-overlapping group of
      // `splitCount` visible slides aligned so groups tile the deck (page-by-N).
      let shown = [cur];
      if (state.viewMode === 'split') {
        const i = Math.max(0, visible.indexOf(cur));
        const start = Math.floor(i / state.splitCount) * state.splitCount;   // group start
        shown = visible.slice(start, start + state.splitCount);
        if (!shown.length) shown = [cur];
      }
      rules += state.slideNumbers.filter(n => !shown.includes(n))
        .map(n => `#slide-${n}{display:none!important}`).join('');
      if (state.viewMode === 'split' && shown.length >= 2) {
        // Slides in a centered, wrapping flex grid; each page is scaled (CSS zoom
        // via applyFit*) so the row fits the pane width. For 3-4 up they wrap.
        const perRow = shown.length <= 2 ? shown.length : (shown.length <= 4 ? 2 : 3);
        rules += `:host{display:flex!important;flex-wrap:wrap;flex-direction:row;gap:10px;align-items:center;align-content:center;justify-content:center}`;
        shown.forEach(n => { rules += `#slide-${n}{display:block!important;margin:0!important;flex:0 0 calc((100% - ${(perRow - 1) * 10}px) / ${perRow})}`; });
      } else {
        shown.forEach(n => { rules += `#slide-${n}{display:block!important;margin:0 auto!important}`; });
      }
    }
    state.slideStyleEl.textContent = rules;
    thumbsRail()?.querySelectorAll('.thumb').forEach(node => {
      const n = Number(node.dataset.slide);
      node.classList.toggle('is-hidden', hiddenSlides.has(n));
    });
    refreshOutlineState();
    updatePager();
    if (docRoot() && state.viewMode === 'scroll') scheduleDetection();
  }

function showAllSlides() {
    if (!hiddenSlides.size) { status('No hidden slides.'); return; }
    hiddenSlides.clear();
    thumbsRail()?.querySelectorAll('.thumb-toggle').forEach(cb => { cb.checked = true; });
    applyHidden();
    status('All slides shown.');
  }
export {applyHidden,showAllSlides};
