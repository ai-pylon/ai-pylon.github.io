// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._previewHtml = SDE._previewHtml || '';
SDE._previewJson = SDE._previewJson || null;
SDE._previewTab = ['preview', 'html', 'json'].includes(AppUIStorage.get('sde-preview-tab'))
  ? AppUIStorage.get('sde-preview-tab')
  : 'preview';

// Remember where each source document was last viewed. A raw scrollTop is
// not stable when the split width changes because office pages are scaled to
// fit the preview pane. Store the rendered page and a relative offset instead.
// v1 could record the previous file's scrollTop for a newly opened file.
// Start clean rather than restoring those ambiguous locations.
SDE._PREVIEW_POSITION_STORAGE_KEY = 'sde-preview-positions-v2';
SDE._previewPositionContainers = SDE._previewPositionContainers || new Set();
SDE._previewPositionScopes = SDE._previewPositionScopes || new WeakMap();
SDE._previewPositions = (() => {
  try {
    const saved = AppUIStorage.getJSON(SDE._PREVIEW_POSITION_STORAGE_KEY, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch (_) {
    return {};
  }
})();
