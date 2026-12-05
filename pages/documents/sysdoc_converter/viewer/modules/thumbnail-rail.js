import {state} from './state.js';
import {thumbsRail} from './document-state.js';
import {_makeRailThumb} from './thumbnail-rail/entry.js';
import {setFixedThumbHeight,_placeThumbsInOrder} from './thumbnail-rail/layout.js';
import {refreshThumbObserver} from './thumbnail-rail/render.js';
function populateThumbRail() {
    const rail = thumbsRail();
    if (!rail) return;
    // #26: a flowing/continuous Word (or .htm) doc has NO slide rail — the
    // Slides tab is hidden. Skip all thumbnail/snapshot scheduling for it so we
    // don't schedule wasted canvas raster work on a doc that never shows thumbs.
    if (state.docIsWord) {
      state.thumbObserver?.disconnect(); state.thumbObserver = null;
      return;
    }
    if (!state.slideNumbers.length) {
      state.thumbObserver?.disconnect(); state.thumbObserver = null;
      rail.replaceChildren();
      rail.innerHTML = '<p class="doc-hint" style="padding:8px">Open a document to see slides.</p>';
      return;
    }
    if (rail.querySelector('.doc-hint')) rail.replaceChildren();
    setFixedThumbHeight();
    const railWidth = (rail.clientWidth || 180) - 20;
    const frag = document.createDocumentFragment();
    state.slideNumbers.forEach(n => {
      if (rail.querySelector(`.thumb[data-slide="${n}"]`)) return;   // already present
      if (state.slideSeen.has(n)) frag.append(_makeRailThumb(null, n, railWidth));
    });
    if (frag.childNodes.length) { rail.append(frag); _placeThumbsInOrder(rail); }
    // (Re)bind the observer to the now-sized rail and (re)observe every thumb
    // that hasn't rendered yet, then render whatever is already on screen. This
    // is called on Slides-tab activation, so the rail finally has real height and
    // lazy rendering can work (during streaming the rail may be 0-height/hidden).
    refreshThumbObserver();
  }

function appendThumb(n) {
    const rail = thumbsRail();
    if (!rail) return;
    if (rail.querySelector('.doc-hint')) rail.replaceChildren();
    if (rail.querySelector(`.thumb[data-slide="${n}"]`)) return;
    if (!state.slideSeen.has(n)) return;
    setFixedThumbHeight();
    const railWidth = (rail.clientWidth || 180) - 20;
    rail.append(_makeRailThumb(null, n, railWidth));
    _placeThumbsInOrder(rail);
    refreshThumbObserver();
  }
export {populateThumbRail,appendThumb};
export {refreshThumbObserver,renderVisibleThumbs,resnapshotVisibleHiRes} from './thumbnail-rail/render.js';
export {setFixedThumbHeight} from './thumbnail-rail/layout.js';
