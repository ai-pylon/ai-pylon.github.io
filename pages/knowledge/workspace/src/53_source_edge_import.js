  // Local Edge capture and sequential asset persistence for Add Source.
  function _importSourceViaEdge({ payload, connectedNow, dlg, status, fetch, _workspaceReady, _guestScratchBackend, jpost, refreshSources, state }) {
              var wurl = payload.origin;
              var nm = (payload.name || "").trim() || (wurl.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() || "page") + ".html";
              if (!/\.html?$/i.test(nm)) nm += ".html";
              var EDGE_DAEMON = (window.EDGE_COOKIE_DAEMON || "http://127.0.0.1:8771");
              var _stem = nm.replace(/\.html?$/i, "");   // images land in <stem>_files/
              status("fetching via local Edge …");
              fetch(EDGE_DAEMON + "/fetch?url=" + encodeURIComponent(wurl) + "&assets=" + encodeURIComponent(_stem), { method: "GET" })
                .then(function (r) { return r.json(); })
                .then(function (fr) {
                  if (!(fr && fr.ok && fr.html)) { throw new Error((fr && fr.error) || "fetch failed — is the Edge daemon running? (py -3 edge_capture.py)"); }
                  var b64 = window.AppUIFileUtils.textToBase64(fr.html);
                  var destPre = (payload.dest_folder ? payload.dest_folder.replace(/\/+$/, "") + "/" : "");
                  var rel = destPre + nm;
                  var _assets = (fr.assets && fr.assets.length) ? fr.assets : [];
                  // Write the main .html, THEN each asset into <stem>_files/.
                  // Target the REAL workspace whenever one is ready — that
                  // includes a SELF-FS local workspace (not just an SSH session).
                  // Previously this keyed on connectedNow (SSH-only), so a
                  // self-FS user's import silently went to the pod GUEST SCRATCH
                  // instead of their workspace folder — "fetched" but no file in
                  // the workspace (the reported bug).
                  var _toWorkspace = (typeof _workspaceReady === "function") ? _workspaceReady() : connectedNow;
                  function _writeOne(relPath, bdata) {
                    if (!_toWorkspace) return _guestScratchBackend().write(relPath, bdata, { b64: true });
                    var _an = relPath.split("/").pop();
                    var _ad = relPath.slice(0, relPath.lastIndexOf("/"));
                    return jpost("/v1/ws/add-source", { kind: "upload", name: _an, dest_folder: _ad, data_b64: bdata })
                      .then(function (rr) { if (!(rr.ok && rr.j && rr.j.ok)) throw new Error((rr.j && rr.j.error) || "save failed"); });
                  }
                  return _writeOne(rel, b64).then(function () {
                    // write assets sequentially (bounded set) so we don't flood
                    var i = 0;
                    function _next() {
                      if (i >= _assets.length) return { guest: !_toWorkspace, rel: rel, assets: _assets.length };
                      var a = _assets[i++];
                      status("saving asset " + i + "/" + _assets.length + " …");
                      return _writeOne(destPre + a.rel, a.b64).then(_next, _next);   // best-effort per asset
                    }
                    return _next();
                  });
                })
                .then(function (res) {
                  status("⚡ fetched via local Edge → " + res.rel + (res.assets ? (" (+" + res.assets + " assets)") : ""));
                  dlg.close();
                  var _reveal = res.rel;
                  // Refresh the sources badges, then FORCE a tree re-list +
                  // reveal. renderWorkspace alone is NOT enough: on an unchanged
                  // shape it deliberately skips re-listing (it only re-attaches
                  // the cached tree), so a freshly-written file stayed hidden.
                  // state._wsFe.refresh() is the real re-list (same as the Refresh
                  // action); expandTo then opens the path to the new .html.
                  Promise.resolve(refreshSources && refreshSources()).then(function () {
                    try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(); } catch (e) {}
                    // expandTo after a tick so refresh()'s re-list has applied.
                    setTimeout(function () {
                      try { if (state._wsFe && state._wsFe.expandTo && _reveal) state._wsFe.expandTo(_reveal); } catch (e) {}
                    }, 250);
                  }).catch(function () {});
                })
                .catch(function (e) { dlg.error(e.message || "local Edge fetch failed"); });
              return false;
  }
