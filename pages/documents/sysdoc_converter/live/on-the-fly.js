// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
/* SysDoc Live — ON-THE-FLY file handling.

   The Live editor is on-the-fly only (matching the Viewer): a document is
   brought in by DROPPING it on the page (or picking it), edited in a session,
   and the edited file is DOWNLOADED to the browser. There is no managed
   filesystem, no path to type, no "save back to disk" — file management lives
   in remote-ws + file/vfs, not here.

   Flow:
     drop/pick  -> upload bytes to the converter mount (/v1/uploads, same-origin)
                   -> returns a server temp input_path -> SDE.openFile(path)
                   (openFile already opens an editor session for that path)
     download   -> editor.download returns the edited document bytes (base64)
                   from a NON-destructive temp save -> Blob + <a download>.
*/
(function () {
  'use strict';

  function apiBase() {
    // The converter /v1 API is mounted same-origin at the app page base.
    var r = window.SysDocRuntime || {};
    var b = (r.apiBase != null ? r.apiBase : (r.base != null ? r.base : (window.SYSDOC_BASE || '')));
    return String(b || '').replace(/\/$/, '');
  }

  function status(msg) {
    try { if (SDE._shell && SDE._shell.setStatus) { SDE._shell.setStatus(msg); return; } } catch (e) { /* fall through */ }
    try { if (window.AppUI && AppUI.components && AppUI.components.Toast) { AppUI.components.Toast.info(msg); return; } } catch (e) { /* fall through */ }
  }

  // Upload a dropped/picked File to the converter and open an editor session on
  // the returned server temp path. No managed path is involved.
  SDE.openDroppedFile = async function (file) {
    if (!file) return;
    if (!file.size || file.size > 64 * 1024 * 1024) {
      status('Choose a nonempty file no larger than 64 MiB.');
      return;
    }
    var name = file.name || 'document';
    try {
      status('Uploading ' + name + '\u2026');
      var resp = await fetch(apiBase() + '/v1/uploads?name=' + encodeURIComponent(name), {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
      });
      var out = await resp.json();
      if (!resp.ok || !out.input_path) throw new Error(out.error || ('upload failed (' + resp.status + ')'));
      // openFile opens an editor session for this (temp) path. md/marp are
      // redirected by openFile to the markdown surface; docx/pptx open natively.
      await SDE.openFile(out.input_path);
    } catch (err) {
      status('Could not open: ' + (err.message || err));
    }
  };

  // Page-wide drag & drop (mirrors the viewer's handler). Scoped to the app
  // lifetime so listeners are cleaned up on teardown.
  SDE.mountFileDrop = function (lifetime) {
    var depth = 0;
    var on = function (target, event, cb) {
      target.addEventListener(event, cb);
      lifetime && lifetime.add && lifetime.add(function () { target.removeEventListener(event, cb); });
    };
    on(document, 'dragenter', function (e) { e.preventDefault(); depth++; document.body.classList.add('drag-over'); });
    on(document, 'dragover', function (e) { e.preventDefault(); });
    on(document, 'dragleave', function () { if (--depth <= 0) document.body.classList.remove('drag-over'); });
    on(document, 'drop', function (e) {
      e.preventDefault(); depth = 0; document.body.classList.remove('drag-over');
      var files = e.dataTransfer && e.dataTransfer.files;
      if (!files || files.length !== 1) { status('Drop one document at a time.'); return; }
      SDE.openDroppedFile(files[0]);
    });
  };

  // File menu "Open\u2026": a hidden file input, no path typing.
  SDE.openFilePicker = function () {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pptx,.ppt,.docx,.doc,.md,.marp,.markdown,.pdf,.html,.htm';
    input.style.display = 'none';
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      document.body.removeChild(input);
      if (f) SDE.openDroppedFile(f);
    });
    document.body.appendChild(input);
    input.click();
  };

  function triggerDownload(bytes, filename, mime) {
    AppUICore.downloadBlob(new Blob([bytes], { type: mime || 'application/octet-stream' }),
      filename || 'document', { attach: true, revokeDelay: 4000 });
  }

  var MIME = {
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pdf: 'application/pdf', html: 'text/html', htm: 'text/html',
    md: 'text/markdown', marp: 'text/markdown', txt: 'text/plain',
  };

  // Download the edited document. For a native session (docx/pptx/marp) the
  // edited bytes come from editor.download (a non-destructive temp save +
  // read-back). If there's no session yet, fall back to the format-export
  // wizard (convert the current source to a chosen format and download that).
  SDE.downloadEdited = async function () {
    var st = SDE.STATE || {};
    // A native docx/pptx session: flush pending run edits into the session, then
    // ask the backend for the edited bytes (non-destructive temp save).
    if (st.sessionId && (st.editorMode === 'docx' || st.editorMode === 'pptx' || st.editorMode === 'native')) {
      try {
        status('Preparing download\u2026');
        if (SDE._flushDocxEdits) { try { await SDE._flushDocxEdits(); } catch (e) { /* non-fatal */ } }
        if (SDE._flushPptxEdits) { try { await SDE._flushPptxEdits(); } catch (e) { /* non-fatal */ } }
        var res = await SDE.callTool('editor.download', { session_id: st.sessionId });
        if (!res || res.error || !res.content_b64) throw new Error((res && res.error) || 'download failed');
        var ext = (res.name || st.filename || 'document').split('.').pop().toLowerCase();
        triggerDownload(AppUIFileUtils.bytesFromBase64(res.content_b64), res.name || st.filename || 'document', MIME[ext]);
        status('Downloaded ' + (res.name || st.filename || 'document'));
        return;
      } catch (err) {
        status('Could not download: ' + (err.message || err));
        return;
      }
    }
    // Marp/md source session: download the current editor text directly.
    if (SDE._cm && typeof SDE._cm.getValue === 'function') {
      var text = SDE._cm.getValue();
      var fname = (st.filename || 'document.md');
      if (!/\.(md|marp|markdown|txt)$/i.test(fname)) fname = fname.replace(/\.[^.]+$/, '') + '.md';
      triggerDownload(new TextEncoder().encode(text), fname, 'text/markdown');
      status('Downloaded ' + fname);
      return;
    }
    // Nothing open / non-session: offer the format-conversion export instead.
    if (SDE.showExportWizard) SDE.showExportWizard();
    else status('Open a document first.');
  };
})();
