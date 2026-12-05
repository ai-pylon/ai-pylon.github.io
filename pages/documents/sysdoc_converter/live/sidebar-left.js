/* SysDoc Live left sidebar: common tabs, FileExplorer, and page collection. */
SDE.renderLeftSidebar = function(host) {
  const scope = SDE.SidebarUI.begin('sidebar', host); if (!scope.current()) return;
  const renderOwned = (key, render) => panel => {
    render(panel);
    return () => {const view = SDE.SidebarUI.get(key); if (view?.host === panel) view.destroy();};
  };
  const tabs = AppUI.components.SidebarTabs.create({container: host, storageKey: 'sysdoc-editor-left-tabs', tabs: [
    // Files tab removed: this page supports ON-THE-FLY files only (drag a file
    // onto the page). No file store / tree — upload/management lives in
    // remote-ws + the file/vfs app.
    {id: 'pages', label: 'Pages', render: renderOwned('pages', SDE.renderPageList)},
    {id: 'outline', label: 'Outline', render: SDE.renderOutline}
  ]});
  scope.add(() => tabs.destroy()); SDE.SidebarUI.watch(scope); return () => scope.destroy();
};
