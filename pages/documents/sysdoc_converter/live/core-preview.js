/* Live editor preview: render coordination. */
SDE._renderSlide = async function(change) {
  if (!SDE._cm || !SDE.STATE.sessionId) return;
  const container = document.getElementById('preview-container');
  if (!container) return;
  const scope = SDE.PreviewRenderUI.begin(container);
  if (!scope.current()) return;
  try {
    const text = SDE._cm.getValue();

    const pos = SDE._mapPosition ? SDE._mapPosition(change.from.line) : null;
    if (!pos) { SDE._schedulePreview(); return; }

    let contentStart = 0;
    if (text.startsWith('---')) {
      const endFm = text.indexOf('\n---\n', 3);
      if (endFm > 0) contentStart = endFm + 5;
    }
    const slides = text.substring(contentStart).split('\n---\n');
    const slideContent = slides[pos.slide] || '';
    const frontmatter = text.substring(0, contentStart);
    const miniDoc = frontmatter + slideContent;

    const result = await SDE.callTool('sysdoc_converter.convert_text', {
      text: miniDoc,
      input_format: SDE.STATE.format === 'marp' ? 'marp' : 'md',
      output_format: 'html',
    });

    if (!scope.current()) return;
    if (!result || (!result.html && !result.content)) {
      SDE._renderPreview();
      return;
    }

    const html = result.html || result.content;
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const newPages = tmp.querySelectorAll('.page, section.page, [data-slide]');
    if (!newPages.length) { SDE._renderPreview(); return; }

    const existingPages = container.querySelectorAll('[data-slide]');

    for (const existing of existingPages) {
      if (existing.dataset.slide == pos.slide) {
        existing.replaceWith(newPages[newPages.length - 1]);
        return;
      }
    }

    SDE._renderPreview();
  } finally {scope.destroy();}
};

SDE._renderPreview = async function() {
  if (!SDE._cm) return;
  const text = SDE._cm.getValue();
  if (!text.trim()) return;
  SDE._lastRenderedText = text;

  const container = document.getElementById('preview-container');
  if (!container) return;

  const scope = SDE.PreviewRenderUI.begin(container);
  if (!scope.current()) return;
  try {
    if (SDE._isConvertedSource()) {
      return await SDE._renderDirectPreview(scope);
    }

    if (SDE.STATE.sessionId) {
      return await SDE._renderDelta(text, scope);
    }

    if (SDE.STATE.currentPath && SDE.STATE.format && /marp|md/.test(SDE.STATE.format)) {
      const r = await SDE.callTool('editor.open', { path: SDE.STATE.currentPath });
      if (!scope.current()) return;
      if (r && r.ok && r.session_id) {
        SDE.STATE.sessionId = r.session_id;
        SDE.STATE.slideCount = r.slides;
        return await SDE._renderDelta(text, scope);
      }
    }

    return await SDE._renderDirectPreview(scope);
  } finally {scope.destroy();}
};
