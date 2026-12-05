import {thumbsRail} from "../document-state.js";

export const thumbPng = new Map();

export const _rasterCache = new Map();

export const _thumbLRU = [];

export let _thumbCap = 80;

export function _touchThumb(n) {
    const i = _thumbLRU.indexOf(n);
    if (i >= 0) _thumbLRU.splice(i, 1);
    _thumbLRU.push(n);
  }

export function _evictThumbs() {
    while (_thumbLRU.length > _thumbCap) {
      const n = _thumbLRU.shift();
      const entry = thumbPng.get(n);
      if (entry && entry.url) URL.revokeObjectURL(entry.url);
      thumbPng.delete(n);
      // Reset the thumb DOM so it shows the placeholder and re-renders on view.
      const t = thumbsRail()?.querySelector(`.thumb[data-slide="${n}"] .thumb-preview`);
      if (t && !_thumbInView(t.parentElement)) { t.replaceChildren(); delete t.dataset.done; }
    }
  }

export function _thumbInView(thumb) {
    const rail = thumbsRail();
    if (!rail || !thumb) return false;
    const rt = rail.scrollTop, rb = rt + rail.clientHeight;
    const tp = thumb.offsetTop, tb = tp + thumb.offsetHeight;
    return tb >= rt - 200 && tp <= rb + 200;
  }
