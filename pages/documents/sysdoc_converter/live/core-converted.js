// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._loadConvertedSource = async function(path, generation = SDE._openGeneration) {
  // Always ensure CodeMirror is created
  SDE._ensureCodeEditorPane();
  if (!SDE._cm) {
    const ta = document.getElementById('cm-editor');
    if (ta) {
      SDE._cm = CodeMirror.fromTextArea(ta, {
        mode: {name: 'yaml-frontmatter', base: 'gfm'},
        lineNumbers: true,
        lineWrapping: true,
        foldGutter: true,
        gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
      });
      SDE._cm.on('change', SDE._onEditorChange);
      SDE._cm.setSize('100%', '100%');
      if (SDE._wireScrollSync) SDE._wireScrollSync();
      if (SDE._initMarkdownEditing) SDE._initMarkdownEditing();
    }
  }

  if (!SDE._cm) return;
  // Do not let a slow extraction from a previously selected file replace the
  // current editor contents.
  if (generation !== SDE._openGeneration || SDE.STATE.currentPath !== path) return;
  SDE.STATE.editorMode = 'converted';
  SDE.STATE.draftPath = SDE._draftPathFor(path);
  SDE.STATE.draftSaved = false;
  SDE._cm.setOption('readOnly', false);
  SDE._loading = true;

  // For DOCX/PPTX: extract chapters as markdown via nds_writer.load
  if (SDE.STATE.format === 'docx' || SDE.STATE.format === 'doc') {
    try {
      const r = await SDE.callTool('nds_writer.load', { path });
      if (generation !== SDE._openGeneration || SDE.STATE.currentPath !== path) return;
      if (r && r.chapters && r.chapters.length) {
        // Assemble chapters into a marp document
        const stem = SDE.STATE.filename.replace(/\.\w+$/, '');
        const lines = [
          '---',
          'marp: true',
          `title: ${stem}`,
          'output: docx',
          '---',
          '',
        ];
        for (let i = 0; i < r.chapters.length; i++) {
          if (i > 0) lines.push('---', '');
          lines.push(r.chapters[i].markdown);
          lines.push('');
        }
        const text = lines.join('\n');
        SDE._cm.setValue(text);
        SDE._cm.clearHistory();
        SDE._loading = false;
        SDE.STATE.dirty = false;
        SDE._refreshUI?.();
        return;
      }
    } catch (e) {}
  }

  // For PPTX: try extracting slide content
  if (SDE.STATE.format === 'pptx' || SDE.STATE.format === 'ppt') {
    try {
      const r = await SDE.callTool('nds_writer.load', { path });
      if (generation !== SDE._openGeneration || SDE.STATE.currentPath !== path) return;
      if (r && r.chapters && r.chapters.length) {
        const stem = SDE.STATE.filename.replace(/\.\w+$/, '');
        const lines = [
          '---',
          'marp: true',
          `title: ${stem}`,
          'output: pptx',
          '---',
          '',
        ];
        for (let i = 0; i < r.chapters.length; i++) {
          if (i > 0) lines.push('---', '');
          lines.push(r.chapters[i].markdown);
          lines.push('');
        }
        SDE._cm.setValue(lines.join('\n'));
        SDE._cm.clearHistory();
        SDE._loading = false;
        SDE.STATE.dirty = false;
        SDE._refreshUI?.();
        return;
      }
    } catch (e) {}
  }

  // Fallback: show a placeholder
  const stem = SDE.STATE.filename.replace(/\.\w+$/, '');
  const placeholder = `---\nmarp: true\ntitle: ${stem}\noutput: ${SDE.STATE.format}\n---\n\n## ${stem}\n\n- Preview on the right shows the rendered document\n`;
  SDE._cm.setValue(placeholder);
  SDE._cm.clearHistory();
  SDE._loading = false;
  SDE.STATE.dirty = false;
  SDE._refreshUI?.();
};
