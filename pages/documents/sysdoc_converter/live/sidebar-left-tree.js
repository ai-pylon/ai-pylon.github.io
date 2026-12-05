SDE._TREE_EXPANDED_STORAGE_KEY = 'sde-tree-expanded-paths';
SDE._isTreePathExpanded = function(path) {
  const saved = AppUI.utils.storage.getJSON(SDE._TREE_EXPANDED_STORAGE_KEY, {});
  const normalized = String(path || '').replace(/\\/g, '/').replace(/\/+$/, '');
  return Array.isArray(saved) ? saved.includes(normalized) : saved?.[normalized] === true;
};
SDE._rememberTreePathExpansion = function(path, expanded) {
  const saved = AppUI.utils.storage.getJSON(SDE._TREE_EXPANDED_STORAGE_KEY, {});
  const state = Array.isArray(saved) ? Object.fromEntries(saved.map(path => [path, true])) : {...saved};
  state[String(path || '').replace(/\\/g, '/').replace(/\/+$/, '')] = !!expanded;
  AppUI.utils.storage.setJSON(SDE._TREE_EXPANDED_STORAGE_KEY, state);
};
SDE.renderFileTree = function(host) {
  const scope = SDE.SidebarUI.begin('files', host), root = SDE.FILE_ROOT;
  if (!scope.current()) return;
  const current = scope.current; scope.current = () => current() && SDE.FILE_ROOT === root;
  host.innerHTML = '<div style="padding:8px"><div style="display:flex;align-items:center;gap:4px;margin-bottom:6px"><strong style="font-size:12px;flex:1">Files</strong><button class="sde-change-root" aria-label="Change file root" title="Change root folder">...</button></div><div id="sde-tree-root" style="font-size:10px;color:#999;margin-bottom:6px;word-break:break-all"></div><div id="sde-tree"></div></div>';
  host.querySelector('#sde-tree-root').textContent = root.split('/').slice(-2).join('/');
  scope.listen(host.querySelector('.sde-change-root'), 'click', () => SDE._changeRoot());
  const saved = AppUI.utils.storage.getJSON(SDE._TREE_EXPANDED_STORAGE_KEY, {});
  const expanded = Array.isArray(saved) ? Object.fromEntries(saved.map(path => [path, true])) : {...saved};
  expanded[root] = true; AppUI.utils.storage.setJSON(SDE._TREE_EXPANDED_STORAGE_KEY, expanded);
  const extensions = SDE.treePrefs?.extensions || ['.pptx', '.docx', '.xlsx', '.md'];
  const backend = {__id: 'sysdoc-live:' + (window.SysDocRuntime?.base || 'platform') + ':' + JSON.stringify(extensions), list: async path => {
    const result = await SDE.callTool('file.ls', {path}, {signal: scope.signal});
    if (!scope.current()) return {entries: [], unavailable: true};
    if (result?._error || result?.error) throw new Error(result.error || result._error);
    return {entries: (result.entries || [])
      .filter(entry => entry.type === 'dir' || extensions.some(ext => String(entry.name || '').toLowerCase().endsWith(String(ext).toLowerCase())))
      .map(entry => ({...entry, path: String(entry.path || path.replace(/\/+$/, '') + '/' + entry.name).replace(/\\/g, '/')}))};
  }};
  const explorer = AppUI.features.FileExplorer.create({container: host.querySelector('#sde-tree'), headerTitle: false,
    roots: [{name: root.split('/').pop() || root, path: root, backend, writable: false}], watchPaths: [],
    storageKey: SDE._TREE_EXPANDED_STORAGE_KEY, toolbarActions: ['refresh'], draggable: false,
    tree: {order: SDE.treePrefs?.sortMixed ? 'mixed' : 'folders-first', compactIndent: !!SDE.treePrefs?.compactIndent},
    onSelect: file => {if (scope.current()) SDE.openFile(file.path);}, contextMenuMode: 'replace',
    contextMenuItems: (node, kind) => scope.current() ? SDE.SidebarUI.menu(scope, SDE._treeContextMenuItems(node.data?.rootBase ?? node.path, node.name, kind === 'file' ? 'file' : 'dir')) : []
  });
  scope.explorer = explorer; scope.add(() => explorer.destroy()); SDE.SidebarUI.watch(scope);
  if (SDE.STATE.currentPath && SDE._pathIsWithin(SDE.STATE.currentPath, root)) {explorer.expandTo(SDE.STATE.currentPath); explorer.setActive(SDE.STATE.currentPath);}
  return () => scope.destroy();
};
SDE._changeRoot = function() {
  const scope = SDE.SidebarUI.get('files'), original = SDE.FILE_ROOT;
  const dialog = AppUI.components.Dialog.prompt('File tree root path:', original, value => {
    if (value && value !== original && (!scope || scope.current()) && SDE.FILE_ROOT === original) SDE.setFileRoot(value);
  });
  scope?.add(() => AppUI.components.Dialog.close(dialog));
};
SDE._refreshFileTree = function() {
  const scope = SDE.SidebarUI.get('files');
  if (scope && !scope.destroyed && scope.host.isConnected) SDE.renderFileTree(scope.host);
};
SDE._adoptTreeRootForPath = function(filePath) {
  if (!filePath || SDE._pathIsWithin(filePath, SDE.FILE_ROOT)) return false;
  SDE.FILE_ROOT = SDE._parentPath(filePath); SDE._treeRootIsAuto = true;
  const host = SDE.SidebarUI.get('files')?.host; if (host) SDE.renderFileTree(host);
  return true;
};
SDE._expandTreeToFile = async function(filePath) {
  if (!filePath || !SDE._pathIsWithin(filePath, SDE.FILE_ROOT)) return;
  const explorer = SDE.SidebarUI.get('files')?.explorer;
  explorer?.expandTo(filePath); explorer?.setActive(filePath);
};
