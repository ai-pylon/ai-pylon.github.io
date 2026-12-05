// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
/* Compose the Live editor from its page-owned AppUI modules. */
(function() {
  'use strict';
  SDE._appRuntime?.destroy();
  const config = SDE.createAppConfig();
  const shell = AppUI.createApp(config);
  SDE._shell = shell;
  Object.defineProperty(SDE, 'shell', {configurable: true, get: () => SDE._shell});
  SDE._menu = config.menu;
  SDE._runCommand = id => config.onAction(null, id);
  SDE.mountAppStorage(shell);
  const lifetime=SDE.mountAppRuntime();
  lifetime.add(()=>shell.destroy());
  // On-the-fly: page-wide document drop (upload -> open session). No managed FS.
  try { SDE.mountFileDrop && SDE.mountFileDrop(lifetime); } catch (e) { console.error('drop mount failed', e); }
  SDE.openAppRoute();
})();
