/* Deployment adapter shared by every SysDoc editing surface. */
(function(root) {
  'use strict';
  function resolve(href) {
    const url = new URL(href);
    const platform = url.pathname.startsWith('/pages/');
    // AppForge serves the editor AT THE APP ROOT (1:1 with ai-pylon's
    // /pages/documents/sysdoc_editor/): the landing is the app root and the
    // surfaces are /{slug}/{viewer,markdown,live}/ — no extra /editor/ segment.
    // base = the app root (strip an optional trailing /<surface> + /index.html).
    const base = platform ? '' : url.pathname
      .replace(/\/(live|markdown|viewer)(?:\/index\.html)?\/?$/, '')
      .replace(/\/index\.html$/, '')
      .replace(/\/$/, '');
    const editor = platform ? '/pages/documents/sysdoc_editor/' : base + '/';
    const markdown = editor + 'markdown/';
    // pylon-server host: the app is served under /apps/<id>/ and the shared AppUI
    // runtime is served at the ABSOLUTE /appui/ (NOT under the app base). Detect
    // that layout so loader.js/account.js resolve to /appui/* (not a 404 under
    // the app path). AppForge keeps appui under the app base; platform uses /appui/.
    // Match the host prefix too: AppForge mounts pylon-server below /owner/slug.
    // Build from relative segments so the gateway cannot prefix a suffix twice.
    const host = url.pathname.match(/^(.*?)\/apps\/documents\/sysdoc_converter(?:\/|$)/);
    const params = url.searchParams;
    const path = params.get('path') || new URLSearchParams(url.hash.slice(1)).get('path') || params.get('name') || '';
    const route = url.pathname.match(/\/(live|markdown|viewer)(?:\/index\.html)?\/?$/)?.[1];
    const mode = params.get('mode') || (route === 'markdown' ? 'md' : route === 'viewer' ? 'view' : route || '');
    const surface = route || (mode === 'view' ? 'viewer' : /\.(docx?|pptx?)$/i.test(path) ? 'live'
      : /\.(md|marp)$/i.test(path) || ['md', 'template'].includes(mode) || params.has('doc') || params.has('post') ? 'markdown' : mode === 'live' || path ? 'live' : 'landing');
    // pylon-server: the converter's /v1/* HTTP API (convert + STREAMING jobs/SSE)
    // is mounted SAME-ORIGIN on the host's default port at <appBase>/v1 (see the
    // app manifest ``asgi_mounts``). So the API base IS the app page base — the
    // viewer's ``base + '/v1/...'`` lands on the mount. No sidecar, no 2nd port,
    // no CORS.
    let apiBase = base;
    return {platform, base, apiBase, editor, markdown, surface, mode,
      templateScript: editor + 'template.js',
      appui: platform ? '/appui/' : (host ? host[1] : base) + '/' + 'appui/',
      viewer: editor + 'viewer/',
      fileRoot: platform ? 'project:/data/apps/documents/sysdoc_converter_dev/inputs' : '.'};
  }
  const api = {resolve};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.location) {
    Object.assign(api, resolve(root.location.href));
    api.url = (mode, path) => {
      const surface = mode === 'view' ? 'viewer' : ['md', 'template'].includes(mode) || /\.(md|marp)$/i.test(path || '') ? 'markdown' : 'live';
      const url = new URL(api.editor + surface + '/', root.location.origin);
      if (mode === 'template') url.searchParams.set('mode', mode);
      if (path) url.searchParams.set('path', path);
      return url.href;
    };
    api.apiUrl = name => api.base + '/' + 'api/' + name.replace(/\./g, '/');
    api.importSource = async (src, name, user) => {
      name = name || new URL(src, root.location.href).pathname.split('/').pop() || 'document.md';
      const response = await fetch(src);
      if (!response.ok) throw new Error('Could not read source (' + response.status + ')');
      // Platform: the app's /v1/* is proxied through the web gateway at the
      // page path (manifest pylon.page_api), reachable from the browser — the
      // raw daemon port (AppUIDaemonPorts) is NOT (internal only). Use the page
      // base. AppForge: api.base is the app root.
      const base = api.platform ? api.editor.replace(/\/$/, '') : (api.apiBase != null ? api.apiBase : api.base);
      const upload = await fetch(base + '/' + 'v1/uploads?name=' + encodeURIComponent(name), {
        method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: await response.blob(),
      });
      const result = await upload.json();
      if (!upload.ok || !result.input_path) throw new Error(result.error || 'Could not import source');
      return {path: result.input_path, origin: {url: src, name, user: user || ''}};
    };
    root.SysDocRuntime = api;
    root.SYSDOC_BASE = api.apiBase != null ? api.apiBase : api.base;
    root.APPUI_BASE = api.appui;
  }
})(typeof window !== 'undefined' ? window : globalThis);
