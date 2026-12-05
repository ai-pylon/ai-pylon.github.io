// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
/* One entry point; format-specific surfaces share source in both deployments. */
(async function() {
  const runtime = SysDocRuntime;
  const script = url => AppUIAssets.loadScript(url);
  const css = url => { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = url; document.head.append(link); };
  if (!runtime.platform) {
    // pylon-server serves each AppUI bundle on-the-fly at /appui/bundle/<name>.js
    // (NOT ai-pylon's pre-built /appui/dist/<name>.bundle.js). Point the loader
    // at that route; loader.js still falls back to the individual /appui/src/*
    // files if a bundle request fails, so this is safe either way.
    window.APPUI_BUNDLES = Object.fromEntries(['foundation', 'shell', 'workspaceComponents', 'contextMenu', 'fileExplorer', 'aiSidebar', 'runtimeServices', 'streamEvents', 'palette', 'textDiff', 'codemirror']
      .map(name => [name, runtime.appui + 'bundle/' + name + '.js']));
  }
  window.AppUIReady = AppUIAssets.load('foundation', 'shell', 'workspaceComponents', 'contextMenu',
    'fileExplorer', 'aiSidebar', 'sidebarDock', 'notifications', 'runtimeServices', 'documentEditors',
    ...(runtime.platform ? ['palette', 'daemonStatus'] : []));
  await window.AppUIReady;
  if (!runtime.platform) {
    // The packaged services run in process and share the deployment origin.
    AppUIDaemonPorts.urlAsync = async () => location.origin + runtime.base;
    AppUIDaemonPorts.url = () => location.origin + runtime.base;
  }
  if (runtime.surface === 'viewer') {
    css(runtime.editor + 'viewer/style.css');
    await AppUIAssets.loadModule(runtime.editor + 'viewer/app.js?v=20261107.7');
    return;
  }
  css(runtime.appui + 'lib/codemirror/codemirror.min.css');
  css(runtime.appui + 'lib/codemirror/addon-foldgutter.min.css');
  const cmFiles = async () => {
    for (const name of ['codemirror.min', 'addon-overlay.min', 'addon-foldcode.min', 'addon-foldgutter.min',
      'addon-indent-fold.min', 'addon-markdown-fold.min', 'mode-xml.min', 'mode-yaml.min',
      'mode-markdown.min', 'mode-gfm.min', 'mode-yaml-frontmatter.min']) {
      await script(runtime.appui + 'lib/codemirror/' + name + '.js');
    }
  };
  // one request for the 11 CodeMirror files where the host serves the 'codemirror' AppUI bundle; else file by file
  if (runtime.platform) await cmFiles();
  else await AppUIAssets.load('codemirror').then(() => { if (!window.CodeMirror) return cmFiles(); }, cmFiles);
  if (runtime.surface === 'markdown') {
    await AppUIAssets.load('streamEvents');
    css(runtime.markdown + 'style.css');
    css(runtime.markdown + 'features/diff.css');
    for (const name of ['source', 'features/marp-document', 'features/marp-syntax', 'features/extensions',
      'features/graph', 'features/writing', 'features/diff', 'workspace', 'outline', 'files-sidebar', 'onthefly', 'editor-services', 'preview', 'editor']) {
      if (name === 'editor') await AppUIAssets.loadModule(runtime.markdown + name + '.js?v=3');
      else if (name === 'workspace') await AppUIAssets.loadModule(runtime.markdown + name + '.js?v=3');
      else if (name === 'features/writing') await AppUIAssets.loadModule(runtime.markdown + name + '.js?v=3');
      else await script(runtime.markdown + name + '.js');
    }
    await script(runtime.templateScript);
  } else {
    await AppUIAssets.load('palette');
    css(runtime.editor + 'live/style.css');
    // live/modules.json is the ONE module list: the host bundles it (manifest page_assets sources_file) and the
    // file-by-file path below (ai-pylon v1, or a failed bundle request) reads the same file.
    const loadModules = async () => {
      const list = await fetch(runtime.editor + 'live/modules.json').then(r => r.json());
      for (const file of list) await script(runtime.editor + file);
    };
    if (runtime.platform) await loadModules();
    else await script(runtime.editor + 'live/modules.bundle.js').catch(loadModules);
    await script(runtime.editor + 'live/app.js');
  }
})().catch(error => {
  document.getElementById('app-statusbar').textContent = 'Could not open editor: ' + error.message;
  (window.AppUILogger?.console('documents/sysdoc_converter') || console).error(error);
});
