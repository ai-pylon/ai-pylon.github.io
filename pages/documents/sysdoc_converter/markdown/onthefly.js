/* Markdown surface — ON-THE-FLY file handling.

   Mirrors the Live editor's on-the-fly model (drag a file in, edit, download),
   but Markdown is plain text so it's simpler: a dropped/picked .md is read
   CLIENT-SIDE (no upload, no server path) and loaded as an in-memory source;
   "download" writes the editor text to a .md Blob; "export" converts the text
   to pptx/docx on the server (sysdoc_converter.convert_text) and downloads the
   returned bytes. No managed filesystem, no path to type.

   Exposes installers that editor.js mount() calls to attach methods onto ctx.
*/
(function (root) {
  'use strict';

  function apiBase() {
    var r = root.SysDocRuntime || {};
    return String((r.apiBase != null ? r.apiBase : (r.base != null ? r.base : (root.SYSDOC_BASE || ''))) || '')
      .replace(/\/$/, '');
  }

  function triggerDownload(bytes, filename, mime) {
    AppUICore.downloadBlob(new Blob([bytes], { type: mime || 'application/octet-stream' }),
      filename || 'document', { attach: true, revokeDelay: 4000 });
  }

  var OFFICE_MIME = {
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };

  // Attach on-the-fly behaviour onto a Markdown editor ctx.
  root.SysDocMarkdownOnTheFly = {
    install: function (ctx) {
      // Open a dropped/picked file. .docx/.pptx hand off to the Live editor
      // (native editing); .md/.marp/.txt are read client-side as text.
      ctx.openDroppedFile = async function (file) {
        if (!file) return;
        var name = file.name || 'document.md';
        if (/\.(docx?|pptx?)$/i.test(name)) {
          // Office doc: upload bytes so Live can open a session on a path.
          try {
            ctx.status('Uploading ' + name + '\u2026');
            var resp = await fetch(apiBase() + '/v1/uploads?name=' + encodeURIComponent(name), {
              method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
            });
            var out = await resp.json();
            if (!resp.ok || !out.input_path) throw new Error(out.error || 'upload failed');
            ctx.navigateEditor(root.SysDocRuntime.url('live', out.input_path), false);
          } catch (err) { ctx.notify('Could not open: ' + (err.message || err), 'error'); }
          return;
        }
        if (!file.size || file.size > 32 * 1024 * 1024) {
          ctx.notify('Choose a nonempty text file under 32 MiB.', 'error'); return;
        }
        try {
          var text = await file.text();
          // In-memory source: not a managed path. loadSource persists nothing
          // to disk; save/export go through the on-the-fly download helpers.
          ctx.loadSource(name, text, { kind: 'memory', name: name });
          ctx.notify('Opened ' + name, 'success');
        } catch (err) { ctx.notify('Could not read file: ' + (err.message || err), 'error'); }
      };

      ctx.openFilePicker = function () {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.md,.marp,.markdown,.txt,.docx,.doc,.pptx,.ppt';
        input.style.display = 'none';
        input.addEventListener('change', function () {
          var f = input.files && input.files[0];
          document.body.removeChild(input);
          if (f) ctx.openDroppedFile(f);
        });
        document.body.appendChild(input);
        input.click();
      };

      // Download the current Markdown text as a .md file.
      ctx.downloadMarkdown = function () {
        var text = ctx.editor ? ctx.editor.getValue() : '';
        var name = ctx.state && ctx.state.path ? String(ctx.state.path).split(/[\\/]/).pop() : 'document.md';
        if (!/\.(md|marp|markdown|txt)$/i.test(name)) name = name.replace(/\.[^.]+$/, '') + '.md';
        triggerDownload(new TextEncoder().encode(text), name, 'text/markdown');
        ctx.notify('Downloaded ' + name, 'success');
      };

      // Convert the current text to its frontmatter `output:` (pptx/docx) and
      // download the produced bytes — on-the-fly, no server path.
      ctx.downloadExport = async function () {
        var text = ctx.editor ? ctx.editor.getValue() : '';
        var meta = ctx.binding(text);
        var fmt = (meta.output || 'pptx').toLowerCase();
        if (!['pptx', 'docx'].includes(fmt)) { ctx.notify('Set output: pptx or output: docx in the frontmatter.', 'error'); return; }
        try {
          ctx.status('Exporting to ' + fmt.toUpperCase() + '\u2026');
          var res = await ctx.call('sysdoc_converter.convert_text', {
            text: text, input_format: meta.marp ? 'marp' : 'md', format: fmt, template: meta.template || undefined,
          });
          if (!res || !res.content_b64) throw new Error((res && res.error) || 'no document produced');
          var base = ctx.state && ctx.state.path ? String(ctx.state.path).split(/[\\/]/).pop() : 'document.md';
          var name = base.replace(/(?:\.marp)?\.(md|markdown|txt)$/i, '') + '.' + fmt;
          triggerDownload(AppUIFileUtils.bytesFromBase64(res.content_b64), name, OFFICE_MIME[fmt]);
          ctx.notify('Exported ' + name, 'success');
        } catch (err) { ctx.notify('Export failed: ' + (err.message || err), 'error'); }
      };

      // Page-wide document drop.
      ctx.mountMdDrop = function () {
        var depth = 0;
        var on = function (target, event, cb) {
          target.addEventListener(event, cb);
          ctx.scope && ctx.scope.add && ctx.scope.add(function () { target.removeEventListener(event, cb); });
        };
        on(document, 'dragenter', function (e) { e.preventDefault(); depth++; document.body.classList.add('drag-over'); });
        on(document, 'dragover', function (e) { e.preventDefault(); });
        on(document, 'dragleave', function () { if (--depth <= 0) document.body.classList.remove('drag-over'); });
        on(document, 'drop', function (e) {
          e.preventDefault(); depth = 0; document.body.classList.remove('drag-over');
          var files = e.dataTransfer && e.dataTransfer.files;
          if (!files || files.length !== 1) { ctx.notify('Drop one document at a time.', 'info'); return; }
          ctx.openDroppedFile(files[0]);
        });
      };
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
