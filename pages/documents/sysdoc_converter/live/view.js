/* SysDoc Live Editor — View: toggle functions + tree customizations */

// Real-time preview mode (no debounce delay)
SDE._realtimePreview = JSON.parse(AppUIStorage.get('sde-realtime') || 'false');

// A document link must describe the display state that changes its rendering.
// A link without these parameters uses the canonical review defaults. Once a
// file is opened, core.js writes the resolved state back into the URL. This
// prevents two browsers from paginating the same DOCX differently because
// they saved different local preferences.
SDE._urlBoolean = function(name) {
  const value = new URLSearchParams(window.location.search).get(name);
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return null;
};

// DOCX guidance is present in the editor model, but should be optional in a
// document review. Crop marks are similarly an inspection aid, not paper UI.
const showHiddenFromUrl = SDE._urlBoolean('show_hidden');
const cropMarksFromUrl = SDE._urlBoolean('crop_marks');
SDE._showHiddenDocx = showHiddenFromUrl == null
  ? true
  : showHiddenFromUrl;
SDE._showDocxCropMarks = cropMarksFromUrl == null
  ? false
  : cropMarksFromUrl;

SDE._applyDocxDisplayOptions = function() {
  const hiddenRuns = document.querySelectorAll('[data-docx-hidden="true"]');
  hiddenRuns.forEach((element) => {
    element.hidden = !SDE._showHiddenDocx;
  });
  const cropMarks = document.querySelectorAll('.crop-marks');
  cropMarks.forEach((marker) => {
    marker.style.display = SDE._showDocxCropMarks ? 'block' : 'none';
  });
  return { hiddenRuns: hiddenRuns.length, cropMarks: cropMarks.length };
};

SDE.toggleHiddenText = async function() {
  SDE._showHiddenDocx = !SDE._showHiddenDocx;
  AppUIStorage.set('sde-show-hidden-docx', String(SDE._showHiddenDocx));
  SDE._updateUrl?.();
  const canRebuild = SDE._isNativeDocx?.() && SDE.STATE.sessionId;
  if (canRebuild) {
    window.AppUINotifications?.show('Re-rendering all DOCX pages…', 'info');
    await SDE.loadPreview?.(-1, {
      sessionId: SDE.STATE.sessionId,
      generation: SDE._openGeneration,
      forceFullRender: true,
    });
    // Live edit has its own document surface. Recreate it from the same
    // full-rendered preview rather than leaving it on the old display state.
    if (SDE.isLiveEditMode?.()) SDE.mountLiveEditWorkspace?.();
  } else {
    SDE._applyDocxDisplayOptions();
    SDE._refreshUI?.();
  }
  const hiddenRuns = SDE._docxHiddenRunCount || 0;
  const action = SDE._showHiddenDocx ? 'shown' : 'hidden';
  const detail = hiddenRuns ? ` (${hiddenRuns} run${hiddenRuns === 1 ? '' : 's'})` : ' — this document has no hidden text';
  window.AppUINotifications?.show(`Hidden text ${action}${detail}`, 'info');
};

SDE.toggleCropMarks = function() {
  SDE._showDocxCropMarks = !SDE._showDocxCropMarks;
  AppUIStorage.set('sde-show-docx-crop-marks', String(SDE._showDocxCropMarks));
  SDE._updateUrl?.();
  const { cropMarks } = SDE._applyDocxDisplayOptions();
  SDE._refreshUI?.();
  const action = SDE._showDocxCropMarks ? 'shown' : 'hidden';
  const detail = cropMarks ? ` (${cropMarks} page${cropMarks === 1 ? '' : 's'})` : ' — open a DOCX preview first';
  window.AppUINotifications?.show(`Crop marks ${action}${detail}`, 'info');
};

// Live edit mode is a dedicated full-workspace editing surface. It does not
// reuse the split-pane editor: that gives native Office documents room for a
// focused formatting toolbar and makes the normal workspace safe to restore.
const liveEditFromUrl = SDE._urlBoolean('live_edit')
  ?? (window.SysDocRuntime?.mode === 'live' ? true : null);
SDE._liveEditMode = liveEditFromUrl == null
  ? false
  : liveEditFromUrl;

SDE.isLiveEditMode = function() {
  return !!SDE._liveEditMode;
};

