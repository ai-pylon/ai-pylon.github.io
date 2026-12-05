// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE.renderEditorPane = function(pane) {
  pane.className += ' pane-editor';
  pane.style.position = 'relative';
  pane.innerHTML = `<div class="sde-editor-tabs" role="tablist" aria-label="Editor views">
    <button type="button" data-editor-tab="visual" role="tab">Visual</button>
    <button type="button" onclick="SDE.openMarkdownWorkspace()">Markdown</button>
  </div>
  <div class="sde-editor-panels">
    <section class="sde-editor-tab-panel" id="sde-visual-editor" data-editor-panel="visual" role="tabpanel"></section>
    <section class="sde-editor-tab-panel sde-marp-panel" data-editor-panel="marp" role="tabpanel">
      <div id="sde-marp-draft-status" class="sde-marp-draft-status" hidden></div>
      <textarea id="cm-editor"></textarea>
    </section>
  </div>`;
  pane.querySelectorAll('[data-editor-tab]').forEach((button) => {
    button.addEventListener('click', () => SDE.selectEditorTab(button.dataset.editorTab));
  });
  SDE.selectEditorTab('visual', { persist: false });
};

SDE.renderPreviewPane = function(pane) {
  SDE._destroyPreviewPositionPersistence?.(pane.querySelector('#preview-container'));
  SDE._previewTabs?.destroy();
  pane.className += ' pane-preview';
  pane.innerHTML = `<div class="sde-preview-tabs" role="tablist" aria-label="Document views">
    <button type="button" data-preview-tab="preview" role="tab">Preview</button>
    <button type="button" data-preview-tab="html" role="tab">HTML</button>
    <button type="button" data-preview-tab="json" role="tab">JSON</button>
  </div>
  <div class="sde-preview-panels">
    <section class="sde-preview-tab-panel" data-preview-panel="preview" role="tabpanel">
      <div class="preview-container" id="preview-container">
        <div class="sde-preview-empty">
          <h2>SysDoc Live Editor</h2>
          <p>Drop a DOCX, PPTX or Markdown/Marp file anywhere to edit it on the fly.</p>
          <p>Edit text directly on the page or slide, then download the edited file.</p>
          <button type="button" onclick="SDE.openFilePicker?.()">Open a file…</button>
          <p><a href="${window.SysDocRuntime?.viewer || '/pages/documents/sysdoc_editor/viewer/'}">Just reading? Open SysDoc Viewer</a></p>
        </div>
      </div>
    </section>
    <pre class="sde-preview-source" id="preview-html-source" data-preview-panel="html" role="tabpanel" hidden></pre>
    <pre class="sde-preview-source" id="preview-json-source" data-preview-panel="json" role="tabpanel" hidden></pre>
  </div>`;
  pane.querySelectorAll('[data-preview-tab]').forEach(button => {button.dataset.tab=button.dataset.previewTab;});
  const panels=Array.from(pane.querySelectorAll('[data-preview-panel]'));
  panels.forEach(panel => {panel.dataset.tab=panel.dataset.previewPanel;});
  const tabs=AppUI.components.Tabs.bind({
    container:pane.querySelector('.sde-preview-tabs'),panels,
    onSwitch:({id})=>SDE.selectPreviewTab(id),
  });
  SDE._previewTabs=tabs;
  SDE._setPreviewHtml(SDE._previewHtml);
  SDE._setPreviewJson(SDE._previewJson || SDE._previewFallbackJson());
  SDE.selectPreviewTab(SDE._previewTab);
  const previewContainer=pane.querySelector('#preview-container');
  return () => {
    tabs.destroy();
    if (SDE._previewTabs===tabs) SDE._previewTabs=null;
    SDE._destroyPreviewPositionPersistence?.(previewContainer);
  };
};

// Legacy page-local entry point. The main app now uses content.body.columns,
// but keeping this wrapper makes the two renderers reusable by plugin views.
