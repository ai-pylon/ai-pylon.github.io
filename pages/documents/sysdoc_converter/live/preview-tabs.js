// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE.selectPreviewTab = function(tab) {
  if (!['preview', 'html', 'json'].includes(tab)) return;
  SDE._previewTab = tab;
  AppUIStorage.set('sde-preview-tab', tab);
  SDE._previewTabs?.switch(tab, false);
  if (tab === 'html') SDE._setPreviewHtml(SDE._previewHtml);
  if (tab === 'json') SDE._refreshPreviewJson();
  if (tab === 'preview') {
    requestAnimationFrame(() => SDE._fitPreviewPages?.(document.getElementById('preview-container')));
  }
};
