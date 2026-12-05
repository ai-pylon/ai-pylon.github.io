import {state} from "../state.js";
import {activateRightTab,announce} from "../helpers.js";
import {markCurrent} from './current.js';
import {gotoSlide} from './movement.js';

function _hasAnnotation(n, kind) {
    if (kind === 'note') return !!(state.slideNotes.get(n) || '').trim();
    return (state.slideComments.get(n) || []).length > 0;
  }

function jumpToAnnotated(kind, dir) {
    if (!state.slideNumbers.length) return null;
    const ordered = state.slideNumbers.slice().sort((a, b) => a - b);
    const cur = state.currentSlide || ordered[0];
    const idx = ordered.indexOf(cur);
    const len = ordered.length;
    for (let step = 1; step <= len; step++) {
      const j = ((idx + dir * step) % len + len) % len;
      const n = ordered[j];
      if (_hasAnnotation(n, kind)) {
        gotoSlide(n); markCurrent(n);
        activateRightTab(kind === 'note' ? 'notes' : 'comments',
                         kind === 'note' ? 'Notes' : 'Comments');
        announce(`Slide ${n}, ${kind === 'note' ? 'has notes' : 'has comments'}`);
        return n;
      }
    }
    announce(`No slides with ${kind === 'note' ? 'notes' : 'comments'}`);
    return null;
  }
export {_hasAnnotation,jumpToAnnotated};
