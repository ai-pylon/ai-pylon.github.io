// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.

// Let the server close a session this page no longer uses (another file opened, or the page goes away). The server
// counts the pages per session, so a second tab on the same file keeps its session. On unload a beacon is the only
// request the browser still sends - it goes straight to the op (the fetch shim does not see beacons).
SDE._releaseSession = function(sessionId, { unloading = false } = {}) {
  if (!sessionId) return;
  const body = { session_id: sessionId, confirm: true };
  const compat = window.__SYSDOC_COMPAT;
  if (unloading && navigator.sendBeacon) {
    const url = compat ? compat.dispatch + 'editor_close' : (window.SysDocRuntime?.base || '') + '/api/editor/close';
    navigator.sendBeacon(url, new Blob([JSON.stringify(body)], { type: 'application/json' }));
    return;
  }
  SDE.callTool('editor.close', body).catch(() => {});
};
if (!SDE._releaseOnUnload) {
  SDE._releaseOnUnload = true;
  window.addEventListener('pagehide', () => SDE._releaseSession(SDE.STATE.sessionId, { unloading: true }));
}
SDE.openFile = async function(path) {
  if (SDE.STATE.dirty) {
    await SDE.save();
    if (SDE.STATE.dirty) return;
  }
  if (/\.(md|marp)$/i.test(path)) {
    location.href = SysDocRuntime.url('md', path);
    return;
  }
  document.getElementById('sde-start')?.remove();
  path = path.replace(/\\/g, '/');
  // Capture the outgoing document before STATE.currentPath switches. The
  // scroll listener normally keeps this current, but this also covers an
  // immediate file selection after the user finishes scrolling.
  const outgoingPreview = document.getElementById('preview-container');
  const outgoingLiveEditor = SDE._liveEditRoot?.querySelector?.('.sde-native-editor');
  SDE._savePreviewPosition?.(SDE.STATE.currentPath || outgoingPreview?.dataset.sdePreviewPositionPath);
  // Live edit has an independent paper scroller. Save it last because it is
  // the surface the user was actually viewing while this mode is active.
  if (outgoingLiveEditor) {
    SDE._savePreviewPosition?.(
      SDE.STATE.currentPath || outgoingLiveEditor.dataset.sdePreviewPositionPath,
      outgoingLiveEditor,
    );
  }
  // A debounced scroll event from the old document can otherwise run while
  // editor.open is awaiting the new session and write its position under the
  // new path. The next successful preview mount attaches its own path again.
  clearTimeout(SDE._previewPositionSaveTimer);
  SDE._previewPositionSaveTimer = null;
  if (outgoingPreview) delete outgoingPreview.dataset.sdePreviewPositionPath;
  if (outgoingLiveEditor) delete outgoingLiveEditor.dataset.sdePreviewPositionPath;
  const generation = ++SDE._openGeneration;
  SDE._docxHiddenRunCount = null;
  // A source editor instance belongs to one file. Tear it down before the
  // new session mounts so a generated DOCX Marp view cannot overlap the next
  // document's editable source instance.
  SDE._destroyCodeEditor?.();
  clearTimeout(SDE._pptxEditTimer);
  SDE._pendingPptxEdits?.clear?.();
  SDE.STATE.editorMode = 'native';
  SDE.STATE.draftPath = '';
  SDE.STATE.draftSaved = false;
  // Try editor daemon first, fall back to direct file load
  const result = await SDE.callTool('editor.open', { path });
  if (generation !== SDE._openGeneration) return;
  if (result && !result.error && result.session_id) {
    const previous = SDE.STATE.sessionId;
    SDE.STATE.sessionId = result.session_id;
    if (previous) SDE._releaseSession(previous);      // the same file again: balances the server's page count
    SDE.STATE.format = result.format;
    SDE.STATE.filename = result.filename;
    SDE.STATE.slideCount = result.slides;
  } else {
    window.AppUINotifications?.show(result?.error || result?._error || 'Start the SysDoc editor service to edit Office files.', 'error');
    return;
  }
  SDE.STATE.currentPath = path;
  SDE.STATE.currentSlide = SDE._getPreviewPosition?.(path)?.page || 1;
  SDE.STATE.dirty = false;

  // A deep-link can point to a file outside the persisted workspace root
  // (for example an isolated temp DOCX).  Show that file and its siblings in
  // the Files tab instead of leaving the tree on an unrelated folder.
  // Root discovery is intentionally non-blocking.  A file-tree request may
  // be slow for removable/network folders; it must never delay the editor
  // itself from becoming usable.
  SDE._adoptTreeRootForPath?.(path);
  SDE._refreshPreviewJson?.();
  SDE.selectEditorTab?.(['docx', 'pptx'].includes(SDE.STATE.format) ? 'visual' : 'marp', { persist: false });

  if (SDE._shell) {
    SDE._shell.setTitle(SDE.STATE.filename + ' — SysDoc Editor');
  }

  // Load content into editor
  if (/\.(md|marp\.md)$/i.test(path) || SDE.STATE.format === 'marp' || SDE.STATE.format === 'md') {
    await SDE.loadTextContent(path, generation);
    if (generation !== SDE._openGeneration) return;
  } else {
    // DOCX has a native run editor backed by the open document session.
    // Other binary inputs remain editable Markdown drafts.
    const nativeDocx = SDE.STATE.format === 'docx' && SDE.STATE.sessionId;
    const nativePptx = SDE.STATE.format === 'pptx' && SDE.STATE.sessionId;
    if (nativeDocx) {
      SDE.STATE.editorMode = 'docx';
      const liveDocx = Boolean(SDE.isLiveEditMode?.());
      // Mount the editable source first.  Rendering a large DOCX preview can
      // be expensive, and previously left the source pane blank until the
      // preview finished (or failed).  The preview is independent of the
      // editable OOXML run data, so load it afterwards.
      // Live edit owns a separate native paper surface and asks for the same
      // complete preview itself.  Avoid rendering the full document once in
      // the hidden split pane and immediately again in Live edit; apart from
      // wasting time, the duplicate render could queue behind a long DOCX
      // conversion and make the live surface look as though it never mounted.
      if (!liveDocx) {
        await SDE._loadNativeDocxEditor(generation);
        if (generation !== SDE._openGeneration) return;
        await SDE.loadPreview(-1, {generation, sessionId: SDE.STATE.sessionId});
        if (generation !== SDE._openGeneration) return;
      }
    } else if (nativePptx) {
      SDE.STATE.editorMode = 'pptx';
      // Mount the editable slide canvas before rendering the full deck. The
      // canvas gets its text and geometry directly from the open PPTX model.
      await SDE._loadNativePptxEditor(generation);
      if (generation !== SDE._openGeneration) return;
      await SDE.loadPreview(-1, {generation, sessionId: SDE.STATE.sessionId});
      if (generation !== SDE._openGeneration) return;
    } else if (SDE.STATE.sessionId) {
      // Opening an Office document should show its complete rendered deck,
      // not the zero-based slide index 1 (which is page 2 only).
      SDE.loadPreview(-1, {generation, sessionId: SDE.STATE.sessionId});
    } else {
      const r = await SDE.callTool('sysdoc_converter.convert', { input: path, format: 'html' });
      if (generation !== SDE._openGeneration) return;
      const container = document.getElementById('preview-container');
      if (container) {
        if (r && r.html) {
          container.innerHTML = r.html;
        } else if (r && (r.file || r.ok)) {
          // Converter returned a file path — fetch the HTML
          const htmlPath = (r.file || '').replace(/\\/g, '/');
          if (htmlPath) {
            try {
              const dataIdx = htmlPath.indexOf('/data/');
              const url = dataIdx >= 0 ? htmlPath.substring(dataIdx) : '/data/' + htmlPath;
              // Base URL for rewriting relative image/resource paths
              const baseUrl = url.replace(/\/[^/]+$/, '/');
              const resp = await fetch(url);
              if (generation !== SDE._openGeneration) return;
              if (resp.ok) {
                let html = await resp.text();
                const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
                const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
                let content = (styleMatch ? styleMatch.join('\n') + '\n' : '') + (bodyMatch ? bodyMatch[1] : html);
                // Rewrite relative image/resource paths to absolute
                content = SDE._rewriteRelativePaths(content, baseUrl);
                container.innerHTML = content;
                const pages = container.querySelectorAll('.page, .slide, section');
                SDE.STATE.slideCount = pages.length || 1;
                SDE._updatePreviewFields(container);
              } else {
                container.innerHTML = `<div style="padding:20px;color:#666">Could not load preview (${resp.status})</div>`;
              }
            } catch (e) {
              container.innerHTML = `<div style="padding:20px;color:#c62828">Load error: ${e.message}</div>`;
            }
          } else {
            container.innerHTML = '<div style="padding:20px;color:#666">Converted (no output path)</div>';
          }
        } else if (r && r._error) {
          container.innerHTML = `<div style="padding:20px;color:#c62828;font-size:13px"><strong>Convert error:</strong><br><pre style="white-space:pre-wrap;margin-top:8px;font-size:11px">${r._error}</pre></div>`;
        } else {
          container.innerHTML = '<div style="padding:20px;color:#666">Cannot preview this file type</div>';
        }
        if (generation === SDE._openGeneration && SDE.STATE.currentPath === path
            && container.querySelector('.page, .slide, section')) {
          SDE._layoutDocxHeaderBodyContent?.(container);
          SDE._fitPreviewPages?.(container);
          SDE._previewMounted?.(container, { path, generation });
        }
      }
    }
    if (!nativeDocx && !nativePptx) SDE._loadConvertedSource(path, generation);
  }

  // A file can also be opened from the tree while the dedicated Live edit
  // workspace is active. Recreate that independent surface from the newly
  // opened document instead of leaving it bound to the previous session.
  if (SDE.isLiveEditMode?.()) SDE.mountLiveEditWorkspace?.();

  // Update URL with current file path
  SDE._updateUrl();
  // Refresh UI components after file load
  SDE._refreshUI();
  // Expand tree to show the active file (slight delay for tree render)
  if (SDE._expandTreeToFile) {
    setTimeout(() => SDE._expandTreeToFile(path), 300);
  }
};

SDE.openMarkdownWorkspace = async function() {
  if (SDE.STATE.dirty) {
    await SDE.save();
    if (SDE.STATE.dirty) return;
  }
  location.href = SysDocRuntime.url('md');
};
