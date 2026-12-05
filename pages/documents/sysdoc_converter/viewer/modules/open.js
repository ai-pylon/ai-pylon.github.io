import { state } from './state.js';
import { _displayBundleArtifact, _displayBundleHtml, _unzip } from "./bundle-read.js";
import { _primeFleetBases } from "./fleet.js";
import { activateSlidesTab, activateOutlineTab, busy, el, json, status } from "./helpers.js";
import { captureDocRestore } from "./document-state.js";
import { convert } from "./convert.js";
import { recordSessionFile } from "./files.js";
import { resetOutput, stop } from "./conversion.js";
import { renderDocument } from "./rendering.js";
import { updateDetails } from "./details.js";
import { updateStatusBar } from "./navigation.js";
import { resetAssistantDoc } from "./assistant.js";
import { isFlowingName, isHtmlName } from "./flowing.js";

async function open(file, path) {
    stop(); const token = state.generation;
    resetOutput(); busy(true);
    if (file || path !== state.source) { state.uploadedText = null; state.uploadedFormat = ''; state.lastConverted = null; try { resetAssistantDoc(); } catch (_e) { /* assistant not loaded */ } }
    if (file) state.source = '';
    try {
      // Dual-home API base: in a standalone AppForge container the app is served
      // at a same-origin per-app prefix (window.SYSDOC_BASE, set by index.html);
      // on-platform, resolve the converter daemon via AppUIDaemonPorts. Checking
      // SYSDOC_BASE first is backward-compatible (undefined on-platform).
      if (!window.SysDocRuntime?.platform && window.SYSDOC_BASE != null) {
        state.base = String(window.SYSDOC_BASE);
      } else {
        // Platform: the app's /v1/* is proxied through the web gateway at the
        // page path (manifest pylon.page_api) — browser-reachable. The raw
        // daemon port (AppUIDaemonPorts) is internal-only (ERR_CONNECTION_REFUSED
        // from the browser). Use the page base.
        state.base = (window.SysDocRuntime && window.SysDocRuntime.editor)
          ? window.SysDocRuntime.editor.replace(/\/$/, '')
          : '/pages/documents/sysdoc_editor';
      }
      if (token !== state.generation) return;
      if (!state.base && state.base !== '') throw new Error('Converter service is unavailable');
      state.base = state.base.replace(/\/$/, '');
      _primeFleetBases();   // resolve fleet app URLs via discovery (cached)
      if (file) {
        if (!file.size || file.size > 64 * 1024 * 1024) throw new Error('Choose a nonempty file no larger than 64 MiB.');
        // ZIP bundle: a converted-document bundle we (or Export ZIP) produced —
        // original + converted artifact. If it carries a converted document.html,
        // DISPLAY it directly (skip re-conversion). Non-bundle zips fall through.
        if (/\.zip$/i.test(file.name || '')) {
          try {
            var zbytes = new Uint8Array(await file.arrayBuffer());
            if (token !== state.generation) return;
            var entries = null;
            try { entries = await _unzip(zbytes); } catch (ue) { entries = null; }
            if (token !== state.generation) return;
            // Robust fallback: if _unzip yielded no usable entries, extract
            // method-0 (STORED) entries from the central directory — this cannot
            // throw for our store-only bundles and avoids any _unzip edge. Uses
            // the shared ZipUtil.unzipStored when present, else inline.
            if (!entries || !entries['metadata.json']) {
              try {
                var ie = null;
                if (typeof ZipUtil !== 'undefined' && ZipUtil.unzipStored) {
                  ie = ZipUtil.unzipStored(zbytes);
                } else {
                  var dv2 = new DataView(zbytes.buffer, zbytes.byteOffset, zbytes.byteLength);
                  var eo = -1;
                  for (var qi = zbytes.length - 22; qi >= 0; qi--) { if (dv2.getUint32(qi, true) === 0x06054b50) { eo = qi; break; } }
                  if (eo >= 0) {
                    var cnt = dv2.getUint16(eo + 10, true), cp = dv2.getUint32(eo + 16, true), dec2 = new TextDecoder();
                    ie = {};
                    for (var ei = 0; ei < cnt; ei++) {
                      if (dv2.getUint32(cp, true) !== 0x02014b50) break;
                      var m2 = dv2.getUint16(cp + 10, true), cs = dv2.getUint32(cp + 20, true), nl2 = dv2.getUint16(cp + 28, true),
                          xl2 = dv2.getUint16(cp + 30, true), cl2 = dv2.getUint16(cp + 32, true), lo = dv2.getUint32(cp + 42, true);
                      var nm2 = dec2.decode(zbytes.subarray(cp + 46, cp + 46 + nl2));
                      var ds2 = lo + 30 + dv2.getUint16(lo + 26, true) + dv2.getUint16(lo + 28, true);
                      if (m2 === 0) ie[nm2] = zbytes.subarray(ds2, ds2 + cs).slice();
                      cp += 46 + nl2 + xl2 + cl2;
                    }
                  }
                }
                if (ie && (ie['metadata.json'] || ie['document.html'])) entries = ie;
              } catch (ie2) { /* keep whatever _unzip returned */ }
            }
            var meta = null;
            if (entries && entries['metadata.json']) {
              try { meta = JSON.parse(new TextDecoder().decode(entries['metadata.json'])); } catch (e) { meta = null; }
            }
            // Pick the primary converted artifact by the bundle's declared
            // format (v2 bundles), with document.html as the viewable fallback.
            var primaryName = null, isBundle = meta && meta.kind === 'sysdoc.viewer.bundle';
            if (isBundle) {
              primaryName = (meta.converted || []).find(function (c) { return c !== 'document.html'; })
                || (meta.converted || [])[0] || null;
            }
            var htmlName = null;
            if (isBundle) {
              htmlName = (meta.converted || []).find(function (c) { return /\.html$/i.test(c); })
                || (entries['document.html'] ? 'document.html' : null);
            }
            if (!htmlName && entries) {
              htmlName = entries['document.html'] ? 'document.html'
                : Object.keys(entries).find(function (k) { return /(^|\/)document\.html$|(^|\/)output\.html$/i.test(k); });
            }
            // Primary artifact in the chosen format (pdf/pptx/md/png/…) — render
            // it by type; if we can't render it inline but have the HTML preview,
            // show that; the primary is always offered as a download.
            var fmt = (meta && meta.format) || 'html';
            if (isBundle && primaryName && primaryName !== htmlName && entries[primaryName]) {
              _displayBundleArtifact(file.name, fmt, primaryName, entries[primaryName],
                                     htmlName && entries[htmlName] ? entries[htmlName] : null, token, entries);
              busy(false);
              return;
            }
            if (htmlName && entries[htmlName]) {
              var html = new TextDecoder().decode(entries[htmlName]);
              _displayBundleHtml(file.name, html, token, entries);
              busy(false);
              return;   // shown the converted artifact; no conversion needed
            }
            // not our bundle → fall through to normal upload/convert
          } catch (zerr) {
            status('Not a readable ZIP bundle (' + (zerr.message || zerr) + '); converting as a file…');
          }
        }
        status(`Uploading ${file.name}…`);
        state.upload = new AbortController();
        const uploaded = await json(`${state.base}/v1/uploads?name=${encodeURIComponent(file.name)}`, {
          method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: file, signal: state.upload.signal,
        });
        if (token !== state.generation) return;
        state.source = uploaded.input_path; state.upload = null;
        // Fresh converter upload (/tmp). Remember the raw file so a report can
        // offer to save it to file_storage; clear any prior storage provenance
        // (openStorageFile re-sets storageOrigin after this open() resolves).
        state.lastOpenedFile = file; state.storageOrigin = null;
        const extension = file.name.split('.').pop().toLowerCase();
        if (['md', 'txt'].includes(extension)) {
          const text = await file.text();
          if (token !== state.generation) return;
          state.uploadedText = text; state.uploadedFormat = extension;
        }
      } else state.source = path;
      captureDocRestore(state.source);   // remember last-viewed slide before render clobbers it
      recordSessionFile(file?.name || state.source.split(/[\\/]/).pop(), state.source);
      el('filename').textContent = file?.name || state.source.split(/[\\/]/).pop();
      updateDetails(null);
      updateStatusBar();
      // WORD documents default to CONTINUOUS SCROLL (no pagination): a .docx is a
      // flowing document, not a slide deck, so the one-by-one / split "slide"
      // paging + the Slides thumbnail rail are the wrong model. Force scroll mode
      // (overriding any deck-oriented mode restored from storage), and the LEFT
      // sidebar shows CHAPTER NAVIGATION (the Outline) instead of page/slide
      // previews. Presentations (pptx) + PDFs keep the paged Slides behaviour.
      const srcName = String(file?.name || state.source || '');
      // #12: the flowing-doc decision lives in ONE predicate (flowing.js).
      const isHtmlDoc = isHtmlName(srcName);
      const flowing = isFlowingName(srcName);
      state.docIsWord = flowing;   // consumed by renderDocument for continuous flow
      // #1: for a FLOWING doc (a continuous Word doc OR the combined spec .htm,
      // both SVG-heavy — 3GPP EMF graphics render as inline SVG), rasterize those
      // inline vector SVGs to PNG IN THE BROWSER after render — cheaper to
      // repaint on scroll/zoom, and keeps the SERVER off GDI+/COM entirely.
      state.rasterizeSvg = flowing;
      const view = el('view-format')?.value || 'html';
      if (flowing) {
        // Force continuous scroll for THIS document WITHOUT persisting it as the
        // global default (don't clobber the user's deck preference): set the
        // state + the #output layout classes directly rather than via setViewMode
        // (which writes storage + is deck-oriented). The render pipeline reads
        // state.viewMode, so scroll mode is in effect before convert() renders.
        state.viewMode = 'scroll';
        // CLIP FIX (the real cause): a continuous Word doc is a FLOWING column
        // with NO fixed page width — it fits by WRAPPING at the pane width, not
        // by scaling. But fit-width/fit-page (restored from a prior DECK session)
        // compute a :host{zoom:…} from state.slidePageW (a stale slide width, or
        // the 1280 fallback), which scales the whole flowing doc wrong so its
        // left+right edges run off the pane and get clipped. Disable fit modes +
        // reset zoom to 1 for this document (NOT persisted — the user's deck
        // zoom/fit preference in storage is untouched).
        state.fitWidth = false; state.fitPage = false; state.zoom = 1;
        el('fit-width')?.setAttribute('aria-pressed', 'false');
        el('fit-page')?.setAttribute('aria-pressed', 'false');
        const out = el('output');
        if (out) { out.classList.remove('single-view', 'split-view'); }
        // Left sidebar = chapter navigation (Outline), not slide previews. Also
        // hide the Slides tab for a flowing document (no slides to preview).
        try { document.body.classList.add('sysdoc-word-doc'); } catch (e) {}
        activateOutlineTab();
      } else if (view === 'html') {
        try { document.body.classList.remove('sysdoc-word-doc'); } catch (e) {}
        // Show the Slides (thumbnails) tab for the opened deck, so thumbnails
        // render as pages stream in (the rail needs to be visible/sized).
        activateSlidesTab();
      }
      // PRE-RENDERED HTML FILE (path open): a .htm/.html opened BY PATH is
      // ALREADY the final rendered document (e.g. 3gpp_spec's combined whole-spec
      // <stem>.htm). Do NOT re-convert it (html->html REINTERPRETS the markup +
      // fails on a large pre-rendered doc). Fetch the bytes and render the doc's
      // OWN structure directly via renderDocument — which preserves its
      // .docx-page-frame/.page wrappers (so hanging-indent headings resolve
      // against the ORIGINAL page padding — no double-wrap left-clip) and builds
      // the chapter outline the same way every other doc does. Relative
      // <stem>_files/ image refs are rewritten to the /v1/original asset
      // endpoint. Only for a path open (an upload has no server-side siblings).
      if (!file && isHtmlDoc && view === 'html') {
        try {
          const fileUrl = `${state.base}/v1/original?path=${encodeURIComponent(state.source)}`;
          const resp = await fetch(fileUrl);
          if (token !== state.generation) return;
          if (resp.ok) {
            const html = await resp.text();
            if (token !== state.generation) return;
            const doc = new DOMParser().parseFromString(html, 'text/html');
            doc.querySelectorAll('base').forEach(n => n.remove());
            // Resolve relative sibling assets to the workspace folder via
            // /v1/original (served inline), so images show.
            const srcPath = String(state.source || '');
            const folder = srcPath.replace(/[\\/][^\\/]*$/, '');
            const sep = folder.indexOf('\\') >= 0 ? '\\' : '/';
            doc.querySelectorAll('img[src]').forEach(im => {
              const s = im.getAttribute('src') || '';
              if (/^(data:|https?:|blob:|\/)/i.test(s)) return;
              const abs = folder + sep + s.replace(/\//g, sep);
              im.setAttribute('src', `${state.base}/v1/original?path=${encodeURIComponent(abs)}&inline=1`);
            });
            renderDocument(doc);
            el('filename').textContent = state.source.split(/[\\/]/).pop();
            status('Opened (pre-rendered HTML).');
            busy(false);
            return;
          }
        } catch (e) { /* fall through to normal convert on any failure */ }
      }
      await convert(token);
    } catch (error) { if (token === state.generation) { busy(false); status(`Could not open: ${error.message}`); } }
  }
export { open };

