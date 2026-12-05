import {state} from "../state.js";

import {thumbsRail} from "../document-state.js";

function setFixedThumbHeight() {
    const rail = thumbsRail();
    if (!rail) return;
    const w = (rail.clientWidth || 200) - 20;
    if (w <= 0) return;
    const pw = state.slidePageW || 1280, ph = state.slidePageH || 720;
    rail.style.setProperty('--thumb-h', Math.round(w * (ph / pw)) + 'px');
  }

function _placeThumbsInOrder(rail) {
    const thumbs = [...rail.querySelectorAll('.thumb')];
    let needsSort = false;
    for (let i = 1; i < thumbs.length; i++) {
      if (Number(thumbs[i].dataset.slide) < Number(thumbs[i - 1].dataset.slide)) { needsSort = true; break; }
    }
    if (!needsSort) return;
    thumbs.sort((a, b) => Number(a.dataset.slide) - Number(b.dataset.slide))
      .forEach(t => rail.appendChild(t));
  }
export {setFixedThumbHeight,_placeThumbsInOrder};
