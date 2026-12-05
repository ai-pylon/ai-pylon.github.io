import { state } from './state.js';
import { el, json, status } from "./helpers.js";

// --- "Slides + Text" side pane: a SELF-CONTAINED converter fetch for the text
  // formats, independent of the main #output view/convert state (its own job +
  // generation token) so the existing slide/text views are never disturbed. ---
  let _sideText = '';          // last fetched text (for Export)
  let _sideExt = 'md';         // extension of the last fetched text
  let _sideGen = 0;            // token to supersede stale side fetches
  let _sideDebounce = null;    // debounce timer for rapid format switches
  // Debounced sidetext refresh: rapid format-dropdown changes shouldn't each
  // spawn a converter job. _sideGen already supersedes an in-flight fetch, but
  // debouncing avoids creating the superseded jobs at all. Immediate state
  // (format persistence) is handled by the caller; only the job is debounced.
  function refreshSideTextDebounced() {
    if (_sideDebounce) clearTimeout(_sideDebounce);
    _sideDebounce = setTimeout(function () { _sideDebounce = null; try { refreshSideText(); } catch (e) {} }, 250);
  }
  function _sideFormat() { const s = el('sidetext-format'); return (s && s.value) || 'md'; }
  function _setSideBody(html) { const b = el('sidetext-body'); if (b) b.innerHTML = html; }
  async function refreshSideText() {
    if (state.viewMode !== 'sidetext') return;        // only when the split is showing
    if (!state.source) { _setSideBody('<p class="doc-hint" style="padding:10px">Open a document to see its text here.</p>'); return; }
    const view = _sideFormat();
    const token = ++_sideGen;
    _setSideBody('<p class="doc-hint" style="padding:10px">Converting to ' + view + '…</p>');
    try {
      // Resolve a concrete target format (mirror convert()'s fallbacks lightly).
      let fmt = view;
      if (view === 'txt') fmt = 'txt';           // the converter extracts txt
      // Create a job for just this format.
      const created = await json(`${state.base}/v1/jobs`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({input_path: state.source, output_formats: [fmt], stream: 'none',
                              ...(state.showHidden ? {show_hidden: true} : {})}),
      });
      if (token !== _sideGen) { fetch(`${state.base}/v1/jobs/${encodeURIComponent(created.job_id)}`, {method: 'DELETE'}).catch(() => {}); return; }
      // Poll to completion (bounded) without touching the main `job`/poller.
      let snap = null;
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 1000));
        if (token !== _sideGen) return;
        snap = await json(`${state.base}/v1/jobs/${encodeURIComponent(created.job_id)}`);
        if (['completed', 'error', 'cancelled'].includes(snap.status)) break;
      }
      if (!snap || token !== _sideGen) return;
      if (snap.status !== 'completed') throw new Error((snap.error && (snap.error.message || snap.error)) || 'conversion did not complete');
      const ext = view.startsWith('md') ? 'md' : (view === 'json' ? 'json' : view === 'txt' ? 'txt' : view);
      const names = snap.artifacts || [];
      const outName = names.find(n => n === `output.${ext}`) || names.find(n => n.endsWith('.' + ext)) || names[0];
      if (!outName) throw new Error('no text artifact produced');
      const url = `${state.base}${snap.artifacts_url}${outName.split('/').map(encodeURIComponent).join('/')}`;
      const resp = await fetch(url);
      const text = resp.ok ? await resp.text() : '';
      if (token !== _sideGen) return;
      _sideText = text; _sideExt = ext;
      const pre = document.createElement('pre');
      pre.className = 'sidetext-pre';
      pre.textContent = text || '(empty)';
      _setSideBody(''); el('sidetext-body').appendChild(pre);
    } catch (e) {
      if (token !== _sideGen) return;
      _setSideBody('<p class="doc-hint" style="padding:10px;color:#b91c1c">Could not render text: ' + String(e && e.message || e).replace(/[<>&]/g, '') + '</p>');
    }
  }
  function exportSideText() {
    if (!_sideText) { status('Nothing to export — render the text first.'); return; }
    const mime = _sideExt === 'json' ? 'application/json' : _sideExt === 'md' ? 'text/markdown' : 'text/plain';
    const blob = new Blob([_sideText], {type: mime + ';charset=utf-8'});
    const base_name = (el('filename') && el('filename').textContent || 'document').replace(/\.[^.]+$/, '');
    AppUICore.downloadBlob(blob, base_name + '.' + _sideExt, { attach: true, revokeDelay: 4000 });
    status('Exported ' + base_name + '.' + _sideExt);
  }
export { refreshSideTextDebounced, refreshSideText, exportSideText };

