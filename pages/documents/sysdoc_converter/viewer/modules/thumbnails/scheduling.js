import {railScope} from '../thumbnail-rail/lifecycle.js';
import {state} from "../state.js";
import {renderVisibleThumbs} from "../thumbnail-rail.js";
import {slideToPng} from "../raster.js";

export let _railScrolling = false;

export let _railScrollTimer = 0;

let workScope;
function currentWork() {
  const parent = railScope();
  if (!parent?.current()) return null;
  if (workScope?.current()) return workScope;
  workScope?.destroy();
  const scope = AppUI.services.lifecycle.createViewScope({parent});
  scope.active = 0;
  workScope = scope;
  scope.add(() => {
    _railScrolling = false;
    clearTimeout(_railScrollTimer);
    _snapQueue.splice(0).forEach(job => job.resolve(null));
    if (workScope === scope) {workScope = null; state._snapActive = 0;}
  });
  return scope;
}
export function cancelSnapshotWork() {workScope?.destroy();}
export function _idle(fn) {
  const scope = currentWork();
  if (!scope) return;
  const run = () => {if (scope.current()) fn();};
  if (window.requestIdleCallback) {
    const id = window.requestIdleCallback(run, {timeout: 1200});
    scope.add(() => window.cancelIdleCallback(id));
  } else {
    const id = setTimeout(run, 1);
    scope.add(() => clearTimeout(id));
  }
}

export function _railSettled() {
    _railScrolling = false;
    renderVisibleThumbs();
  }

export function _onRailScroll() {
    const scope = currentWork();
    if (!scope) return;
    _railScrolling = true;
    clearTimeout(_railScrollTimer);
    _railScrollTimer = setTimeout(() => {if (scope.current()) _railSettled();}, 150);
  }

export function _snapAllowed(n) {
    if (!state.streaming) return true;
    const cur = state.currentSlide || state.slideNumbers[0] || 0;
    return Math.abs(n - cur) <= 2;   // current + 2 neighbors each side
  }

export function _scheduleThumb(thumb, priority) {
    if (!thumb || !thumb._render || !currentWork()) return;
    const n = Number(thumb.dataset.slide);
    if (!priority) {
      if (_railScrolling) return;          // wait for scroll-settle
      if (!_snapAllowed(n)) return;        // defer non-priority during streaming
    }
    if (priority) thumb._render();
    else _idle(() => { if (!_railScrolling && _snapAllowed(n)) thumb._render(); });
  }

export const _snapQueue = [];

export function queueSnapshot(n, opts) {
    const scope = currentWork();
    if (!scope) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      _snapQueue.push({ scope, n, opts: opts || {}, resolve, reject });
      _pumpSnapQueue();
    });
  }

export function _pumpSnapQueue() {
    const scope = currentWork();
    if (!scope) return;
    while (scope.active < 6 && _snapQueue.length) {
      const job = _snapQueue.shift();
      if (!job.scope.current()) {job.resolve(null); continue;}
      scope.active++; state._snapActive = scope.active;
      slideToPng(job.n, {...job.opts, isCurrent: () => scope.current()}).then(job.resolve, job.reject).finally(() => {
        scope.active--;
        if (scope.current()) {state._snapActive = scope.active; _pumpSnapQueue();}
      });
    }
  }
