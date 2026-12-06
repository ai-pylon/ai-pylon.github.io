  // Preview recovery for imported references with no downloaded bytes.
  function _createReferencePreview({ path, workspaceRoot, box, esc, name, jpost, state, previewFile, sshUrl, credsDialog }) {
    function _renderFetchNow(refKind, origin) {
      var _folder = "";
      try {
        // the file's workspace-relative folder = dir of the path under the ws root
        var _p = String(path).split("?")[0].replace(/\\/g, "/").replace(/^vfs:\/\//i, "")
                 .replace(/^ssh:\/\/[^/]+\/?/i, "").replace(/^file:\/\/+/i, "");
        var _root = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "")
                 .replace(/\\/g, "/").replace(/\/+$/, "");
        var _pl = _p.toLowerCase(), _rl = _root.toLowerCase();
        var _rel = (_rl && (_pl === _rl || _pl.indexOf(_rl + "/") === 0)) ? _p.slice(_root.length).replace(/^\/+/, "") : _p;
        _folder = _rel.slice(0, _rel.lastIndexOf("/")).replace(/^\/+|\/+$/g, "");
      } catch (e) {}
      var _kindLabel = { [_docKind()]: _docKindLabel() + " document", http: "web document", wiki: "wiki page",
                         gitlab: "GitLab file", gerrit: "Gerrit file", fpt: "FPT item" }[refKind] || "document";
      box.innerHTML =
        '<div style="padding:18px;max-width:640px;margin:0 auto">' +
          '<div style="font-size:13px;font-weight:600;margin-bottom:6px">' + esc(name) + '</div>' +
          '<div class="ws-hint" style="font-size:12px;margin-bottom:12px">This ' + esc(_kindLabel) +
            ' was imported as a link but hasn\u2019t been downloaded yet. Fetch it now ' +
            '(uses your saved credential) to view it.</div>' +
          '<div style="display:flex;align-items:center;gap:10px">' +
            '<button id="ws-fetch-now" class="ai-btn ai-btn-primary" style="font-size:12px">\uD83D\uDCE5 Fetch now</button>' +
            '<span id="ws-fetch-stat" class="ws-hint" style="font-size:11px"></span>' +
          '</div>' +
          '<div class="ws-hint" style="font-size:11px;margin-top:10px;word-break:break-all;opacity:.7">' + esc(origin) + '</div>' +
        '</div>';
      var btn = box.querySelector("#ws-fetch-now");
      var st = box.querySelector("#ws-fetch-stat");
      if (btn) btn.onclick = function () {
        btn.disabled = true;
        if (st) { st.style.color = "var(--accent,#7aa2f7)"; st.textContent = "downloading\u2026"; }
        jpost("/v1/ws/add-source", { kind: refKind, origin: origin, dest_folder: _folder })
          .then(function (rr) {
            var j = (rr && rr.j) || {};
            if (rr.ok || j.ok) {
              if (st) { st.style.color = "var(--color-success,#43b581)"; st.textContent = "downloaded \u2014 opening\u2026"; }
              // the real file now exists (possibly a slightly different name) —
              // prefer the saved source's local path, else re-open the same path.
              var _np = (j.source && (j.source.local_path || j.source.path)) || "";
              try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(); } catch (e) {}
              try {
                state._lastPreviewPath = null;
                if (_np) {
                  var _root2 = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "").replace(/\/+$/, "");
                  var _full = /^[a-z]+:\/\//i.test(_np) ? _np : (_root2 + "/" + String(_np).replace(/^\/+/, ""));
                  previewFile(String(_np).split("/").pop() || name, sshUrl(_full));
                } else {
                  previewFile(name, path);
                }
              } catch (e) { if (st) st.textContent = "downloaded \u2014 reopen the file to view it"; }
            } else if (j.need_cred) {
              btn.disabled = false;
              if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = (j.error || "needs a credential"); }
              // offer the credential manager when available
              try { if (typeof credsDialog === "function" && refKind === _docKind()) credsDialog(_docKind()); } catch (e) {}
            } else {
              btn.disabled = false;
              if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "fetch failed: " + (j.error || rr.status); }
            }
          }).catch(function (e) {
            btn.disabled = false;
            if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "fetch failed: " + (e && e.message); }
          });
      };
    }

    return _renderFetchNow;
  }
