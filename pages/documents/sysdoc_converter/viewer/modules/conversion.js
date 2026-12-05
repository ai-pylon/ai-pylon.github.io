import {cancelSnapshotWork} from './thumbnails/scheduling.js';
import {cancelServerPng} from './thumbnails/server.js';
import { state } from './state.js';
import { _pngUrl, _rasterCache, _snapQueue, _thumbLRU, thumbPng } from "./thumbnails.js";
import { _setDownloadUrl, artifact, busy, el, hideProgress, json, message, refreshDebugUpload, status } from "./helpers.js";
import { configureToolbar } from "./clipboard.js";
import { hiddenSlides, restoreDocState, thumbsRail } from "./document-state.js";
import { refreshSideText } from "./side-text.js";
import { renderDocument } from "./rendering.js";
import { renderFormats } from "./regions.js";
import { renderOutlineList } from "./outline.js";
import { renderVisibleThumbs } from "./thumbnail-rail.js";
import { reportWarnings, updateNotes } from "./annotations.js";
import { updateComments } from "./comments.js";
import { updateDetails } from "./details.js";
import { isFlowingHtml } from "./flowing.js";

function stop() {
    state.generation++;
    cancelSnapshotWork();
    cancelServerPng();
    if (state._searchRAF) { try { cancelAnimationFrame(state._searchRAF); } catch (e) {} state._searchRAF = 0; }
    state.upload?.abort(); state.upload = null;
    state.events?.close(); state.events = null;
    if (state.poller) { state.poller.stop(); state.poller = null; }
    if (state.job) fetch(`${state.base}/v1/jobs/${encodeURIComponent(state.job.job_id)}`, {method: 'DELETE'}).catch(() => {});
    state.job = null;
    hideProgress();
    busy(false);
    // If the "Slides + Text" split is active, refresh its text for the new doc.
    if (state.viewMode === 'sidetext') { try { refreshSideText(); } catch (e) {} }
  }
  function resetOutput() {
    cancelSnapshotWork();
    cancelServerPng();
    el('output').replaceChildren();
    reportWarnings([]);
    state.downloadReady = false;
    // Free the previous document's download object-URL (prevents blob leak).
    if (state.downloadUrl && state.downloadUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(state.downloadUrl); } catch (e) { /* best-effort */ }
    }
    state.downloadUrl = '';
    state._previewHtml = '';   // drop the retained converted HTML (can be multi-MB)
    state.lastUploadJobId = ''; state.lastUploadArtifact = ''; refreshDebugUpload();
    hideProgress();
    state.thumbObserver?.disconnect(); state.thumbObserver = null;
    thumbsRail()?.replaceChildren();
    if (state.keyHandler) { document.removeEventListener('keydown', state.keyHandler); state.keyHandler = null; }
    if (state.scrollHandler) { el('output')?.removeEventListener('scroll', state.scrollHandler); state.scrollHandler = null; }
    state.docFrame = null; state.docShadow = null; state.slideStyleEl = null; hiddenSlides.clear();
    state._cvStyleEl = null;
    state._docStateReady = false;
    state.streaming = false; state.streamStylesDone = false;
    state._blockStreamed = false; state._blockPage = null; state._blockCss = null;
    state._blockAppendCount = 0;
    state.slideNumbers = []; state.currentSlide = 0;
    state.slideSeen = new Set(); state.slideHeadHtml = '';
    state.slideTitles = new Map(); state.slideNotes = new Map(); state.pptxHidden = new Set(); state.slideComments = new Map();
    thumbPng.forEach(v => { if (v && v.url) URL.revokeObjectURL(v.url); });
    thumbPng.clear();
    _rasterCache.clear();
    // Reset server-PNG job state (cancel any in-flight PNG render).
    if (state._pngJob) { fetch(`${state.base}/v1/jobs/${encodeURIComponent(state._pngJob.job_id)}`, {method: 'DELETE'}).catch(() => {}); }
    state._pngJob = null; state._pngJobPromise = null; _pngUrl.clear(); _thumbLRU.length = 0;
    _snapQueue.length = 0; state._snapActive = 0;
    renderOutlineList(); updateNotes(); updateComments();
    state.searchMatches = []; state.searchIndex = -1;
    const count = el('search-count'); if (count) count.textContent = '';
    state.lastCapabilities = null;
    updateDetails(null);
    renderFormats();
    if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = ''; state.pageCount = 0;
  }
  async function finished(token, view, target) {
    if (token !== state.generation) return;
    if (!state.job) return;
    if (state.poller) { state.poller.stop(); state.poller = null; }
    state.events?.close(); state.events = null;
    const snapshot = await json(`${state.base}/v1/jobs/${encodeURIComponent(state.job.job_id)}`);
    if (token !== state.generation) return;
    if (snapshot.status === 'error') throw new Error(message(snapshot.error));
    if (snapshot.status === 'cancelled') { status('Conversion cancelled.'); busy(false); state.job = null; return; }
    const envelope = snapshot.result_envelope;
    reportWarnings([...(envelope?.warnings || []), ...(envelope?.errors || [])]);
    const extension = target.startsWith('md') ? 'md' : target;
    const names = snapshot.artifacts || [];
    const output = names.find(name => name === `output.${extension}`) || names.find(name => name.endsWith('.' + extension));
    if (!output) throw new Error(message(envelope?.errors?.[0] || 'No readable output was produced.'));
    state.lastUploadJobId = state.job.job_id; state.lastUploadArtifact = output;
    refreshDebugUpload();
    const url = artifact(output);
    // Record the chosen-format artifact so a saved bundle captures THIS format
    // (not just the HTML preview). text is filled below for text formats; binary
    // formats (pdf/pptx/png) carry only the url and are fetched at bundle time.
    state.lastConverted = { view, format: target, ext: extension, url, text: null };
    if (view === 'html') {
      // CONTINUOUS block-streamed Word: the document was built live from
      // block_rendered fragments — it's already complete in the shadow DOM, so
      // DON'T re-fetch/re-render the whole artifact (that would discard the
      // streamed DOM + lose scroll position). Just settle streaming state.
      if (state._blockStreamed) {
        state.streaming = false;
        restoreDocState();
        try { if (state.docIsWord) renderOutlineList(); } catch (e) {}
      } else if (state.streaming && state.slideNumbers.length) {
        const response = await fetch(url);
        if (response.ok) {
          const html = await response.text();
          if (token !== state.generation) return;
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const finalPages = doc.querySelectorAll('.page[data-page]').length;
          if (finalPages > state.slideNumbers.length) {
            // A gap — rebuild fully for correctness.
            doc.querySelectorAll('base').forEach(node => node.remove());
            const baseTag = doc.createElement('base'); baseTag.href = url; doc.head.prepend(baseTag);
            renderDocument(doc);
          }
        }
        state.streaming = false;
        renderVisibleThumbs();   // streaming settled — render any deferred thumbs
        restoreDocState();
      } else {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not read output: HTTP ${response.status}`);
        const html = await response.text();
        if (token !== state.generation) return;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('base').forEach(node => node.remove());
        const baseTag = doc.createElement('base'); baseTag.href = url; doc.head.prepend(baseTag);
        // EXTERNAL ASSETS for a workspace HTML opened by path (e.g. 3gpp_spec's
        // lean combined <stem>.htm + sibling <stem>_files/ folder): the doc
        // references images by a RELATIVE path (<stem>_files/<name>) that won't
        // resolve against the converted-artifact URL. Rewrite those relative
        // image srcs to the converter's /v1/original endpoint rooted at the
        // SOURCE file's folder, so each asset is served from the workspace
        // alongside the file. Only for a path-opened .htm/.html (not an upload,
        // which has no server-side sibling folder).
        const srcPath = String(state.source || '');
        const isPathHtml = /\.(html?|htm)$/i.test(srcPath) && !/^data:/.test(srcPath);
        if (isPathHtml) {
          const folder = srcPath.replace(/[\\/][^\\/]*$/, '');   // strip filename
          const sep = folder.indexOf('\\') >= 0 ? '\\' : '/';
          doc.querySelectorAll('img[src]').forEach(im => {
            const s = im.getAttribute('src') || '';
            if (/^(data:|https?:|blob:|\/)/i.test(s)) return;    // already absolute/inline
            // relative asset → serve from the source folder via /v1/original
            const abs = folder + sep + s.replace(/\//g, sep);
            im.setAttribute('src', `${state.base}/v1/original?path=${encodeURIComponent(abs)}&inline=1`);
          });
        }
        // CONTINUOUS (non-paginated) HTML — e.g. 3gpp_spec's COMBINED whole-spec
        // <prefix>.htm (cover + all parts rendered continuous + merged). The file
        // isn't a .docx so the filename-based isWord check in open() was false,
        // but its markup IS a flowing docx-continuous document. Detect it and
        // switch to flowing mode (no slide/page behavior, outline = headings,
        // scroll layout, no fit-zoom) so it reads as ONE document, not pages.
        if (!state.docIsWord && isFlowingHtml(html)) {
          state.docIsWord = true;
          state.viewMode = 'scroll';
          state.fitWidth = false; state.fitPage = false; state.zoom = 1;
          try { document.body.classList.add('sysdoc-word-doc'); } catch (e) {}
          const out = el('output'); if (out) out.classList.remove('single-view', 'split-view');
        }
        renderDocument(doc);
      }
    } else {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not read output: HTTP ${response.status}`);
      let text = await response.text();
      if (token !== state.generation) return;
      if (view === 'txt' && target === 'html') {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        doc.querySelectorAll('script, style, template, noscript').forEach(node => node.remove());
        doc.querySelectorAll('p, div, section, li, tr, h1, h2, h3, br').forEach(node => node.append('\n'));
        text = doc.body.textContent.replace(/\n[ \t]*\n[ \t]*\n/g, '\n\n').trim();
      }
      const pre = document.createElement('pre'); pre.textContent = text;
      el('output').replaceChildren(pre);
      configureToolbar(view === 'html' ? 'html' : view);
      state.downloadUrl = _setDownloadUrl(new Blob([text], {type: 'text/plain;charset=utf-8'}));
      if (state.lastConverted) state.lastConverted.text = text;  // bundle this exact artifact text
    }
    const dl = el('download');
    dl.href = state.downloadUrl || url;
    dl.download = el('filename').textContent.replace(/\.[^.]+$/, '') + '.' + view;
    state.downloadReady = true;
    hideProgress();
    status(envelope?.status === 'partial' ? 'Converted with issues. Review the warnings.' : view === 'txt' && target === 'html' ? 'Ready · plain text extracted from the HTML output.' : 'Ready · conversion complete.');
    busy(false); state.job = null;
  }
export { stop, resetOutput, finished };

