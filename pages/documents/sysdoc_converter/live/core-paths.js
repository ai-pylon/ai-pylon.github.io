// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._normalizePath = function(path) {
  return String(path || '').replace(/\\/g, '/').replace(/\/+$/, '');
};

SDE._parentPath = function(path) {
  const normalized = SDE._normalizePath(path);
  const slash = normalized.lastIndexOf('/');
  return slash > 0 ? normalized.slice(0, slash) : normalized;
};

SDE._pathIsWithin = function(path, root) {
  const normalizedPath = SDE._normalizePath(path).toLowerCase();
  const normalizedRoot = SDE._normalizePath(root).toLowerCase();
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(normalizedRoot + '/');
};

SDE.setFileRoot = function(path) {
  SDE.FILE_ROOT = SDE._normalizePath(path);
  SDE._treeRootIsAuto = false;
  AppUIStorage.set('sde-file-root', SDE.FILE_ROOT);
  SDE._refreshFileTree();
};

SDE._isConvertedSource = function() {
  return SDE.STATE.editorMode === 'converted';
};

SDE._isNativeDocx = function() {
  return SDE.STATE.editorMode === 'docx';
};

SDE._isNativePptx = function() {
  return SDE.STATE.editorMode === 'pptx';
};

SDE._draftPathFor = function(path) {
  return path.replace(/\.(docx|doc|pptx|ppt)$/i, '-editable.marp.md');
};
