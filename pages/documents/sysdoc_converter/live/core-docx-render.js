/* Native DOCX render; classic fragment for standalone concatenation. */
SDE.DocxRender=(()=>({
_renderLiveDocxConverterPages: function(editor, renderedHtml) {
  if (!renderedHtml) return false;
  const template = document.createElement('template');
  template.innerHTML = renderedHtml;
  const pages = Array.from(template.content.querySelectorAll('section.page, .page'));
  if (!pages.length) return false;

  // Use the converter's actual page DOM, not a second approximation of it.
  // It carries headers, footers, tables, floating content, and all resolved
  // document styles. Only body runs with source identities become editable.
  editor.classList.add('sde-live-docx-converter');
  template.content.querySelectorAll('style').forEach((style) => {
    const clone = style.cloneNode(true);
    clone.dataset.sdeLiveDocxStyle = 'true';
    editor.appendChild(clone);
  });
  pages.forEach((sourcePage, index) => {
    // Keep the page frame when present: it carries crop marks outside the
    // clipped physical paper, and the fitter must transform both together.
    const sourceFrame = sourcePage.closest('.docx-page-frame');
    const pageHost = sourceFrame ? sourceFrame.cloneNode(true) : sourcePage.cloneNode(true);
    const page = sourceFrame
      ? pageHost.querySelector('section.page, .page')
      : pageHost;
    page.classList.add('sde-live-docx-converter-page');
    page.dataset.livePage = String(index);
    page.style.removeProperty('transform');
    page.style.removeProperty('transform-origin');
    page.style.removeProperty('margin');
    page.querySelectorAll('[data-source-run]').forEach((run) => {
      const paragraph = run.closest('[data-source-para]')?.dataset.sourcePara;
      const runIndex = Number(run.dataset.sourceRun);
      if (!Number.isInteger(Number(paragraph)) || !Number.isInteger(runIndex)) return;
      run.classList.add('sde-native-run', 'sde-live-docx-run');
      run.contentEditable = 'true';
      run.spellcheck = true;
      run.dataset.sourcePara = paragraph;
      run.dataset.sourceRun = String(runIndex);
      run.dataset.savedText = run.textContent || '';
      const href = run.matches('a[data-docx-hyperlink="true"]') ? run.getAttribute('href') : '';
      if (href) run.dataset.docxHref = href;
    });
    editor.appendChild(pageHost);
  });
  // The converter normally resolves fields with an inline script. That script
  // is inert in the template-based live editor, so update fields after all
  // cloned pages have been mounted.
  SDE._updatePreviewFields?.(editor);
  return true;
},

_renderNativeDocxEditor: function(pane, paragraphs, pages = [], renderedHtml = '') {
  const scope=SDE.NativeUI.begin(pane);
  pane.classList.remove('sde-visual-editor');
  pane.classList.add('sde-native-docx-pane');
  pane.replaceChildren();
  const liveEditor = Boolean(pane.closest('.sde-live-edit-workspace'));

  const header = document.createElement('div');
  header.className = 'sde-native-editor-header';
  header.innerHTML = '<strong>Document text</strong><span>Edits preserve the original DOCX formatting.</span>';
  pane.appendChild(header);

  const editor = document.createElement('div');
  editor.className = 'sde-native-editor';
  SDE.NativeUI.watch(scope,pane,editor);
  editor.setAttribute('aria-label', 'Editable DOCX text');
  if (liveEditor && SDE._renderLiveDocxConverterPages(editor, renderedHtml)) {
    pane.appendChild(editor);
    // The live editor is now connected, so the measured header height can
    // place header-owned body flow below its table instead of at page origin.
    SDE._layoutDocxHeaderBodyContent?.(editor);
    // Keep the physical DOCX page intact and scale that complete page into
    // the available editor pane. Constraining only the paper box would leave
    // absolute headers, tables, crop marks, and drawings at native size.
    SDE._fitPreviewPages?.(editor);
    SDE._bindNativeDocxEditorEvents(editor,scope);
    SDE._applyDocxDisplayOptions?.();
    // Live edit replaces the normal preview pane with this independent paper
    // scroller. Use the same per-document page/relative-offset persistence.
    SDE._previewMounted?.(editor, { path: SDE.STATE.currentPath, generation: SDE._openGeneration });
    return;
  }
  const pageContents = new Map();
  const numeric = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const color = (value, fallback) => (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value || '') ? value : fallback);
  const paperPages = Array.isArray(pages) && pages.length ? pages : [{}];
  for (let index = 0; index < paperPages.length; index += 1) {
    const page = paperPages[index] || {};
    const paper = document.createElement('section');
    paper.className = 'sde-native-docx-paper';
    paper.dataset.page = String(page.page ?? index);
    paper.setAttribute('aria-label', `Document page ${index + 1}`);
    paper.style.setProperty('--sde-docx-paper-width', `${numeric(page.width_pt, 612)}pt`);
    paper.style.setProperty('--sde-docx-paper-height', `${numeric(page.height_pt, 792)}pt`);
    paper.style.setProperty('--sde-docx-paper-background', color(page.background_color, '#FFFFFF'));
    const margins = page.margins_pt || {};
    for (const side of ['top', 'right', 'bottom', 'left']) {
      paper.style.setProperty(`--sde-docx-paper-padding-${side}`, `${Math.max(0, numeric(margins[side], 72))}pt`);
      const border = page.borders?.[side];
      if (!border) {
        paper.style.setProperty(`--sde-docx-paper-border-${side}`, 'none');
        paper.style.setProperty(`--sde-docx-paper-border-${side}-inset`, '0pt');
        continue;
      }
      const borderWidth = Math.max(0.25, numeric(border.width_pt, 0.5));
      const borderStyle = ['solid', 'dashed', 'dotted', 'double'].includes(border.style) ? border.style : 'solid';
      const borderSpace = Math.max(0, numeric(border.space_pt, 0));
      const inset = page.border_offset_from === 'text'
        ? Math.max(0, numeric(margins[side], 72) - borderSpace)
        : borderSpace;
      paper.style.setProperty(`--sde-docx-paper-border-${side}`, `${borderWidth}pt ${borderStyle} ${color(border.color, '#000000')}`);
      paper.style.setProperty(`--sde-docx-paper-border-${side}-inset`, `${inset}pt`);
    }
    const content = document.createElement('div');
    content.className = 'sde-native-docx-page-content';
    paper.appendChild(content);
    editor.appendChild(paper);
    pageContents.set(Number(page.page ?? index), content);
  }
  for (const paragraph of paragraphs) {
    const row = document.createElement('div');
    row.className = 'sde-native-paragraph';
    row.dataset.sourcePara = String(paragraph.paragraph);

    // The standalone Visual view keeps compact paragraph references. Live
    // Word editing is a paper view, where those synthetic line numbers are
    // distracting and do not exist in the original DOCX.
    if (!liveEditor) {
      const marker = document.createElement('span');
      marker.className = 'sde-native-paragraph-number';
      marker.textContent = String(paragraph.paragraph + 1);
      row.appendChild(marker);
    }

    const text = document.createElement('div');
    text.className = 'sde-native-paragraph-text';
    for (const run of paragraph.runs || []) {
      const runEl = document.createElement('span');
      runEl.className = 'sde-native-run';
      runEl.contentEditable = 'true';
      runEl.spellcheck = true;
      runEl.dataset.sourcePara = String(paragraph.paragraph);
      runEl.dataset.sourceRun = String(run.run);
      runEl.dataset.savedText = run.text || '';
      runEl.textContent = run.text || '';
      if (run.hidden) runEl.dataset.docxHidden = 'true';
      const style = run.style || {};
      if (style['font-weight'] === 'bold' || Number(style['font-weight']) >= 600) runEl.style.fontWeight = '700';
      if (style['font-style'] === 'italic') runEl.style.fontStyle = 'italic';
      if (style['font-size']) runEl.style.fontSize = style['font-size'];
      if (style.color) runEl.style.color = style.color;
      if (run.href) {
        runEl.dataset.docxHref = run.href;
        runEl.classList.add('sde-docx-hyperlink');
        runEl.style.color = style.color || '#0082F0';
        runEl.style.textDecoration = style['text-decoration'] || 'underline';
      }
      text.appendChild(runEl);
    }
    row.appendChild(text);
    (pageContents.get(Number(paragraph.page)) || pageContents.get(0) || editor).appendChild(row);
  }
  pane.appendChild(editor);
  SDE._bindNativeDocxEditorEvents(editor,scope);
  SDE._applyDocxDisplayOptions?.();
}
}))();
