import {railScope} from "./lifecycle.js";
import {state} from "../state.js";
import {_scheduleThumb,thumbPng} from "../thumbnails.js";

import {thumbsRail} from "../document-state.js";

const resources = new WeakMap();
function ownedResources(scope) {
  let owned = resources.get(scope);
  if (!owned) {
    owned = {observer: null, timer: null};
    resources.set(scope, owned);
    scope.add(() => {
      owned.observer?.disconnect();
      if (state.thumbObserver === owned.observer) state.thumbObserver = null;
      if (owned.timer !== null) clearTimeout(owned.timer);
    });
  }
  return owned;
}
function refreshThumbObserver() {
    const rail = thumbsRail();
    if (!rail) return;
    const scope = railScope();
    if (!scope?.current()) return;
    const owned = ownedResources(scope);
    if (state.thumbObserver) state.thumbObserver.disconnect();
    const observer = new IntersectionObserver(entries => {
      if (!scope.current() || owned.observer !== observer) return;
      entries.forEach(entry => {
        if (entry.isIntersecting && rail.contains(entry.target)) { _scheduleThumb(entry.target); observer.unobserve(entry.target); }
      });
    }, {root: rail, rootMargin: '400px'});
    state.thumbObserver = observer;
    owned.observer = observer;
    rail.querySelectorAll('.thumb').forEach(t => {
      if (t.querySelector('.thumb-preview')?.firstChild) return;   // already rendered
      state.thumbObserver.observe(t);
    });
    // Belt-and-suspenders: render thumbs already in/near the rail viewport now,
    // rather than waiting on the observer's async initial callback (which does
    // not fire while the rail has 0 height, e.g. before the Slides tab is shown).
    renderVisibleThumbs();
  }

function renderVisibleThumbs() {
    const rail = thumbsRail();
    if (!rail) return;
    const scope = railScope();
    if (!scope?.current()) return;
    const rh = rail.clientHeight;
    if (!rh) return;   // rail not laid out yet (tab hidden) — observer will catch it later
    const railTop = rail.scrollTop, railBottom = railTop + rh + 400;
    rail.querySelectorAll('.thumb').forEach(t => {
      if (t.querySelector('.thumb-preview')?.firstChild) return;
      const top = t.offsetTop, bottom = top + t.offsetHeight;
      if (bottom >= railTop - 400 && top <= railBottom) { _scheduleThumb(t); state.thumbObserver?.unobserve(t); }
    });
  }

function resnapshotVisibleHiRes() {
    const rail = thumbsRail();
    if (!rail) return;
    const scope = railScope();
    if (!scope?.current()) return;
    const railW = (rail.clientWidth || 200) - 20;
    if (railW <= 0) return;
    // Hi-res re-snapshot width: oversample the rail width for crisp text, but
    // CAP the device-pixel-ratio contribution so a retina display (DPR 2-3)
    // doesn't request a 3-4x raster (wasted CPU/memory — slideToPng caps at
    // 1280 anyway). Effective multiplier is at most 2 (DPR capped at 2) * 1.5.
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const want = Math.round(railW * dpr * 1.5);
    const owned = ownedResources(scope);
    if (owned.timer !== null) clearTimeout(owned.timer);
    owned.timer = setTimeout(() => {
      owned.timer = null;
      if (!scope.current()) return;
      const rh = rail.clientHeight; if (!rh) return;
      const railTop = rail.scrollTop, railBottom = railTop + rh + 200;
      rail.querySelectorAll('.thumb').forEach(t => {
        const top = t.offsetTop, bottom = top + t.offsetHeight;
        if (bottom < railTop - 200 || top > railBottom) return;   // off-screen
        const n = Number(t.dataset.slide);
        const cur = thumbPng.get(n);
        // Only re-snapshot if the new target is meaningfully larger than what we
        // captured (avoid churn on tiny drags / when already at full res).
        if (cur && cur.w && want > cur.w * 1.25) t._render?.(true, want);
      });
    }, 350);

  }
export {refreshThumbObserver,renderVisibleThumbs,resnapshotVisibleHiRes};
