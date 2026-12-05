// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE.loadPreview = async function(slide, request = {}) {
  const sessionId = request.sessionId || SDE.STATE.sessionId;
  const generation = request.generation ?? SDE._openGeneration;
  if (!sessionId) {
    SDE._renderDirectPreview();
    return;
  }
  const previewOptions = { session_id: sessionId, slide };
  if (SDE._isNativeDocx?.()) {
    // Hidden Word content can change the layout of later pages. Ask the
    // server for a complete model render instead of merely hiding DOM spans.
    previewOptions.show_hidden = SDE._showHiddenDocx;
    previewOptions.force = Boolean(request.forceFullRender);
  }
  const result = await SDE.callTool('editor.preview', previewOptions);
  // File selections can complete out of order. Only the newest open request
  // may update the shared preview container.
  if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;
  const container = document.getElementById('preview-container');
  if (container) {
    if (result?.html) {
      SDE._setPreviewHtml(result.html);
      container.innerHTML = result.html;
      SDE._layoutDocxHeaderBodyContent?.(container);
      // Scripts in converter output do not execute when HTML is mounted with
      // innerHTML. Resolve PAGE / NUMPAGES fields only after every page is in
      // the preview DOM, so headers and footers receive their actual values.
      SDE._updatePreviewFields?.(container);
      SDE._docxHiddenRunCount = Number.isInteger(result.hidden_runs)
        ? result.hidden_runs
        : container.querySelectorAll('[data-docx-hidden="true"]').length;
      SDE._applyDocxDisplayOptions?.();
      SDE._fitPreviewPages?.(container);
      // Preview content changed — refresh the status bar so word count /
      // reading time reflect the newly rendered document.
      SDE._wordCountCache = null;
      SDE._refreshUI?.();
      // Restoring happens only for a complete document render. A direct page
      // selection deliberately controls the destination itself.
      SDE._previewMounted?.(container, {
        path: SDE.STATE.currentPath,
        generation,
        restore: slide < 0,
      });
      // Native PPTX Visual is the editable form of this same renderer output.
      // Refresh it only after the complete page set is mounted, avoiding a
      // competing per-slide render request and any visual divergence.
      if (SDE._isNativePptx?.()) SDE._refreshNativePptxVisual?.();
    } else {
      const message = document.createElement('div');
      message.className = 'sde-preview-error';
      message.style.cssText = 'padding:20px;color:#c62828;font-size:13px';
      message.textContent = result?.error || 'The editor did not return a preview.';
      container.replaceChildren(message);
    }
  }
  SDE.STATE.currentSlide = slide < 0 ? 1 : slide;
  // `shell.refresh()` reinitializes every AppUI region, including this
  // preview container. Refresh only the stateful page chrome after mounting
  // the HTML so an async preview response cannot be immediately discarded.
  SDE._refreshUI?.();
};

// DOCX/PPTX previews use their physical page dimensions. Keep that geometry
// intact while scaling the page as a single unit to the available pane width.
// This avoids horizontal overflow and prevents a page render from widening the
// whole AppUI workspace.
