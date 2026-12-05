/* Native PPTX preview. */
SDE.PptxPreview = (() => ({
_refreshPptxSlidePreview: async function(slide) {
  const sessionId = SDE.STATE.sessionId;
  const generation = SDE._openGeneration;
  const result = await SDE.callTool('editor.preview', { session_id: sessionId, slide });
  if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId || !result?.html) return result;
  const holder = document.createElement('div');
  holder.innerHTML = result.html;
  const replacement = holder.querySelector('.page, .slide');
  const container = document.getElementById('preview-container');
  const current = Array.from(container?.querySelectorAll('.page, .slide') || [])
    .find((element) => Number(element.dataset.slide) === Number(slide));
  if (!replacement || !current || !container) return result;
  // `loadPreview` assigns the session-relative slide id after rendering. A
  // single-slide refresh must retain it so the mirrored Visual stage can find
  // this page again after an edit.
  replacement.dataset.slide = current.dataset.slide || String(slide);
  if (current.dataset.page) replacement.dataset.page = current.dataset.page;
  const frame = current.closest('.sde-preview-page-frame');
  if (frame) frame.replaceChildren(replacement);
  else current.replaceWith(replacement);
  SDE._fitPreviewPages?.(container);
  SDE._setPreviewHtml?.(container.innerHTML);
  return result;
},

_schedulePptxPreview: function(slides = new Set()) {
  clearTimeout(SDE._pptxPreviewTimer);
  const sessionId = SDE.STATE.sessionId;
  const generation = SDE._openGeneration;
  const targets = Array.from(slides || []);
  SDE._pptxPreviewTimer = setTimeout(() => {
    if (sessionId !== SDE.STATE.sessionId || generation !== SDE._openGeneration) return;
    // Refresh only the affected right-side page. Replacing the entire Preview
    // would call _refreshNativePptxVisual and unnecessarily discard the
    // browser editor's caret and local model DOM.
    if (targets.length) {
      Promise.all(targets.map((slide) => SDE._refreshPptxSlidePreview(slide)));
    }
  }, 450);
}
}))();
