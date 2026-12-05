import { state } from './state.js';
import { _setDownloadUrl, artifact, busy, el, json, message, showProgress, status } from "./helpers.js";
import { appendStreamBlock, appendStreamPage, beginStreamRender } from "./streaming.js";
import { configureToolbar } from "./clipboard.js";
import { finished, stop } from "./conversion.js";
import { renderFormats } from "./regions.js";
import { runSearch } from "./search.js";
import { sanitizeDoc } from "./document-safety.js";

async function convert(token) {
    const view = el('view-format').value;
    if (state.uploadedText !== null && view === state.uploadedFormat) {
      const pre = document.createElement('pre'); pre.textContent = state.uploadedText;
      el('output').replaceChildren(pre);
      configureToolbar(view === 'html' ? 'html' : view);
      state.downloadUrl = _setDownloadUrl(new Blob([state.uploadedText], {type: 'text/plain;charset=utf-8'}));
      const dl = el('download'); dl.href = state.downloadUrl; dl.download = el('filename').textContent; state.downloadReady = true;
      status('Ready · original text.'); busy(false); return;
    }
    status('Checking converter capabilities…'); busy(true);
    const capabilities = await json(`${state.base}/v1/conversion/capabilities?input_path=${encodeURIComponent(state.source)}`);
    if (token !== state.generation) return;
    state.lastCapabilities = capabilities;
    renderFormats();
    const targets = capabilities.targets || [];
    // Reflect which View options this source actually supports. html/md/txt are
    // always offered (md falls back to md-plain, txt extracts from html); the
    // md-* variants are enabled only when the converter reports them available.
    const available = new Set(targets.filter(t => t.available).map(t => t.format));
    // The capabilities endpoint reports streaming/batch targets; some valid
    // routes (e.g. pptx -> md-marp) are convertible but not listed, so only
    // disable an option when the source explicitly reports it unavailable.
    const unsupported = new Set(targets.filter(t => !t.available).map(t => t.format));
    el('view-format').querySelectorAll('option').forEach(opt => {
      opt.disabled = unsupported.has(opt.value) && !available.has(opt.value);
    });
    let target = targets.find(item => item.format === view && item.available);
    if (!target && view === 'md') target = targets.find(item => item.format === 'md-plain' && item.available);
    // Plain text: prefer extracting from the (reliable) HTML render. Some source
    // routes expose a native txt target that yields an empty artifact, so only
    // fall back to it when HTML isn't available.
    if (view === 'txt') {
      target = targets.find(item => item.format === 'html' && item.available)
        || targets.find(item => item.format === 'txt' && item.available);
    }
    if (!target) {
      // md variants (md-marp, md-marp-css, md-gitlab) are convertible for many
      // sources but not always advertised by the capabilities endpoint; attempt
      // them as a non-streaming conversion rather than refusing outright.
      if (view.startsWith('md-') && !unsupported.has(view)) {
        target = {format: view, streaming: false, granularities: []};
      } else {
        const unavailable = targets.find(item => item.format === view);
        throw new Error(unavailable ? message(unavailable.availability_error || (unavailable.missing_dependencies || []).join(', ') || 'Required backend unavailable') : `${view.toUpperCase()} output is not supported for this file. Choose another view.`);
      }
    }
    const canStream = target.streaming && (target.granularities || []).includes('pages');
    const stream = (canStream && el('stream-mode').checked) ? 'pages' : 'none';
    // Word documents render CONTINUOUS (non-paginated) — send the intent
    // explicitly so it doesn't depend on the server sniffing the input path's
    // extension (an uploaded temp path or an odd name could defeat that).
    const _jobBody = {input_path: state.source, output_formats: [target.format], stream};
    if (state.docIsWord && (target.format === 'html' || target.format === 'htm')) _jobBody.continuous = true;
    if (state.showHidden) _jobBody.show_hidden = true;
    const created = await json(`${state.base}/v1/jobs`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(_jobBody),
    });
    if (token !== state.generation) { fetch(`${state.base}/v1/jobs/${encodeURIComponent(created.job_id)}`, {method: 'DELETE'}).catch(() => {}); return; }
    state.job = created;
    status('Converting…'); showProgress(0, 0);
    const fail = error => { if (token === state.generation) { stop(); status(`Could not convert: ${error.message}`); } };
    state.poller = AppUIPollRefresh.start(async () => {
      if (token !== state.generation || !state.job) return;
      try {
        const snap = await json(`${state.base}/v1/jobs/${encodeURIComponent(state.job.job_id)}`);
        if (token !== state.generation) return;
        if (['completed', 'error', 'cancelled'].includes(snap.status)) {
          await finished(token, view, target.format).catch(fail);
        }
      } catch (error) { /* transient; keep polling */ }
    }, 1500, {refreshOnVisible: true});
    const chunks = new Map();
    let totalPages = 0;
    const progress = () => {
      const total = totalPages ? `/${totalPages}` : '';
      status(`Converting · ${state.pageCount}${total} page${state.pageCount === 1 && !totalPages ? '' : 's'} ready…`);
      showProgress(state.pageCount, totalPages);
    };
    if (stream === 'none') {
      const bar = el('progress'); if (bar) { bar.hidden = false; bar.removeAttribute('value'); }
      return;
    }
    state.events = new EventSource(`${state.base}${state.job.events_url}`);
    state.events.addEventListener('document_started', event => {
      if (token !== state.generation) return;
      const data = JSON.parse(event.data);
      totalPages = data.total_pages || 0;
      // Stash the doc CSS for continuous block-streaming (blocks carry no CSS).
      if (data.css) state._blockCss = data.css;
      if (totalPages) { status(`Converting · 0/${totalPages} pages…`); showProgress(0, totalPages); }
    });
    state.events.addEventListener('markdown_chunk', event => {
      if (token !== state.generation || view !== 'md') return;
      const data = JSON.parse(event.data);
      chunks.set(data.chunk_id || String(chunks.size), data.markdown || '');
      let pre = el('output').querySelector('pre');
      if (!pre) { pre = document.createElement('pre'); el('output').replaceChildren(pre); }
      pre.textContent = Array.from(chunks.values()).join('\n\n');
    });
    // BLOCK-LEVEL streaming for CONTINUOUS Word docs: the doc is ONE page, so
    // page_completed only fires once at the end (no progressive render). Instead
    // consume block_rendered — each paragraph/heading/table/image arrives with
    // inline HTML and is appended to the continuous frame AS IT STREAMS, so the
    // document builds top-to-bottom (and the target chapter appears early).
    state.events.addEventListener('block_rendered', event => {
      if (token !== state.generation || view !== 'html' || !state.docIsWord) return;
      const data = JSON.parse(event.data);
      if (!data || typeof data.html !== 'string') return;
      try { appendStreamBlock(data.html, data.page_started_style || null); } catch (e) {}
      // #21: DEBOUNCE the in-stream re-search. A continuous docx streams ~1500
      // blocks; re-running the full O(matches) search on EVERY block is
      // quadratic. Coalesce to ONE run per animation frame so a long stream
      // re-highlights at most ~60×/s instead of per block.
      const q = el('search-input')?.value.trim();
      if (q && !state._searchRAF) {
        state._searchRAF = requestAnimationFrame(() => {
          state._searchRAF = 0;
          if (token !== state.generation) return;
          const q2 = el('search-input')?.value.trim();
          if (q2) { try { runSearch(q2); } catch (e) {} }
        });
      }
    });
    state.events.addEventListener('page_completed', event => {
      if (token !== state.generation) return;
      const data = JSON.parse(event.data); state.pageCount++;
      progress();
      // Block-streamed continuous Word: blocks were already appended live; the
      // page_completed carries the whole-page HTML, so DON'T re-inject (it would
      // duplicate). The final finished() reconciles the canonical output.
      if (view === 'html' && state.docIsWord && state._blockStreamed) return;
      // Progressive HTML render: fetch this page's on-demand artifact and inject
      // it into the live shadow DOM as it arrives (DOM-based, no iframe blob).
      if (view === 'html' && data.on_demand_artifact) {
        if (!state.streaming) beginStreamRender();
        const url = artifact(data.on_demand_artifact);
        fetch(url).then(r => r.ok ? r.text() : null).then(html => {
          if (html == null || token !== state.generation || !state.streaming) return;
          const pageDoc = new DOMParser().parseFromString(html, 'text/html');
          pageDoc.querySelectorAll('base').forEach(b => b.remove());
          const baseTag = pageDoc.createElement('base'); baseTag.href = url; pageDoc.head.prepend(baseTag);
          sanitizeDoc(pageDoc);
          appendStreamPage(pageDoc);
          const query = el('search-input')?.value.trim();
          if (query) runSearch(query);
        }).catch(() => { /* transient; the final render will fill any gaps */ });
      }
    });
    state.events.addEventListener('completed', () => finished(token, view, target.format).catch(fail));
    state.events.addEventListener('cancelled', () => { if (token === state.generation) { stop(); status('Conversion cancelled.'); } });
    state.events.addEventListener('error', async event => {
      if (token !== state.generation) return;
      if (event.data) { fail(new Error(message(JSON.parse(event.data)))); return; }
      try {
        const snapshot = await json(`${state.base}/v1/jobs/${encodeURIComponent(state.job.job_id)}`);
        if (token !== state.generation) return;
        if (['completed', 'error', 'cancelled'].includes(snapshot.status)) await finished(token, view, target.format);
        else status('Reconnecting to conversion progress…');
      } catch (error) { fail(error); }
    });
  }
export { convert };

