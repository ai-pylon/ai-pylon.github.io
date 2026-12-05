/* Native PPTX edits. */
SDE.PptxEdits = (() => ({
_syncPptxRenderModelRun: function(runEl, text) {
  if (runEl._sdePptxModelNode) {
    runEl._sdePptxModelNode.value = text;
    return;
  }
  const slideIndex = Number(runEl.dataset.sourceSlide);
  const paragraphIndex = Number(runEl.dataset.sourceParagraph);
  const runIndex = Number(runEl.dataset.sourceRun);
  const shapeName = runEl.dataset.sourceShapeName;
  const page = SDE._pptxRenderModel?.children?.[slideIndex];
  const shape = (page?.children || []).find((node) => (
    node.tag === 'shape' && node.attrs?.name === shapeName
  ));
  const paragraph = (shape?.children || []).filter((node) => node.tag === 'paragraph')[paragraphIndex];
  const editableRuns = (paragraph?.children || []).filter((node) => (
    node.tag === 'text'
    && node.value !== '\n'
    && node.value !== '\u00a0'
    && node.style?.display !== 'inline-block'
    && !node.attrs?.field
  ));
  if (editableRuns[runIndex]) editableRuns[runIndex].value = text;
},

_queuePptxRunUpdate: function(runEl) {
  if (runEl.dataset.sourceSession != null && runEl.dataset.sourceSession !== String(SDE.STATE.sessionId)) return;
  if (runEl.dataset.sourceGeneration != null && runEl.dataset.sourceGeneration !== String(SDE._openGeneration)) return;
  const slide = Number(runEl.dataset.sourceSlide);
  const shape = runEl.dataset.sourceShape;
  const paragraph = Number(runEl.dataset.sourceParagraph);
  const run = Number(runEl.dataset.sourceRun);
  if (!Number.isInteger(slide) || !shape || !Number.isInteger(paragraph) || !Number.isInteger(run)) return;
  const visibleText = runEl.textContent.replace(/[\r\n]+/g, ' ');
  let text = visibleText;
  // Empty DrawingML runs use a temporary nbsp to keep a browser caret. It is
  // rendering scaffolding, not part of the document text.
  if (runEl.dataset.savedText === '') {
    text = text.replace(/\u00a0/g, '');
    if (text !== visibleText) {
      const caret = SDE._caretOffsetInPptxRun(runEl);
      runEl.textContent = text || '\u00a0';
      if (document.activeElement === runEl && runEl.firstChild) {
        const range = document.createRange();
        range.setStart(runEl.firstChild, Math.min(caret, text.length));
        range.collapse(true);
        const selection = window.getSelection?.();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
  }
  const modelRun = SDE._pptxVisualModel?.[slide]?.shapes
    ?.find((item) => String(item.shape) === String(shape))?.paragraphs
    ?.find((item) => Number(item.paragraph) === paragraph)?.runs
    ?.find((item) => Number(item.run) === run);
  if (modelRun) modelRun.text = text;
  SDE._syncPptxRenderModelRun(runEl, text);
  if (!SDE._pendingPptxEdits) SDE._pendingPptxEdits = new Map();
  SDE._pendingPptxEdits.set(`${slide}:${shape}:${paragraph}:${run}`, {
    slide, shape, paragraph, run, text, runEl, sessionId:SDE.STATE.sessionId, generation:SDE._openGeneration,
  });
  SDE.STATE.dirty = true;
  SDE._refreshUI?.();
  clearTimeout(SDE._pptxEditTimer);
  SDE._pptxEditTimer = setTimeout(() => SDE._flushPptxEdits(), 220);
},

_flushPptxEdits: function() {
  clearTimeout(SDE._pptxEditTimer);
  const edits = Array.from(SDE._pendingPptxEdits?.values?.() || []);
  SDE._pendingPptxEdits?.clear?.();
  if (!edits.length) return SDE._pptxEditRequest || Promise.resolve();
  const sessionId = SDE.STATE.sessionId;
  const generation = SDE._openGeneration;
  const send = async () => {
    let updated = false;
    const updatedSlides = new Set();
    for (const edit of edits) {
      if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId || edit.sessionId != null && edit.sessionId !== sessionId || edit.generation != null && edit.generation !== generation) continue;
      const result = await SDE.callTool('editor.set_pptx_run_text', {
        session_id: sessionId,
        slide: edit.slide,
        shape: edit.shape,
        paragraph: edit.paragraph,
        run: edit.run,
        text: edit.text,
      });
      if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;
      if (!result?.ok) {
        if (edit.runEl.textContent === edit.text) edit.runEl.textContent = edit.runEl.dataset.savedText || '';
        AppUI.components.Toast?.error?.(result?.error || 'Could not update PPTX text');
        continue;
      }
      edit.runEl.dataset.savedText = edit.text;
      updated = updated || !!result.changed;
      if (result.changed) updatedSlides.add(edit.slide);
    }
    if (updated) {
      SDE._refreshPreviewJson?.();
      SDE._schedulePptxPreview?.(updatedSlides);
    }
  };
  SDE._pptxEditRequest = (SDE._pptxEditRequest || Promise.resolve()).catch(() => {}).then(send);
  return SDE._pptxEditRequest;
}
}))();
