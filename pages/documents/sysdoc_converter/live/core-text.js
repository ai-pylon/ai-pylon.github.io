// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._detectFormat = function(path) {
  if (/\.marp\.md$/i.test(path)) return 'marp';
  const ext = path.match(/\.(\w+)$/)?.[1]?.toLowerCase();
  return ext || 'md';
};

SDE._destroyCodeEditor = function() {
  SDE._pptxVisualResizeObserver?.disconnect?.();
  SDE._pptxVisualResizeObserver = null;
  if (SDE._cm) {
    SDE._cm.toTextArea();
    SDE._cm = null;
  }
  if (SDE._marpCm) {
    SDE._marpCm.toTextArea();
    SDE._marpCm = null;
  }
  SDE._marpDraftLoading = false;
};

SDE._ensureCodeEditorPane = function() {
  if (document.getElementById('cm-editor')) return;
  const pane = document.querySelector('.pane-editor');
  if (pane) SDE.renderEditorPane(pane);
};

SDE.loadTextContent = async function(path, generation = SDE._openGeneration) {
  // The editor session has already opened this Markdown file.  Reading its
  // source through that session avoids a second lazy file-tool load which can
  // leave the CodeMirror pane empty while the request times out.
  const data = SDE.STATE.sessionId
    ? await SDE.callTool('editor.get_text', { session_id: SDE.STATE.sessionId })
    : await SDE.callTool('file.read', { path });
  if (generation !== SDE._openGeneration || SDE.STATE.currentPath !== path) return;
  const text = data.content || data.text || '';

  SDE._ensureCodeEditorPane();

  SDE._loading = true; // suppress dirty during setValue

  // Reuse existing CodeMirror if already created (don't stack instances)
  if (SDE._cm) {
    SDE._cm.setOption('readOnly', false);
    SDE._cm.setValue(text);
    SDE._cm.clearHistory();
    SDE._loading = false;
    SDE.STATE.dirty = false;
    SDE._renderVisualMarkdown?.(text);
    SDE.selectEditorTab?.('marp', { persist: false });
    SDE._schedulePreview();
    return;
  }

  const ta = document.getElementById('cm-editor');
  if (!ta) { SDE._loading = false; return; }

  SDE._cm = CodeMirror.fromTextArea(ta, {
    mode: {name: 'yaml-frontmatter', base: 'gfm'},
    lineNumbers: true,
    lineWrapping: true,
    foldGutter: true,
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
  });
  SDE._cm.setValue(text);
  SDE._cm.on('change', SDE._onEditorChange);
  SDE._cm.setSize('100%', '100%');
  SDE._loading = false;
  SDE.STATE.dirty = false;
  SDE._renderVisualMarkdown?.(text);
  SDE.selectEditorTab?.('marp', { persist: false });
  // Wire scroll sync
  if (SDE._wireScrollSync) SDE._wireScrollSync();
  // Wire markdown editing helpers (auto-bullet, tab indent)
  if (SDE._initMarkdownEditing) SDE._initMarkdownEditing();
  // Trigger initial preview immediately
  SDE._schedulePreview();
};

SDE._onEditorChange = function(cm, change) {
  if (SDE._loading) return;
  SDE.STATE.dirty = true;
  SDE._refreshUI();

  // The visual Markdown tab writes through this same CodeMirror source. Do
  // not remount it while the user is typing there; source edits made in the
  // Marp tab are rendered when the user returns to Visual.
  if (!SDE._visualSyncing && SDE._editorTab === 'visual') {
    clearTimeout(SDE._visualRenderTimer);
    SDE._visualRenderTimer = setTimeout(() => {
      if (SDE._editorTab === 'visual' && SDE._cm) SDE._renderVisualMarkdown?.(SDE._cm.getValue());
    }, 180);
  }

  // Update minimap
  if (SDE._updateMinimap) SDE._updateMinimap();

  // Debounced outline refresh
  clearTimeout(SDE._outlineTimer);
  SDE._outlineTimer = setTimeout(function() { if (SDE._refreshOutline) SDE._refreshOutline(); }, 500);

  // Try micro-patch first (instant textContent update, safe anytime)
  if (SDE._tryMicroPatch && change && SDE._tryMicroPatch(change)) {
    return;
  }

  // Offline: skip API calls, only micro-patch (no full render attempts)
  if (!navigator.onLine) return;

  // Can't micro-patch — need full render
  if (SDE._renderInFlight) {
    // Render in flight — mark for re-render when it finishes
    SDE._needsRenderAfter = true;
    return;
  }
  SDE._schedulePreview();
};
SDE._renderInFlight = false;
SDE._needsRenderAfter = false;

SDE._schedulePreview = function() {
  SDE._renderPreview();
};

// Preview rendering moved to core-preview.js
// (_renderSlide, _renderPreview, _renderDelta, _applyFullHtml, _renderDirectPreview,
//  _updatePreviewFields, _updateUrl, _rewriteRelativePaths)




// For binary files: initialize editor pane and load content (docx→marp chapters)
