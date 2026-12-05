import { state } from "./state.js";
import { gotoSlide, jumpToAnnotated, markCurrent, setServerPng, setSplitCount, setViewMode, showAllSlides, stepSlide, visibleSlides } from "./navigation.js";
import { el, status } from "./helpers.js";
import { setZoom, toggleDarkPreview, toggleFitPage, toggleFitWidth } from "./zoom.js";
import { clearSearch, focusMatch } from "./search.js";
import { copyText } from "./clipboard.js";
import { exportCurrentSlide, printDocument } from "./print.js";
import { exportZip, saveBundleToStorage } from "./bundle-export.js";
import { openFindDialog, openGotoDialog } from "./dialogs.js";
import { toggleFullscreen } from "./shell-controls.js";
import { open } from "./open.js";
import { stop } from "./conversion.js";

export function onAction(menu, id) {
      const setView = v => { const sel = el('view-format'); if (sel) { sel.value = v; if (state.source) open(null, state.source); } };
      const actions = {
        open_file: () => el('file-input')?.click(),
        edit_document: () => { if (state.source) location.href = SysDocRuntime.url(/\.(docx|pptx)$/i.test(state.source) ? 'live' : 'md', state.source); },
        convert_again: () => { if (state.source) open(null, state.source); },
        cancel: () => { stop(); status('Conversion cancelled.'); },
        download: () => { const dl = el('download'); if (dl && state.downloadReady) dl.click(); },
        download_original: () => downloadOriginal(),
        download_zip: exportZip,
        save_bundle_storage: saveBundleToStorage,
        print: printDocument,
        export_slide: exportCurrentSlide,
        copy_text: copyText,
        view_html: () => setView('html'),
        view_md: () => setView('md'),
        view_md_marp: () => setView('md-marp'),
        view_md_marp_css: () => setView('md-marp-css'),
        view_md_gitlab: () => setView('md-gitlab'),
        view_txt: () => setView('txt'),
        zoom_in: () => setZoom(state.zoom + 0.1),
        zoom_out: () => setZoom(state.zoom - 0.1),
        zoom_reset: () => setZoom(1),
        fit_width: () => toggleFitWidth(),
        fit_page: () => toggleFitPage(),
        dark_preview: () => toggleDarkPreview(),
        single_view: () => setViewMode(state.viewMode === 'single' ? 'scroll' : 'single'),
        mode_scroll: () => setViewMode('scroll'),
        mode_single: () => setViewMode('single'),
        mode_split: () => setViewMode('split'),
        mode_sidetext: () => setViewMode('sidetext'),
        split_2: () => setSplitCount(2),
        split_3: () => setSplitCount(3),
        split_4: () => setSplitCount(4),
        show_all_slides: showAllSlides,
        server_png: () => setServerPng(!state.serverPng),
        fullscreen: toggleFullscreen,
        live_progress: () => { const cb = el('stream-mode'); if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); } },
        left: () => state.shell.toggleLeftSidebar(),
        right: () => state.shell.toggleRightSidebar(),
        go_prev: () => stepSlide(-1),
        go_next: () => stepSlide(1),
        go_first: () => { const v = visibleSlides(); if (v.length) { gotoSlide(v[0]); markCurrent(v[0]); } },
        go_last: () => { const v = visibleSlides(); if (v.length) { gotoSlide(v[v.length - 1]); markCurrent(v[v.length - 1]); } },
        go_to: openGotoDialog,
        go_next_comment: () => jumpToAnnotated('comment', 1),
        go_prev_comment: () => jumpToAnnotated('comment', -1),
        go_next_note: () => jumpToAnnotated('note', 1),
        go_prev_note: () => jumpToAnnotated('note', -1),
        find: openFindDialog,
        find_next: () => focusMatch(state.searchIndex + 1),
        find_prev: () => focusMatch(state.searchIndex - 1),
        find_clear: () => { if (el('search-input')) el('search-input').value = ''; clearSearch(); },
        shortcuts: () => {
          const rows = [
            ['Ctrl+O', 'Open file'], ['Ctrl+F', 'Find'], ['Ctrl+G', 'Go to page'],
            ['↑ / ↓', 'Previous / next page'], ['Home / End', 'First / last page'],
            ['+ / −', 'Zoom in / out'], ['0', 'Reset zoom'], ['F11', 'Fullscreen'],
            ['C / Shift+C', 'Next / previous comment'], ['N / Shift+N', 'Next / previous note'],
          ];
          const body = '<table style="font-size:12px;border-spacing:0 4px">' +
            rows.map(r => '<tr><td style="padding-right:16px;white-space:nowrap"><b>' + r[0] + '</b></td><td>' + r[1] + '</td></tr>').join('') +
            '</table>';
          if (typeof AppUIDialog !== 'undefined') AppUIDialog.show({ title: 'Keyboard shortcuts', body });
          else alert(rows.map(r => r[0] + ' — ' + r[1]).join('\n'));
        },
        about: () => {
          const body = '<p style="margin:0 0 8px">SysDoc Viewer — read and convert DOCX, PPTX, PDF, Markdown and images.</p>' +
            '<p style="margin:0">Drag a document anywhere, or use File → Open. Switch views, navigate pages, search, and save to fleet storage.</p>';
          if (typeof AppUIDialog !== 'undefined') AppUIDialog.show({ title: 'About SysDoc Viewer', body });
          else alert('SysDoc Viewer');
        },
      };
      (actions[id] || (() => {}))();
    }

