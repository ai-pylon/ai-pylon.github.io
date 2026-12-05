/* Live editor preview: render coordination-direct. */
SDE._renderDirectPreview = async function(owner) {
  if (!SDE._cm) return;
  const text = SDE._cm.getValue();
  if (!text.trim()) return;

  const container = document.getElementById('preview-container');
  if (!container) return;
  const scope = owner || SDE.PreviewRenderUI.begin(container);
  if (!scope.current()) return;
  container.style.opacity = '0.7';

  try {
    const result = await SDE.callTool('sysdoc_converter.convert_text', {
      text,
      input_format: (SDE._isConvertedSource() || SDE.STATE.format === 'marp') ? 'marp' : 'md',
      output_format: 'html',
    });
    if (!scope.current()) return;
    if (result && (result.html || result.content)) {
      SDE._applyFullHtml(container, result.html || result.content);
    }
  } catch (e) {
    if (scope.current()) {
      container.innerHTML = `<pre style="padding:16px;font:12px/1.5 monospace;white-space:pre-wrap">${text.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</pre>`;
    }
  } finally {
    if (scope.current()) {
      container.style.opacity = '1';
    }
    scope.destroy();
  }
};
