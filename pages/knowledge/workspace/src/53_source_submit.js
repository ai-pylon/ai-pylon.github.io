  function _friendlyUploadErr(msg) {
    var s = String(msg || "");
    if (/self-FS is read-only/i.test(s)) {
      return "This folder is not a registered workspace (self-FS is read-only). Register it as a workspace first, or set REMOTE_WS_SELF_FS_WRITE=1.";
    }
    return s;
  }

  // Add Source submission, storage routing, refresh/reveal and credential recovery.
  function _submitSource({ dlg, uploadFolder, status, state, renderWorkspace, _importSourceViaEdge, fetch, _workspaceReady, _guestScratchBackend, jpost, refreshSources, _refreshWsFolderAfterMount, previewFile, workspaceRoot, saveWikiCredDialog, addSourceDialog, applyIdentity, signInDialog }) {
            var payload = dlg._gather();
            if (payload.kind === "folder") {
              if (!payload.folder_files || !payload.folder_files.length) { dlg.error("Choose a folder to upload."); return false; }
              uploadFolder(payload.dest_folder, payload.name, payload.folder_files, {
                onDone: function (n) { status("uploaded folder: " + payload.name + " (" + n + " files)"); dlg.close();
                  state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} } },
                onError: function (msg) { dlg.error(_friendlyUploadErr(msg) || "folder upload failed"); },
                onProgress: function (d, t) { status("uploading folder " + d + "/" + t + " …"); },
              });
              return false;
            }
            if (payload.kind !== "upload" && !payload.origin) { dlg.error("Provide the source origin."); return false; }
            if (payload.kind === "upload" && !payload.data_b64) { dlg.error("Choose a file to upload."); return false; }
            var connectedNow = !!(state.user && state.user !== "guest" && state.vfs);
            // the workspace is usable without an SSH session too (a local / self-FS workspace): an upload must then land in
            // the folder the destination picker showed, not in the Guest scratch (the same fix the Edge import got)
            var _wsReady = (typeof _workspaceReady === "function") ? _workspaceReady() : connectedNow;
            // CONNECTOR-DRIVEN web fetch. Precedence offered to the user:
            // remote (full auth) → pod (public web) → local (your Edge session).
            // Only the LOCAL tier is handled here in the browser (fetch via the
            // cookie daemon, then land through the upload path); remote/pod flow
            // to the normal /v1/ws/add-source resolver below.
            var _isWeb = (payload.kind === "webedge" || payload.kind === "http");
            var _conn = payload.connector || (payload.kind === "webedge" ? "local" : "remote");
            if (_isWeb && _conn === "local") {
              return _importSourceViaEdge({ payload, connectedNow, dlg, status, fetch, _workspaceReady, _guestScratchBackend, jpost, refreshSources, state });
            }
            // UN-connected upload → write straight into the pod-local GUEST
            // scratch (no SSH, no manifest). Connected (or non-upload) → the
            // remote add-source resolver.
            if (payload.kind === "upload" && !_wsReady) {
              var rel = (payload.dest_folder ? payload.dest_folder.replace(/\/+$/, "") + "/" : "") + payload.name;
              status("uploading to Guest …");
              _guestScratchBackend().write(rel, payload.data_b64, { b64: true }).then(function () {
                status("uploaded to Guest: " + rel);
                dlg.close();
                state._wsFeShape = null;
                if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
              }).catch(function (e) { dlg.error(e.message || "upload failed"); });
              return false;
            }
            status("adding " + payload.kind + " source …");
            jpost("/v1/ws/add-source", payload).then(function (r) {
              if (r.ok && r.j && r.j.ok) {
                var s = r.j.source || {};
                status("added: " + (s.local_path || s.name || payload.kind));
                // a partial import (e.g. wiki images that need a browser login) says so
                if (r.j.note) { try { window.AppUIToast && AppUIToast.warn ? AppUIToast.warn(esc(r.j.note), 9000) : status(r.j.note); } catch (e) {} }
                dlg.close();
                refreshSources().then(function () {
                  state._wsFeShape = null;
                  if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
                  // TODO #2: also rebuild the Workspace tab (its private _recent +
                  // _wfLinks overlay don't refresh on their own) so the new source
                  // shows there too without a reload. Browse reveal/preview below
                  // is unchanged.
                  try { if (typeof _refreshWsFolderAfterMount === "function") _refreshWsFolderAfterMount(); } catch (e) {}
                  // CROSS-WORKSPACE aware reveal/preview: when dest_folder was an
                  // ABSOLUTE path into a NON-active registered workspace, the file
                  // lives under THAT workspace (not workspaceRoot()). Resolve the
                  // owning workspace from the registry by path-prefix so we reveal
                  // + preview the correct absolute location.
                  var _destAbs = String(payload.dest_folder || "");
                  var _isAbsDest = /^[A-Za-z]:[\\/]/.test(_destAbs) || _destAbs.charAt(0) === "/" || _destAbs.slice(0, 2) === "//";
                  var _ownWs = null;
                  if (_isAbsDest) {
                    var _dn = _destAbs.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
                    (state._wsRegistry || []).forEach(function (w) {
                      var _wp = String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
                      if (_wp && (_dn === _wp || _dn.indexOf(_wp + "/") === 0)) { if (!_ownWs || _wp.length > String(_ownWs._wpLen || 0)) { _ownWs = w; _ownWs._wpLen = _wp.length; } }
                    });
                  }
                  if (_ownWs && s.local_path) {
                    // Reveal under the owning workspace's root. goToPath resolves
                    // the routePrefix (ws-<id>) to the right root; expandTo is a
                    // raw tree-key passthrough, so use goToPath for the prefix
                    // form and fall back to expandTo on the real relpath.
                    var _lp2 = s.local_path.replace(/^\/+/, "");
                    try {
                      if (state._wsFe && state._wsFe.goToPath) state._wsFe.goToPath("ws-" + _ownWs.id + "/" + _lp2);
                      else if (state._wsFe && state._wsFe.expandTo) state._wsFe.expandTo(_lp2, { includeSelf: true });
                    } catch (e) {}
                    try {
                      var _fileKind2 = (payload.kind === _docKind() || payload.kind === "wiki" || payload.kind === "http" || payload.kind === "upload");
                      if (_fileKind2) {
                        var _nm2 = (s.name || s.local_path.split("/").pop()) || "";
                        var _wsAbs = String(_ownWs.path || "").replace(/\\/g, "/").replace(/\/+$/, "") + "/" + s.local_path.replace(/^\/+/, "");
                        previewFile(_nm2, "vfs://" + _wsAbs);
                      }
                    } catch (e) {}
                    return;
                  }
                  if (state._wsFe && state._wsFe.expandTo && s.local_path) { try { state._wsFe.expandTo(s.local_path); } catch (e) {} }
                  // AUTO-PREVIEW the freshly imported DOCUMENT (docstore/http/wiki/
                  // upload land a single file) so the user sees it immediately —
                  // gitlab/path land a DIRECTORY (nothing single to preview), so
                  // skip those. Best-effort; the reveal above still happens.
                  try {
                    var _fileKind = (payload.kind === _docKind() || payload.kind === "wiki" ||
                                     payload.kind === "http" || payload.kind === "upload");
                    if (_fileKind && s.local_path) {
                      var _nm = (s.name || s.local_path.split("/").pop()) || "";
                      var _abs = workspaceRoot().replace(/\/$/, "") + "/" + s.local_path.replace(/^\/+/, "");
                      previewFile(_nm, "vfs://" + state.host + _abs);
                    }
                  } catch (e) { /* best-effort */ }
                });
              } else if (r.j && r.j.need_cred) {
                var _m = (r.j && r.j.error) || "Credential required — connect (sign in) first.";
                dlg.error(_m);
                if (window.AppUI && AppUI.toast) AppUI.toast(_m, "warn");
                // A WIKI add with no credential → offer to save a bot password to
                // the remote ~/.netrc, then retry the add.
                if (payload.kind === "wiki") {
                  var _wh = "";
                  try { _wh = new URL(payload.origin).host; } catch (e) {}
                  try { dlg.close(); } catch (e) {}
                  saveWikiCredDialog(_wh, function () { addSourceDialog("wiki"); });
                  return;
                }
                // The pod lost the in-RAM cred (restart/idle) though the browser
                // still shows connected → drop the stale UI state + offer reconnect.
                if (r.j.session_expired) {
                  try { applyIdentity({ user: null, host: state.host, connected: false }); } catch (e) {}
                  try { dlg.close(); } catch (e) {}
                  if (typeof signInDialog === "function") { try { signInDialog(); } catch (e) {} }
                }
              }
              else {
                var _e = _friendlyUploadErr((r.j && r.j.error) || ("failed (" + r.status + ")"));
                dlg.error(_e);
                if (window.AppUI && AppUI.toast) AppUI.toast("Add source failed: " + _e, "error");
              }
            }).catch(function (e) { dlg.error(e.message); });
  }
