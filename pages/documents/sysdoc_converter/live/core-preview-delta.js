/* Live editor preview: render coordination-delta. */
SDE._renderDelta = async function(text, owner) {
  const container = document.getElementById('preview-container');
  if (!container) return;
  const scope = owner || SDE.PreviewRenderUI.begin(container);
  if (!scope.current()) return;
  const sessionId = SDE.STATE.sessionId, format = SDE.STATE.format;
  SDE._renderInFlight = true;
  try {

    const existingPages = container.querySelectorAll('.page, .slide, section');

    if (!existingPages.length) {
      container.style.opacity = '0.7';
      await SDE.callTool('editor.set_text', { session_id: sessionId, text });
      if (!scope.current()) return;
      const result = await SDE.callTool('sysdoc_converter.convert_text', {
        text,
        input_format: format === 'marp' ? 'marp' : 'md',
        output_format: 'html',
      });
      if (!scope.current()) return;
      if (result && (result.html || result.content)) {
        SDE._applyFullHtml(container, result.html || result.content);
      } else {
        container.innerHTML = '<div style="padding:20px;color:#666">Preview unavailable</div>';
        container.style.opacity = '1';
      }
      return;
    }

    if (SDE._sseConnected) {
      container.style.opacity = '0.7';
      const ssePromise = SDE.PreviewRenderUI.waitForSSE(scope);
      await SDE.callTool('editor.set_text', { session_id: sessionId, text });
      if (!scope.current()) return;
      await ssePromise;
      if (!scope.current()) return;
      container.style.opacity = '1';
      return;
    }

    await SDE.callTool('editor.set_text', { session_id: sessionId, text });
    if (!scope.current()) return;
    container.style.opacity = '0.7';
    const result = await SDE.callTool('sysdoc_converter.convert_text', {
      text,
      input_format: format === 'marp' ? 'marp' : 'md',
      output_format: 'html',
    });
    if (!scope.current()) return;
    if (result && (result.html || result.content)) {
      SDE._applyFullHtml(container, result.html || result.content);
    } else {
      container.style.opacity = '1';
    }
  } finally {
    const current = scope.current();
    scope.destroy();
    if (current && SDE._needsRenderAfter) {
      SDE._needsRenderAfter = false;
      SDE._schedulePreview();
    }
  }
};
