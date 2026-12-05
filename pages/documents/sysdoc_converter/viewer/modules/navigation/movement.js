import {state} from "../state.js";
import {hiddenSlides} from "../document-state.js";
import {docRoot} from "../document-safety.js";
import {markCurrent} from './current.js';
import {applyHidden} from './visibility.js';

function visibleSlides() { return state.slideNumbers.filter(n => !hiddenSlides.has(n)); }

function stepSlide(delta) {
    const visible = visibleSlides();
    if (!visible.length) return;
    let idx = visible.indexOf(state.currentSlide);
    if (idx === -1) idx = 0;
    // In split view, step by the group size so pairs/groups don't overlap.
    const step = (state.viewMode === 'split' ? state.splitCount : 1) * (delta > 0 ? 1 : -1) * Math.max(1, Math.abs(delta));
    idx = Math.max(0, Math.min(visible.length - 1, idx + step));
    gotoSlide(visible[idx]);
    markCurrent(visible[idx]);
  }

function gotoSlide(n) {
    if (state.viewMode !== 'scroll') { markCurrent(n); applyHidden(); return; }
    const target = docRoot()?.querySelector(`#slide-${n}`);
    if (target) target.scrollIntoView({block: 'start'});
  }
export {visibleSlides,stepSlide,gotoSlide};
