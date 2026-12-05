// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
SDE.openAppRoute = function() {
  // Auto-open from URL
  const params = new URLSearchParams(window.location.search);
  const path = params.get('path');
  const routedLive = (window.AppUIRouter && AppUIRouter.create)
    ? AppUIRouter.create('sysdoc_live').get('file') : null;
  if (routedLive) SDE.openStoragePath(routedLive);
  else if (path) SDE.openFile(path);
  else if (params.get('src')) {
    SDE.openRemoteSource(params.get('src'), params.get('name'), params.get('user'));
  } else {
    SDE.renderWelcome();
    if (SysDocRuntime.mode === 'live' && !SDE.isLiveEditMode()) SDE.toggleLiveEditMode();
    if (params.get('mode') === 'template') SDE.showNewDocument();
  }

};
