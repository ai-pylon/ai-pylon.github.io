// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE.renderContent = function(el) {
  if (typeof AppUIMultiSplit !== 'undefined') {
    return AppUIMultiSplit.create({
      container: el,
      panes: [
        { render: SDE.renderEditorPane, label: 'Editor', className: 'pane-editor', minSize: 200 },
        { render: SDE.renderPreviewPane, label: 'Preview', className: 'pane-preview', minSize: 200 },
        { render: SDE.renderPropertiesPane, label: 'Properties', className: 'pane-properties', minSize: 100 },
      ],
      sizes: [40, 40, 20],
      storageKey: 'sde-multisplit-sizes',
      direction: 'horizontal',
    });
  }
  if (typeof AppUISplit !== 'undefined') {
    return AppUISplit.create({
      container: el,
      direction: 'horizontal',
      primary: SDE.renderEditorPane,
      secondary: SDE.renderPreviewPane,
    });
  }
  el.innerHTML = '<div class="split-pane"><div class="pane pane-editor"></div><div class="pane pane-preview"></div></div>';
  SDE.renderEditorPane(el.querySelector('.pane-editor'));
  SDE.renderPreviewPane(el.querySelector('.pane-preview'));
};

// Update the minimap content to mirror CodeMirror text
SDE._updateMinimap = function() {
  const mm = document.getElementById('sde-minimap');
  if (!mm || !SDE._cm) return;
  mm.textContent = SDE._cm.getValue();
};
