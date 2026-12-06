  // Browse folder selection and URL ownership policy.
  function _createBrowseFolderSelection({ wsbe, localStorage, sshUrl, _openFolderTable, getRoots, setCwd }) {
    return function (node) {
          // #last-root: remember which ROOT this folder belongs to so the NEXT
          // load expands only this (last-used) root, others collapsed. Only
          // persist when the owning root is resolvable (no "wsfolder" fallback —
          // that re-pinned local on any prefix-less node → local always expanded).
          try {
            var _np0 = String((node && node.path) || "");
            var _rm = /^__root(\d+)(?:\/|$)/.exec(_np0);
            var _rpfx = _rm ? ((getRoots() && getRoots()[parseInt(_rm[1], 10)] || {}).routePrefix) : null;
            if (_rpfx) localStorage.setItem("remote-ws.lastRoot", _rpfx);
          } catch (e) {}
          // Remember the highlighted workspace folder (workspace-relative,
          // __rootN/ prefix stripped) so Save-to-folder defaults there.
          try {
            var p = String((node && node.path) || "").replace(/^__root\d+\//, "").replace(/^__root\d+$/, "");
            setCwd(p.replace(/^\/+|\/+$/g, ""));
          } catch (e) { setCwd(""); }
          // ALSO open the folder-summary table in the preview pane. The tree's
          // own single-click still expands/collapses the folder (component
          // behavior); this is an ADDITIONAL action on the same click. GitLab
          // link folders (virtual) are skipped — they expand to repo contents.
          try {
            if (node && node.data && node.data.gitlabLink) return;
            var _d = (node && node.data) || {};
            // Skip GROUPING nodes that have no single listable folder url:
            //  • a VFS transport CATEGORY ("gitlab"/"ssh"/…) — a grouping, not a dir
            //  • the Providers / VFS / VIS GROUP roots
            //  • the "＋ add endpoint" leaf
            //  • VIS nodes (vis:// — previewed via the vis content op, not a folder table)
            var _nbid2 = (_d.backendRef && _d.backendRef.__id) || "";
            // Detect a VIS node by ANY reliable signal: the group backend id
            // ("vfs:ep:vis"), the data flags (vis/visGroup/endpoint:vis — present
            // on the group root + deep nodes built via _buildEpChildNode), OR a
            // vis:// path (a FIRST-LEVEL provider node loses data.vis in the
            // shared explorer's native expansion, so the path is the only tell).
            // A VIS node is NOT a VFS folder — it must never hit /v1/vfs/list-tree
            // (the reported 404 on clicking a VIS node in the tree).
            var _npv = String((node && node.path) || "").replace(/^__root\d+\//, "");
            var _isVisNode = _nbid2 === "vfs:ep:vis" || _d.vis || _d.visGroup ||
              _d.endpoint === "vis" || /^vis:\/\//i.test(_npv);
            var _isGroupOrCat = _d.transportRoot || _d.providerGroup || _d.visGroup ||
              _d.addTransport || _isVisNode ||
              (_d.endpoint === "transport_cat");
            if (_isGroupOrCat) {
              // For a VIS node (not the group root), PREVIEW it in the pane
              // instead of doing nothing — a single click on a VIS dir should
              // show its node view (children list), mirroring a folder summary.
              try {
                if (_isVisNode && !_d.visGroup && /^vis:\/\//i.test(_npv) &&
                    typeof _visPreviewInPane === "function") {
                  _visPreviewInPane((node && node.name) || _npv, _npv.replace(/\/+$/, ""));
                }
              } catch (e) {}
              return;
            }
            // A LEGACY gitlab/gerrit code-server endpoint HOST node: its "folder
            // contents" are the pinned repos (from the endpoint backend's list),
            // NOT a /v1/vfs/list-tree folder. Open the folder table with a
            // listVia that routes through the VFS group backend at this host's
            // path, so the repos render as rows (and drilling lists a repo tree).
            var _ep3 = _d.endpoint;
            if ((_ep3 === "gitlab" || _ep3 === "gerrit") && _d.backendRef) {
              // The VFS https handler now lists a gitlab/gerrit host as a real
              // directory (ad-hoc transport dispatch), so open it as a NORMAL vfs
              // folder: build the clean vfs://https://<host> url and let
              // _openFolderTable list it via /v1/vfs/list-tree. No page-side
              // code-server special-casing — browsing/drill/deep-link all use the
              // standard VFS path, and the URL is the clean https:// form.
              try {
                var _np3 = String((node && node.path) || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
                var _hostName = (_np3.split("/")[1]) || "";
                if (_hostName) _openFolderTable("vfs://https://" + _hostName, (node && node.name) || _hostName);
              } catch (e) {}
              return;
            }
            // other code-server (e.g. a direct vfs:codesrv backend) → skip.
            if (/^vfs:codesrv:/.test(_nbid2)) return;
            // An ALIAS node (endpoint="alias", path vfs://alias://<name>): open
            // the folder table with its OWN vfs://alias:// url so the server
            // resolves the alias + lists its target. Do NOT fall through to the
            // generic branch below — that runs the node through `wsbe`'s
            // sshUrl/absPath (the local-FS backend), which mis-parses
            // "alias://devhost" as a local path and drive-mangles it to "s:/" (the
            // reported ?vfs=s:/ bug). The alias node carries no backendRef, so it
            // must be special-cased here.
            var _npAlias = String((node && node.path) || "").replace(/^__root\d+\//, "");
            if (/^vfs:\/\/alias:\/\//i.test(_npAlias) || _d.endpoint === "alias") {
              var _au = /^vfs:\/\/alias:\/\//i.test(_npAlias) ? _npAlias
                      : ("vfs://alias://" + String(_d.aliasName || (node && node.name) || "").replace(/^\/+/, ""));
              try { _openFolderTable(_au.replace(/\/+$/, ""), (node && node.name) || "alias"); } catch (e) {}
              return;
            }
            // For everything else (local folders, ssh folders, mount endpoints,
            // provider nodes) derive the node's real vfs:// url via its backend
            // and open the folder table — but ONLY if we get a real vfs:// url.
            var _fsbe = (node && node.data && (node.data.backendRef || node.data.backend)) || wsbe;
            var _durl = _fsbe.sshUrl ? _fsbe.sshUrl(node) : ((_fsbe.absPath ? sshUrl(_fsbe.absPath(node)) : null));
            if (_durl && /^vfs:\/\//.test(String(_durl))) _openFolderTable(_durl, (node && node.name) || "folder");
          } catch (e) {}
        };
  }
  function _createBrowseUrlResolver({ getRoots }) {
    return function (url) {
          try {
            var u = String(url || "");
            var roots = getRoots() || [];
            // Endpoint url → match an ssh/gitlab/gerrit/instance root by host.
            var _m = /^(?:vfs:\/\/)?(ssh|gitlab|gerrit|https?):\/\/([^/]+)(\/.*)?$/i.exec(u);
            if (_m && !/^vfs:\/\/[A-Za-z]:\//i.test(u)) {
              var _host = (_m[2] || "").toLowerCase();
              var _tail = (_m[3] || "").replace(/^\/+/, "");
              for (var i = 0; i < roots.length; i++) {
                var r = roots[i], ep = r && r.data && r.data.endpoint;
                if (!ep || ep === "local") continue;
                var rh = String((r.data && r.data.epHost) || "").toLowerCase().replace(/^https?:\/\//, "");
                if (rh && (rh === _host || _host.indexOf(rh) === 0 || rh.indexOf(_host) === 0)) {
                  return { prefix: r.routePrefix, rel: _tail };
                }
              }
              // ssh / gitlab / gerrit endpoints are now FOLDED under the VFS
              // group (routePrefix "eptransports"), not top-level epHost roots.
              // Resolve to the group path "eptransports/<kind>/<host>" so a
              // deep-link / reveal descends into VFS → <kind> → <host>.
              var _scheme = (_m[1] || "").toLowerCase();
              var _kind = (_scheme === "ssh") ? "ssh"
                : (/gerrit/i.test(_host) || _scheme === "gerrit") ? "gerrit"
                : (/gitlab/i.test(_host) || _scheme === "gitlab") ? "gitlab" : "";
              if (_kind) {
                var _vfsRoot = null;
                for (var j2 = 0; j2 < roots.length; j2++) {
                  if (roots[j2] && roots[j2].routePrefix === "eptransports") { _vfsRoot = roots[j2]; break; }
                }
                if (_vfsRoot) return { prefix: "eptransports", rel: _kind + "/" + _host + (_tail ? "/" + _tail : "") };
              }
              return null;   // an endpoint url with no matching root → don't reveal
            }
            // Self-FS drive url → the local root (routePrefix 'wsfolder').
            var _dm = /^(?:vfs:\/\/)?([A-Za-z]:\/.*)$/.exec(u.replace(/^vfs:\/\//i, ""));
            if (_dm) {
              var _rel = _dm[1].replace(/^[A-Za-z]:\//, "").replace(/^\/+/, "");
              return { prefix: "wsfolder", rel: _rel };
            }
            return null;
          } catch (e) { return null; }
        };
  }