SDE._applyLiveEditMode = function() {
  const content = document.getElementById('app-content');
  if (!content) return;

  const active = SDE.isLiveEditMode();
  content.classList.toggle('sde-live-edit-mode', active);
  if (active) SDE.mountLiveEditWorkspace?.();
  else SDE.unmountLiveEditWorkspace?.();
  requestAnimationFrame(() => {
    // The regular workspace is freshly mounted after closing Live edit.
    if (!active) {
      SDE._cm?.refresh?.();
      SDE._marpCm?.refresh?.();
      SDE._fitPreviewPages?.(document.getElementById('preview-container'));
    }
  });
};

SDE.toggleLiveEditMode = function() {
  SDE._liveEditMode = !SDE._liveEditMode;
  AppUIStorage.set('sde-live-edit-mode', JSON.stringify(SDE._liveEditMode));
  SDE._updateUrl?.();
  SDE._applyLiveEditMode();
};

SDE.toggleRealtimePreview = function() {
  SDE._realtimePreview = !SDE._realtimePreview;
  AppUIStorage.set('sde-realtime', JSON.stringify(SDE._realtimePreview));
  SDE.DEBOUNCE_MS = SDE._realtimePreview ? 0 : 150;
};

// Apply saved preference on load
if (SDE._realtimePreview) SDE.DEBOUNCE_MS = 0;

SDE.togglePreview = function() {
  const pane = document.querySelector('.pane-preview, .appui-split-secondary');
  if (pane) pane.hidden = !pane.hidden;
};

SDE.toggleProperties = function() {
  const pane = document.querySelector('.pane-properties');
  if (pane) {
    pane.hidden = !pane.hidden;
    // If using multi-split handle, hide/show the adjacent handle too
    const handle = pane.previousElementSibling;
    if (handle && handle.classList.contains('appui-multi-split-handle')) {
      handle.hidden = pane.hidden;
    }
  }
};

SDE.toggleWrap = function() {
  if (SDE._cm) SDE._cm.setOption('lineWrapping', !SDE._cm.getOption('lineWrapping'));
};

SDE.toggleLineNumbers = function() {
  if (SDE._cm) SDE._cm.setOption('lineNumbers', !SDE._cm.getOption('lineNumbers'));
};

SDE.toggleDarkPreview = function() {
  const pane = document.querySelector('.pane-preview');
  if (pane) {
    pane.classList.toggle('dark');
    if (!document.getElementById('sde-dark-style')) {
      const style = document.createElement('style');
      style.id = 'sde-dark-style';
      style.textContent = '.pane-preview.dark { background: #1a1a1a; }\n.pane-preview.dark .page, .pane-preview.dark .slide { box-shadow: 0 2px 12px rgba(0,0,0,0.5); }';
      document.head.appendChild(style);
    }
  }
};

// Tree view preferences (persisted to localStorage, same pattern as sysdoc_converter_dev)
SDE.treePrefs = JSON.parse(AppUIStorage.get('sde-tree-prefs') || 'null') || {
  sortMixed: true,         // true = alphabetical mixed (default), false = dirs first
  alignIndent: true,       // align file/folder names at same indent level
  compactIndent: false,    // use smaller indent per level
  extensions: ['.pptx', '.docx', '.xlsx', '.md'],
};

SDE._saveTreePrefs = function() {
  AppUIStorage.set('sde-tree-prefs', JSON.stringify(SDE.treePrefs));
};

SDE.toggleTreeSortMixed = function() {
  SDE.treePrefs.sortMixed = !SDE.treePrefs.sortMixed;
  SDE._saveTreePrefs();
  SDE._refreshFileTree();
};

SDE.toggleTreeAlignIndent = function() {
  SDE.treePrefs.alignIndent = !SDE.treePrefs.alignIndent;
  SDE._saveTreePrefs();
  SDE._refreshFileTree();
};

SDE.toggleTreeCompactIndent = function() {
  SDE.treePrefs.compactIndent = !SDE.treePrefs.compactIndent;
  SDE._saveTreePrefs();
  SDE._refreshFileTree();
};

SDE.editTreeExtensions = function() {
  const current = SDE.treePrefs.extensions.join(', ');
  const input = prompt('File extensions to show (comma-separated):', current);
  if (input === null) return;
  SDE.treePrefs.extensions = input.split(',').map(s => {
    s = s.trim().toLowerCase();
    return s.startsWith('.') ? s : '.' + s;
  }).filter(s => s.length > 1);
  SDE._saveTreePrefs();
  SDE._refreshFileTree();
};

// File-tree refresh belongs to sidebar-left-tree.js.
