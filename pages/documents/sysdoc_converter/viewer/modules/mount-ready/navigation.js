import {state} from "../state.js";
import {stepSlide} from "../navigation.js";

import {el} from "../helpers.js";

export function mountNavigation(scope) {
  const listen=(target,event,callback,options)=>target?scope.listen(target,event,callback,options):undefined;
      // Mouse-wheel navigation in one-by-one view: each wheel gesture steps one
      // slide (there is nothing to scroll — the single slide fills the pane).
      let _wheelLock = 0;
      listen(el('output'),'wheel', event => {
        if (state.viewMode === 'scroll' || !state.slideNumbers.length) return;   // scroll mode: default behaviour
        event.preventDefault();
        const now = Date.now();
        if (now - _wheelLock < 250) return;   // one step per gesture (debounced)
        if (Math.abs(event.deltaY) < 4 && Math.abs(event.deltaX) < 4) return;
        _wheelLock = now;
        stepSlide((event.deltaY || event.deltaX) > 0 ? 1 : -1);
      }, {passive: false});
      // On-canvas click navigation in single/split view: click the left third of
      // the pane to go back, the right third to advance (like a slideshow). The
      // middle third is left free for interacting with slide content / selection.
      listen(el('output'),'click', event => {
        if (state.viewMode === 'scroll' || !state.slideNumbers.length) return;
        if (window.getSelection && String(window.getSelection())) return;   // don't hijack text selection
        const pane = el('output'); const r = pane.getBoundingClientRect();
        const x = event.clientX - r.left, third = r.width / 3;
        if (x < third) stepSlide(-1);
        else if (x > r.width - third) stepSlide(1);
      });

}