// File menu → "Download original file": hand back the EXACT source document the
// viewer opened (not the converted output). Three sources, in priority order:
//   1. a local upload still held in memory (state.lastOpenedFile: a File) →
//      download its bytes directly, no server round-trip;
//   2. a fleet file_storage origin (state.storageOrigin.download_url) → fetch it;
//   3. a server-side path (state.source — a staged upload or a ?path= deep-link)
//      → GET {base}/v1/original?path=… which streams it as an attachment.
function _triggerDownload(blobOrUrl, filename) {
  if (blobOrUrl instanceof Blob) {
    return AppUICore.downloadBlob(blobOrUrl, filename, { attach: true, revokeDelay: 60000, rel: 'noopener' });
  }
  const a = document.createElement('a');
  a.href = blobOrUrl;
  if (filename) a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadOriginal() {
  try {
    // 1) Local upload held in memory — cheapest, works offline.
    const f = state.lastOpenedFile;
    if (f && typeof Blob !== 'undefined' && f instanceof Blob) {
      _triggerDownload(f, f.name || 'document');
      status('Downloading original file…');
      return;
    }
    // 2) Fleet file_storage provenance (saved/opened from storage).
    const origin = state.storageOrigin;
    if (origin && origin.download_url) {
      _triggerDownload(origin.download_url, origin.name ? String(origin.name).split(/[\\/]/).pop() : undefined);
      status('Downloading original file…');
      return;
    }
    // 3) Server-side path (staged upload or ?path= deep-link): stream it back
    //    as an attachment from the converter mount.
    const src = state.source;
    if (!src) { status('No original file to download.'); return; }
    const base = (state.base || '').replace(/\/$/, '');
    const url = `${base}/v1/original?path=${encodeURIComponent(src)}`;
    const name = String(src).split(/[\\/]/).pop() || 'document';
    status(`Downloading ${name}…`);
    const resp = await fetch(url);
    if (!resp.ok) {
      let msg = resp.status;
      try { const j = await resp.json(); if (j && j.error) msg = j.error; } catch (e) {}
      status(`Could not download original (${msg}).`);
      return;
    }
    const blob = await resp.blob();
    _triggerDownload(blob, name);
    status('Downloaded original file.');
  } catch (e) {
    status(`Could not download original: ${e.message || e}`);
  }
}
