// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
SDE.mountAppStorage = function(shell) {
  SDE.openRemoteSource = async function(src, name, user) {
    try {
      const imported = await SysDocRuntime.importSource(src, name, user);
      SDE._srcOrigin = imported.origin;
      await SDE.openFile(imported.path);
    } catch (error) {
      SDE.renderWelcome();
      shell.setStatus(error.message);
    }
  };

  // Save the current document content back to the fleet file_storage origin it
  // was opened from (?src=). PUT to the same /v1/files/{id} URL (file_storage
  // honours ?user= for identity). Only enabled when opened via ?src.
  SDE.saveToFleet = async function () {
    const o = SDE._srcOrigin;
    if (!o || !o.url) { try { shell.setStatus('Not opened from file storage'); } catch (e) {} return; }
    // Prefer the live CodeMirror value; fall back to the editor's current model.
    let content = null;
    try { content = SDE._cm && SDE._cm.getValue ? SDE._cm.getValue() : null; } catch (e) {}
    if (content == null && SDE.getDocumentText) { try { content = SDE.getDocumentText(); } catch (e) {} }
    if (content == null) { try { shell.setStatus('Nothing to save'); } catch (e) {} return; }
    try {
      const headers = { 'Content-Type': 'text/markdown' };
      if (o.user) headers['X-User'] = o.user;
      const r = await fetch(o.url, { method: 'PUT', headers: headers, body: content });
      if (r.ok) {
        var _msg = 'Saved to file storage: ' + o.name;
        try { shell.setStatus(_msg); } catch (e) {}
        if (window.AppUINotifications) AppUINotifications.show(_msg, 'success');
      } else {
        const t = await r.text();
        var _err = 'Save to file storage failed (' + r.status + ')';
        try { shell.setStatus(_err); } catch (e) {}
        if (window.AppUINotifications) AppUINotifications.show(_err, 'error');
        (window.AppUILogger?.console('documents/sysdoc_converter') || console).error('Save to file storage failed', r.status);
      }
    } catch (e) {
      try { shell.setStatus('Save to file storage error'); } catch (_e) {}
      if (window.AppUINotifications) AppUINotifications.show('Save to file storage error', 'error');
      (window.AppUILogger?.console('documents/sysdoc_converter') || console).error(e);
    }
  };

  // Open a file identified by its STORAGE PATH (fleet convention), resolving the
  // owning file-storage account (shared `common` for sysdoc_editor/… ,
  // plantuml_python/… or templates/… paths; otherwise the user's own storage),
  // then feeding its download URL through the existing src import pipeline. This
  // lets the Live editor resume a routed path (?appui.sysdoc_live.file=<path>)
  // the same way the Viewer/Markdown surfaces do — served by storage, not a
  // hardcoded src= URL.
  SDE.openStoragePath = async function (path) {
    if (!path) return;
    if (!(window.AppUIFileBackend && AppUIFileBackend.fileStorage)) { SDE.renderWelcome(); return; }
    const base = (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : (window.SysDocRuntime && window.SysDocRuntime.base) || '');
    // ABSOLUTE + OWNER-QUALIFIED path (``<owner>/<relpath>``): first segment is
    // the account, remainder is read via that account's backend. Legacy
    // unqualified paths are inferred from the known shared prefixes.
    const me = (window.AppUIAccount && AppUIAccount.user && AppUIAccount.user()) || 'alice';
    const slash = path.indexOf('/');
    let owner = slash > 0 ? path.slice(0, slash) : '';
    let rel = slash > 0 ? path.slice(slash + 1) : path;
    if (!(owner === 'common' || owner === me)) {
      const isCommon = /^(sysdoc_editor|plantuml_python)\//.test(path) || path.indexOf('templates/') >= 0;
      owner = isCommon ? 'common' : me;
      rel = path;
    }
    const acct = owner;
    const be = AppUIFileBackend.fileStorage({ user: function () { return acct; }, base: base });
    try { if (window.AppUIDaemonPorts && AppUIDaemonPorts.resolve) AppUIDaemonPorts.resolve('apps/file_storage'); } catch (e) {}
    let tries = 0;
    (async function attempt() {
      tries++;
      try {
        const meta = await Promise.resolve(be.fileMeta ? be.fileMeta({ path: rel, name: rel.split('/').pop() }) : null);
        if (meta && meta.id) {
          // file_storage is reachable from the browser at its PAGE path (its
          // manifest page_api proxy through :9090), NOT the raw daemon port.
          const dl = '/pages/file/file_storage/v1/files/' + meta.id + '?user=' + encodeURIComponent(acct);
          SDE.openRemoteSource(dl, rel.split('/').pop(), acct);
          return;
        }
      } catch (e) { /* retry */ }
      if (tries <= 6) setTimeout(attempt, 400 * tries);
      else SDE.renderWelcome();
    })();
  };

};
