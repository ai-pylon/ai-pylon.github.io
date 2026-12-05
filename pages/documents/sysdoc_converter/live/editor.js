/* SysDoc Live Editor — Editor: CodeMirror setup helpers */

// Editor is managed in core.js (loadTextContent).
// This module provides undo/redo that works without the daemon.

SDE.undo = function() {
  if (SDE._isNativeDocx?.() && SDE.STATE.sessionId) {
    SDE._flushDocxEdits?.().then(() => SDE.callTool('editor.undo', {
      session_id: SDE.STATE.sessionId,
    })).then((result) => {
      if (result?.ok) return SDE.loadPreview(-1).then(() => SDE._loadNativeDocxEditor());
    });
  } else if (SDE._isConvertedSource?.() && SDE._cm) {
    SDE._cm.undo();
  } else if (SDE._isNativePptx?.() && SDE.STATE.sessionId) {
    // queued behind any slide change still reloading; a slide-level step re-reads the whole deck (indexes shift)
    SDE._enqueuePptx(async () => {
      await SDE._flushPptxEdits?.();
      const result = await SDE.callTool('editor.undo', { session_id: SDE.STATE.sessionId });
      if (result?.ok && result.type === 'slides') return SDE._reloadNativePptx(SDE._pptxVisualSlide);
      return SDE.loadPreview(SDE.STATE.currentSlide);
    });
  } else if (SDE.STATE.sessionId) {
    SDE.callTool('editor.undo', { session_id: SDE.STATE.sessionId }).then(() => {
      SDE.loadPreview(SDE.STATE.currentSlide);
    });
  } else if (SDE._cm) {
    SDE._cm.undo();
  }
};

SDE.redo = function() {
  if (SDE._isNativeDocx?.() && SDE.STATE.sessionId) {
    SDE._flushDocxEdits?.().then(() => SDE.callTool('editor.redo', {
      session_id: SDE.STATE.sessionId,
    })).then((result) => {
      if (result?.ok) return SDE.loadPreview(-1).then(() => SDE._loadNativeDocxEditor());
    });
  } else if (SDE._isConvertedSource?.() && SDE._cm) {
    SDE._cm.redo();
  } else if (SDE._isNativePptx?.() && SDE.STATE.sessionId) {
    // queued behind any slide change still reloading; a slide-level step re-reads the whole deck (indexes shift)
    SDE._enqueuePptx(async () => {
      await SDE._flushPptxEdits?.();
      const result = await SDE.callTool('editor.redo', { session_id: SDE.STATE.sessionId });
      if (result?.ok && result.type === 'slides') return SDE._reloadNativePptx(SDE._pptxVisualSlide);
      return SDE.loadPreview(SDE.STATE.currentSlide);
    });
  } else if (SDE.STATE.sessionId) {
    SDE.callTool('editor.redo', { session_id: SDE.STATE.sessionId }).then(() => {
      SDE.loadPreview(SDE.STATE.currentSlide);
    });
  } else if (SDE._cm) {
    SDE._cm.redo();
  }
};
