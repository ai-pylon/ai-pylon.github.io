import {state} from "../state.js";
import {_scheduleThumb} from "../thumbnails.js";
import {el} from "../helpers.js";
import {hiddenSlides,saveDocState,thumbsRail} from "../document-state.js";
import {docRoot} from "../document-safety.js";
import {refreshOutlineState} from "../outline.js";
import {updateComments} from "../comments.js";
import {updateNotes} from "../annotations.js";
import {updatePager} from './pager.js';
import {applyHidden} from './visibility.js';

function markCurrent(n) {
    if (n === state.currentSlide) return;
    state.currentSlide = n;
    const rail = thumbsRail();
    rail?.querySelectorAll('.thumb').forEach(node => {
      const isCur = Number(node.dataset.slide) === n;
      node.classList.toggle('is-current', isCur);
      node.setAttribute('aria-current', isCur ? 'true' : 'false');
      node.setAttribute('aria-selected', isCur ? 'true' : 'false');
    });
    if (rail) rail.setAttribute('aria-activedescendant', `thumb-${n}`);
    const active = rail?.querySelector('.thumb.is-current');
    if (active) { active.scrollIntoView({block: 'nearest'}); _scheduleThumb(active, true); }
    refreshOutlineState();
    updatePager();
    updateNotes();
    updateComments();
    saveDocState();
    { const live = el('sr-live'); if (live && state.slideNumbers.length) live.textContent = `Slide ${n} of ${state.slideNumbers.length}` + (state.slideTitles.get(n) ? `: ${state.slideTitles.get(n)}` : ''); }
    if (state.viewMode !== 'scroll') applyHidden();
  }

function detectCurrent() {
    const root = docRoot();
    if (!root) return;
    // FLOWING doc (continuous Word / combined spec): there is no meaningful
    // "current slide/page" — it's one scroll. The per-scroll markCurrent cascade
    // (outline-state walk + notes + comments + pager + doc-state save, plus the
    // getBoundingClientRect loop here) is pure waste on this path and was the
    // source of the per-frame forced-reflow / long-rAF violations on the big
    // 30MB combined doc. Skip it entirely for flowing docs.
    if (state.docIsWord) return;
    const scroller = el('output');
    const top0 = scroller ? scroller.getBoundingClientRect().top : 0;
    let best = state.slideNumbers[0] || 0;
    for (const n of state.slideNumbers) {
      if (hiddenSlides.has(n)) continue;
      const elx = root.querySelector(`#slide-${n}`);
      if (!elx) continue;
      const rect = elx.getBoundingClientRect();
      const rel = rect.top - top0;  // position relative to the scroll viewport
      if (rel <= 80 && rel > -rect.height) best = n;
    }
    markCurrent(best);
  }
export {markCurrent,detectCurrent};
