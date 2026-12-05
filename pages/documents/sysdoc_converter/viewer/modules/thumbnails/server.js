import {state} from "../state.js";
import {json,message} from "../helpers.js";

export const _pngUrl = new Map();

let activeScope;
export function cancelServerPng() {
  if (activeScope) {activeScope.destroy(); state._pngJobPromise = null;}
}
function wait(scope) {
  return new Promise(resolve => {
    const id = setTimeout(resolve, 1000);
    scope.add(() => {clearTimeout(id); resolve();});
  });
}
export function ensureServerPngJob() {
    if (state._pngJobPromise) return state._pngJobPromise;
    if (!state.source || !state.base) return Promise.resolve(null);
    activeScope?.destroy();
    const tok = state.generation, base = state.base, source = state.source;
    const scope = AppUI.services.lifecycle.createViewScope({host: document.getElementById('output'),
      isCurrent: () => tok === state.generation && source === state.source && base === state.base});
    activeScope = scope;
    scope.add(() => {if (activeScope === scope) activeScope = null;});
    const pending = (async () => {
      const created = await json(`${base}/v1/jobs`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        // render_scale<1 makes the server render THUMBNAIL-sized PNGs (perf #10)
        // instead of full-resolution, cutting render time + payload for the rail.
        // Extra request fields go under `options` per the daemon's /v1/jobs contract.
        body: JSON.stringify({input_path: source, output_formats: ['png'], stream: 'none', options: {render_scale: 0.5},
                              ...(state.showHidden ? {show_hidden: true} : {})}),
      });
      if (!scope.current()) { fetch(`${base}/v1/jobs/${encodeURIComponent(created.job_id)}`, {method: 'DELETE'}).catch(() => {}); return null; }
      state._pngJob = created;
      // Poll to completion (PNG rendering is not streamed here).
      for (let i = 0; i < 120; i++) {
        if (!scope.current()) return null;
        const snap = await json(`${base}/v1/jobs/${encodeURIComponent(created.job_id)}`, {signal: scope.signal});
        if (!scope.current()) return null;
        if (snap.status === 'completed') { _mapPngArtifacts(snap.artifacts || []); return state._pngJob; }
        if (snap.status === 'error' || snap.status === 'cancelled') throw new Error(message(snap.error || 'PNG render ' + snap.status));
        await wait(scope);
      }
      throw new Error('PNG render timed out');
    })().catch(err => {
      if (!scope.current()) return null;
      if (state._pngJobPromise === pending) state._pngJobPromise = null;
      throw err;
    }).then(result => {
      if (result === null && state._pngJobPromise === pending) state._pngJobPromise = null;
      return result;
    }).finally(() => scope.destroy());
    state._pngJobPromise = pending;
    return pending;
  }

export function _mapPngArtifacts(names) {
    if (!state._pngJob) return;
    _pngUrl.clear();
    names.forEach(name => {
      const m = /(?:^|\/)(\d+)\.png$/i.exec(name);
      if (!m) return;
      const n = Number(m[1]);
      const url = `${state.base}${state._pngJob.artifacts_url}${name.split('/').map(encodeURIComponent).join('/')}`;
      _pngUrl.set(n, url);
    });
  }

export async function serverPngUrl(n) {
    const generation = state.generation;
    await ensureServerPngJob();
    return generation === state.generation ? (_pngUrl.get(n) || null) : null;
  }
