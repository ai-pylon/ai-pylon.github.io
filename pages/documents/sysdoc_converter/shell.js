/* Shared AppUI shell for the Live, Markdown and Viewer pages. */
(async function() {
  const pageAssetVersion = '20261101.2';
  document.body.innerHTML = `

  <nav id="app-menubar" class="ai-app-menu" aria-label="Application menu"></nav>
  <div id="app-main" class="ai-app-main">
    <aside id="app-left" class="ai-app-left" aria-label="Document structure"></aside>
    <main id="app-content" class="ai-app-content content-layout" aria-label="Editor">
      <div id="app-content-top" class="content-top"></div>
      <div id="app-content-body" class="content-body"></div>
      <div id="app-content-bottom" class="content-bottom"></div>
    </main>
    <aside id="app-right" class="ai-app-right" aria-label="Properties"></aside>
  </div>
  <footer id="app-statusbar" class="ai-app-status" aria-label="Status"></footer>

  `;
  for (const [name, value] of Object.entries({'data-page-id':'sysdoc_editor','data-page-title':'SysDoc Editor','data-left-sidebar':'true','data-left-width':'220','data-right-sidebar':'true','data-right-width':'280','data-statusbar':'true'})) document.body.setAttribute(name,value);
  await new Promise((resolve, reject) => {
    const loader = document.createElement('script');
    loader.src = APPUI_BASE + 'loader.js?v=' + pageAssetVersion;
    loader.onload = resolve;
    loader.onerror = () => reject(new Error('Failed to load AppUI script: ' + loader.src));
    document.head.append(loader);
  });
  AppUIAssets.loadCss();
  // File upload/management + the fleet account control are owned by remote-ws +
  // the file/vfs app — NOT this converter page. Skip loading account.js /
  // files-panel.js (and their file-storage probes); keep only the converter
  // bootstrap. zip-util stays (the viewer's converted-bundle read/download).
  try { await AppUIAssets.loadScript(SysDocRuntime.viewer + 'zip-util.js?v=' + pageAssetVersion); } catch (e) { /* non-fatal */ }
  await AppUIAssets.loadScript(SysDocRuntime.editor + 'bootstrap.js?v=' + pageAssetVersion);
})().catch(error => { document.getElementById('app-statusbar').textContent = 'Could not load SysDoc: ' + (error?.message || String(error)); (window.AppUILogger?.console('documents/sysdoc_converter') || console).error(error); });















