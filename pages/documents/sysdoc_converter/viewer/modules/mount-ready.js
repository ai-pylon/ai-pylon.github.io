import {mountShortcuts} from "./mount-ready/shortcuts.js";
import {mountNavigation} from "./mount-ready/navigation.js";
import {mountDrop} from "./mount-ready/drop.js";
import {state} from "./state.js";
import {_applySidetextLayout} from "./navigation.js";
import {_resumeViewerFileFromUrl} from "./files.js";
import {activateSlidesTab,el,status} from "./helpers.js";
import {applyFitPage,applyFitWidth} from "./zoom.js";
import {refreshSideText} from "./side-text.js";


import {mountUserIndicator} from "./shell-controls.js";
import {open} from "./open.js";
import {_displayBundleHtml} from "./bundle-read.js";
import {runSearch} from "./search.js";
import {jumpToChapter} from "./outline.js";
import {setFixedThumbHeight} from "./thumbnail-rail.js";
import {stop} from "./conversion.js";
import {updateDetails} from "./details.js";

let readyScope;

// The twins of a doc-to-md result (the self-contained .md, the rendered .htm, the original): one download button each,
// from the same anonymous op (kind = md | htm | original, n = which original). The server caps the size.
function _docToMdDownloads(root, id, downloads) {
  document.getElementById('doc-to-md-downloads')?.remove();
  if (!Array.isArray(downloads) || !downloads.length) return;
  const bar = document.createElement('div');
  bar.id = 'doc-to-md-downloads';
  bar.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:50;display:flex;gap:6px;flex-wrap:wrap;'
    + 'max-width:60vw;justify-content:flex-end;background:rgba(255,255,255,.92);padding:6px 8px;border:1px solid #ccc;border-radius:6px';
  for (const it of downloads) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '⬇ ' + it.name + (it.kind === 'original' ? ' (original)' : '');
    b.title = 'Download ' + it.name + (it.size ? ' (' + Math.max(1, Math.round(it.size / 1024)) + ' KB)' : '');
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await fetch(root + '/v1/apps/documents/sysdoc_converter/doc_to_md_view', {method: 'POST',
          credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({id, kind: it.kind, n: it.n || 0})}).then(x => x.json());
        const d = r && r.result && typeof r.result === 'object' ? r.result : r;
        if (!d || !d.ok || !d.content_b64) throw new Error((d && (d.error || d._error)) || 'no file');
        const bin = atob(d.content_b64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], {type: d.mime || 'application/octet-stream'}));
        const a = document.createElement('a');
        a.href = url; a.download = d.filename || it.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (err) {
        status('Download failed: ' + err.message);
      } finally { b.disabled = false; }
    });
    bar.appendChild(b);
  }
  document.body.appendChild(bar);
}
export function mountReady() {
      readyScope?.destroy();
      const scope=AppUI.services.lifecycle.createViewScope({host: el('output'), pagehide: false});readyScope=scope;
      const listen=(target,event,callback,options)=>target?scope.listen(target,event,callback,options):undefined;
      // Resume the URL-named file FIRST (before any other onReady work that
      // might throw) — independent of the Files tab, which is NOT the default
      // (Slides is), so the tree's own resume never fired on a fresh load and a
      // deep-linked docx stayed unopened.
      try { _resumeViewerFileFromUrl(); } catch (e) { /* best-effort */ }
      mountUserIndicator();   // legacy no-op: the shared account.js button (loaded by shell.js) now serves
      // Content is attached now — apply the Slides+Text layout if that mode was
      // restored (the render callback runs before #output is in the DOM, so the
      // container class must be (re)applied here).
      try { _applySidetextLayout(); if (state.viewMode === 'sidetext' && state.source) refreshSideText(); } catch (e) {}
      // The shell may finish attaching/laying out #app-content-body a tick after
      // onReady; re-apply on the next frame so a restored 'sidetext' mode reliably
      // gets the row layout (a single synchronous call sometimes runs too early).
      const layoutTimer=setTimeout(function () { try { _applySidetextLayout(); if (state.viewMode === 'sidetext' && state.source) refreshSideText(); } catch (e) {} }, 0);
      scope.add(()=>clearTimeout(layoutTimer));
      mountDrop(scope);
      listen(window,'pagehide', stop);
      listen(window,'resize', () => {
        if (state.fitWidth) applyFitWidth();
        else if (state.fitPage) applyFitPage();
        // Recompute the fixed thumbnail height for the (possibly changed) rail
        // width. Thumbnails are <img> (object-fit contain), so they scale within
        // the fixed box automatically — no per-thumb transform needed.
        setFixedThumbHeight();
      });
      updateDetails(null);
      mountNavigation(scope);
      mountShortcuts(scope);
      listen(document,'fullscreenchange', () => {
        const on = !!document.fullscreenElement;
        document.querySelectorAll('.ai-app-fs-toggle').forEach(b => b.setAttribute('aria-pressed', String(on)));
        // Re-fit the slide to the new pane size.
        if (state.fitPage) applyFitPage(); else if (state.fitWidth) applyFitWidth();
      });
      status('Ready to open a document.');
      const initialPath = new URLSearchParams(location.search).get('path');
      if (initialPath) {
        // FAST CHAPTER LOCATE: a ?find=<clause/text> deep-link (e.g. from the
        // 3GPP NRM "open in viewer" link) runs an in-document search once the
        // doc has rendered, scrolling to + highlighting the first match. open()
        // resolves after the conversion completes, so the search runs against
        // the live rendered DOM.
        const want = new URLSearchParams(location.search).get('find');
        Promise.resolve(open(null, initialPath)).then(function () {
          if (!want) return;
          try {
            // #25: for a flowing doc with a chapter index, try the O(1) anchor
            // jump first (no full-doc text scan). On a miss, fall back to the
            // in-document text search (also fills the Find box so matches
            // highlight + re-highlight as the doc streams).
            const si = el('search-input'); if (si) si.value = want;
            if (state.docIsWord) {
              // A big doc (e.g. TS 38.331, ~5 MB of text) keeps APPENDING its
              // later chapters for a long while after open() resolves, so a
              // heading deep in the doc isn't in the DOM yet. Retry the O(1)
              // jump as the render progresses (up to ~90 s), then fall back to
              // the text scan. The user taking over (scroll / click / key)
              // cancels it, so a late jump never yanks them away.
              let tries = 0, cancelled = false;
              const cancel = () => { cancelled = true; };
              ['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach(ev =>
                listen(window, ev, cancel, {once: true, passive: true}));
              const attempt = () => {
                if (!scope.current() || cancelled) return;
                if (jumpToChapter(want)) return;
                if (++tries < 120) { setTimeout(attempt, 750); return; }
                runSearch(want);
              };
              attempt();
              return;
            }
            runSearch(want);
          } catch (e) { /* best-effort locate */ }
        });
      }
      // Fleet hand-off: another app (e.g. file_storage) can open a stored file
      // here by linking with ?src=<download URL>&name=<filename>. Fetch those
      // bytes and feed them through the normal open(File) path. Platform-safe:
      // the platform page never passes ?src, so this is inert there.
      // a Teams doc-to-md result: ?doc_to_md=<24 hex id> -> the anonymous op doc_to_md_view (read on REMOTE) -> its
      // rendered document shown as a converted bundle (no conversion; works signed out on AppForge)
      const docToMd = new URLSearchParams(location.search).get('doc_to_md');
      if (docToMd && /^[0-9a-f]{24}$/.test(docToMd)) {
        status('Loading the doc-to-md result…');
        const root = location.pathname.split('/apps/documents/sysdoc_converter')[0];
        fetch(root + '/v1/apps/documents/sysdoc_converter/doc_to_md_view', {method: 'POST', credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: docToMd}), signal: scope.signal})
          .then(r => r.json())
          .then(r => {
            const d = r && r.result && typeof r.result === 'object' ? r.result : r;
            if (!d || !d.ok || !d.html) throw new Error((d && (d.error || d._error)) || 'no result');
            if (scope.current()) { _displayBundleHtml(d.name || 'document.md', d.html, state.generation, null); document.title = (d.name || 'doc-to-md') + ' - SysDoc Viewer'; _docToMdDownloads(root, docToMd, d.downloads); }
          })
          .catch(err => {if(scope.current()&&err.name!=='AbortError')status('Could not load the doc-to-md result: ' + err.message);});
      }
      const srcUrl = new URLSearchParams(location.search).get('src');
      if (srcUrl) {
        const srcName = new URLSearchParams(location.search).get('name')
          || (srcUrl.split('/').pop() || 'file').split('?')[0];
        status(`Fetching ${srcName} from the fleet…`);
        
        fetch(srcUrl,{signal:scope.signal}).then(r => { if (!r.ok) throw new Error('fetch ' + r.status); return r.blob(); })
          .then(blob => {if(scope.current()){open(new File([blob], srcName, {type: blob.type || 'application/octet-stream'}));activateSlidesTab();}})
          .catch(err => {if(scope.current()&&err.name!=='AbortError')status(`Could not load ${srcName}: ${err.message}`);});
      }
      scope.add(()=>document.body.classList.remove('drag-over'));
      listen(window,'pagehide',event=>{if(!event.persisted)scope.destroy();});
      return()=>scope.destroy();
    }
