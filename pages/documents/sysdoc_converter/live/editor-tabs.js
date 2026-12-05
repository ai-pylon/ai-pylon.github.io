// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._editorTab = ['visual', 'marp'].includes(AppUIStorage.get('sde-editor-tab'))
  ? AppUIStorage.get('sde-editor-tab')
  : 'marp';

SDE.selectEditorTab = function(tab, options = {}) {
  if (!['visual', 'marp'].includes(tab)) return;
  SDE._editorTab = tab;
  if (options.persist !== false) AppUIStorage.set('sde-editor-tab', tab);
  document.querySelectorAll('[data-editor-tab]').forEach((button) => {
    const selected = button.dataset.editorTab === tab;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  document.querySelectorAll('[data-editor-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.editorPanel !== tab;
  });
  // Converted Office files also have an active Marp source editor. Their
  // original format remains pptx/docx, so key this on the source editor
  // rather than on the original extension.
  if (tab === 'visual' && SDE._cm) {
    SDE._renderVisualMarkdown(SDE._cm.getValue());
  }

  const editor = tab === 'marp' ? (SDE._cm || SDE._marpCm) : null;
  if (editor) requestAnimationFrame(() => editor.refresh());
};
