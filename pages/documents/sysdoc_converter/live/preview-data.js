// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._previewFallbackJson = function() {
  return {
    metadata: {
      path: SDE.STATE.currentPath || null,
      filename: SDE.STATE.filename || null,
      format: SDE.STATE.format || null,
      pages: SDE.STATE.slideCount || 0,
      dirty: !!SDE.STATE.dirty,
      editor_mode: SDE.STATE.editorMode || null,
    },
    document: SDE._cm
      ? { tag: 'document', attrs: { format: SDE.STATE.format || 'md' }, source: SDE._cm.getValue() }
      : { tag: 'document', attrs: { format: SDE.STATE.format || 'unknown' } },
  };
};

SDE._setPreviewHtml = function(html) {
  SDE._previewHtml = String(html || '');
  const target = document.getElementById('preview-html-source');
  if (target) target.textContent = SDE._previewHtml || '<!-- No rendered HTML yet. -->';
};

SDE._setPreviewJson = function(payload) {
  SDE._previewJson = payload || SDE._previewFallbackJson();
  const target = document.getElementById('preview-json-source');
  if (target) target.textContent = JSON.stringify(SDE._previewJson, null, 2);
};

SDE._refreshPreviewJson = async function() {
  const sessionId = SDE.STATE.sessionId;
  const generation = SDE._openGeneration;
  if (!sessionId) {
    SDE._setPreviewJson(SDE._previewFallbackJson());
    return;
  }
  const target = document.getElementById('preview-json-source');
  if (target) target.textContent = 'Loading document model…';
  const result = await SDE.callTool('editor.model', { session_id: sessionId });
  if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;
  if (result?.ok) {
    SDE._setPreviewJson({ metadata: result.metadata, document: result.document });
  } else {
    const fallback = SDE._previewFallbackJson();
    fallback.error = result?.error || 'The document model is unavailable.';
    SDE._setPreviewJson(fallback);
  }
};
