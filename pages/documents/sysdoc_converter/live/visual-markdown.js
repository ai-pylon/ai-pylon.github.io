// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._splitVisualMarkdown = function(source) {
  const text = String(source || '');
  if (!text.startsWith('---')) return { frontmatter: '', body: text };
  const end = text.indexOf('\n---\n', 3);
  if (end < 0) return { frontmatter: '', body: text };
  return { frontmatter: text.slice(0, end + 5), body: text.slice(end + 5) };
};

SDE._renderVisualMarkdown = function(source) {
  const host = document.getElementById('sde-visual-editor');
  if (!host) return;
  host.classList.add('sde-visual-editor');
  host.classList.remove('sde-native-docx-pane');
  host.replaceChildren();
  const parts = SDE._splitVisualMarkdown(source);
  SDE._visualFrontmatter = parts.frontmatter;

  const heading = document.createElement('div');
  heading.className = 'sde-visual-editor-header';
  heading.textContent = 'Visual editor';
  const hint = document.createElement('span');
  hint.textContent = 'Edit document text here; use Marp for frontmatter, layout, and advanced syntax.';
  heading.appendChild(hint);
  host.appendChild(heading);

  if (parts.frontmatter) {
    const settings = document.createElement('details');
    settings.className = 'sde-visual-frontmatter';
    const summary = document.createElement('summary');
    summary.textContent = 'Document settings (edit in Marp)';
    const raw = document.createElement('pre');
    raw.textContent = parts.frontmatter.trim();
    settings.append(summary, raw);
    host.appendChild(settings);
  }

  const editor = document.createElement('div');
  editor.className = 'sde-visual-markdown-body';
  const lines = parts.body.split('\n');
  for (const line of lines) {
    const row = document.createElement('div');
    row.dataset.visualLine = 'true';
    let prefix = '';
    let content = line;
    const headingMatch = line.match(/^(\s*)(#{1,6}\s+)/);
    const listMatch = line.match(/^(\s*(?:[-*+]\s+|\d+\.\s+))/);
    const quoteMatch = line.match(/^(\s*>\s?)/);
    if (line === '---') {
      row.className = 'sde-visual-separator';
      row.dataset.visualStatic = line;
      row.textContent = 'Slide break';
      editor.appendChild(row);
      continue;
    } else if (headingMatch) {
      prefix = headingMatch[1] + headingMatch[2];
      content = line.slice(prefix.length);
      row.className = `sde-visual-line sde-visual-heading h${headingMatch[2].trim().length}`;
    } else if (listMatch) {
      prefix = listMatch[1];
      content = line.slice(prefix.length);
      row.className = 'sde-visual-line sde-visual-list';
    } else if (quoteMatch) {
      prefix = quoteMatch[1];
      content = line.slice(prefix.length);
      row.className = 'sde-visual-line sde-visual-quote';
    } else if (/^```/.test(line)) {
      prefix = line;
      content = '';
      row.className = 'sde-visual-line sde-visual-code-fence';
      row.dataset.visualStatic = line;
      row.textContent = line;
      editor.appendChild(row);
      continue;
    } else if (!line) {
      row.className = 'sde-visual-line sde-visual-empty';
    } else {
      row.className = 'sde-visual-line';
    }
    row.dataset.visualPrefix = prefix;
    row.contentEditable = 'true';
    row.spellcheck = true;
    row.textContent = content;
    editor.appendChild(row);
  }
  host.appendChild(editor);

  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault();
  });
  editor.addEventListener('input', () => SDE._syncVisualMarkdown());
};

SDE._syncVisualMarkdown = function() {
  if (!SDE._cm) return;
  const rows = document.querySelectorAll('#sde-visual-editor [data-visual-line]');
  const body = Array.from(rows).map((row) => (
    row.dataset.visualStatic ?? ((row.dataset.visualPrefix || '') + row.textContent.replace(/[\r\n]+/g, ' '))
  )).join('\n');
  const text = (SDE._visualFrontmatter || '') + body;
  if (SDE._cm.getValue() === text) return;
  SDE._visualSyncing = true;
  SDE._cm.setValue(text);
  SDE._visualSyncing = false;
};

SDE._loadDocxMarpDraft = async function() {
  if (SDE._marpDraftLoading || SDE._marpCm || SDE.STATE.format !== 'docx') return;
  const path = SDE.STATE.currentPath;
  const generation = SDE._openGeneration;
  const status = document.getElementById('sde-marp-draft-status');
  if (status) { status.hidden = false; status.textContent = 'Preparing a read-only Marp draft from this DOCX…'; }
  SDE._marpDraftLoading = true;
  try {
    const result = await SDE.callTool('nds_writer.load', { path });
    if (generation !== SDE._openGeneration || path !== SDE.STATE.currentPath) return;
    const chapters = result?.chapters || [];
    const title = SDE.STATE.filename.replace(/\.docx$/i, '');
    const lines = ['---', 'marp: true', `title: ${title}`, 'output: docx', '---', ''];
    chapters.forEach((chapter, index) => {
      if (index) lines.push('---', '');
      lines.push(chapter.markdown || '');
    });
    const textarea = document.getElementById('cm-editor');
    if (!textarea) return;
    SDE._marpCm = CodeMirror.fromTextArea(textarea, {
      mode: {name: 'yaml-frontmatter', base: 'gfm'},
      lineNumbers: true,
      lineWrapping: true,
      readOnly: 'nocursor',
      gutters: ['CodeMirror-linenumbers'],
    });
    SDE._marpCm.setValue(lines.join('\n'));
    SDE._marpCm.setSize('100%', '100%');
    if (status) status.textContent = 'Generated Marp draft — read-only; edit the original DOCX in Visual.';
    if (SDE._editorTab === 'marp') requestAnimationFrame(() => SDE._marpCm?.refresh());
  } catch (error) {
    if (status) status.textContent = 'Could not generate a Marp draft for this DOCX.';
  } finally {
    SDE._marpDraftLoading = false;
  }
};
