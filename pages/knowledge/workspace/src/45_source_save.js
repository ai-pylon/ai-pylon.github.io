  function _saveToWorkspace(filename, content, statEl) {
    if (!_workspaceReady()) { if (statEl) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "workspace not available — connect to the remote, or run locally"; } return; }
    var defFolder = (state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
    _dlgOpen({
      title: "Save to workspace", width: 480,
      render: function (body, dlg) {
        body.innerHTML =
          '<label class="ai-dialog-field"><span class="ai-dialog-label">File name</span>' +
          '<input id="sv-name" class="ai-input" value="' + esc(filename) + '"></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Destination folder</span></label>' +
          '<div id="sv-pick"></div>' +
          '<div id="sv-stat" class="ws-hint" style="margin-top:6px"></div>';
        var nameEl = body.querySelector("#sv-name"), svStat = body.querySelector("#sv-stat");
        var pick = _folderPicker(body.querySelector("#sv-pick"), defFolder);
        dlg._save = function () {
          var nm = (nameEl.value || "").trim();
          if (!nm) { svStat.style.color = "var(--color-danger,#ed4245)"; svStat.textContent = "enter a file name"; return false; }
          var dir = pick.get();
          var rel = (dir ? dir + "/" : "") + nm;
          _doSaveToWorkspace(rel, content, statEl || svStat);
          return true;
        };
      },
      actions: [
        { label: "Save", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
        { label: "Cancel" }
      ]
    });
  }

  // The actual write + tree refresh (shared; takes a workspace-relative path).
  function _doSaveToWorkspace(rel, content, statEl) {
    rel = String(rel || "").replace(/^__root\d+\//, "").replace(/^\/+/, "");
    if (!rel) return;
    var wsRoot = String(workspaceRoot() || "").replace(/\/+$/, "");
    var absPath = rel.charAt(0) === "/" ? rel : (wsRoot ? wsRoot + "/" + rel : "/" + rel);
    var url = sshUrl(absPath);
    if (statEl) { statEl.style.color = ""; statEl.textContent = "saving " + rel + "…"; }
    jpost("/v1/vfs/write", { url: url, content: content }).then(function (r) {
      if (r.ok && r.j && !r.j.error) {
        if (statEl) { statEl.style.color = "var(--color-success,#43b581)"; statEl.textContent = "✓ saved " + rel; }
        status("saved " + rel);
        var _parent = rel.indexOf("/") >= 0 ? rel.slice(0, rel.lastIndexOf("/")) : "";
        try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(_parent); } catch (e) {}
        try { if (state._fe && state._fe.refresh) state._fe.refresh(); } catch (e) {}
        try { if (_wfFe && _wfFe.refresh) _wfFe.refresh(_parent); } catch (e) {}
      } else if (statEl) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "save failed: " + ((r.j && r.j.error) || r.status); }
    }).catch(function (e) { if (statEl) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "save failed: " + e.message; } });
  }
  // Suggest a filename from a service + resource (+ the parsed JSON when we have
  // it). FPT → "<mainReqIdentity> - <itemName>.json" from the fetched fields (a
  // human-meaningful name), falling back to fpt-<id>.json when those fields
  // aren't present. ``obj`` is the parsed service JSON (optional).
  function _fsSafe(s) {
    // Filesystem-safe segment: drop path separators + characters that break
    // shells/filesystems; collapse whitespace; trim. Keep it readable (spaces +
    // dashes allowed, since the user asked for "A - B.json").
    return String(s == null ? "" : s)
      .replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ")
      .replace(/\s+/g, " ").trim().slice(0, 120);
  }
  function _suggestName(svc, resource, ext, obj) {
    var r = String(resource || "").trim();
    var idm = r.match(/(\d{3,})/);
    if (svc === "fpt") {
      // Prefer the human fields from the fetched item. The FPT API nests the
      // item under backlogItem (filtered) or returns it flat — check both.
      var it = (obj && (obj.backlogItem || obj.item || obj)) || null;
      if (it && typeof it === "object") {
        var mri = _fsSafe(it.mainReqIdentity);
        var nm = _fsSafe(it.itemName);
        if (mri && nm) return (mri + " - " + nm + "." + (ext || "json"));
        if (mri) return mri + "." + (ext || "json");
        if (nm) return nm + "." + (ext || "json");
      }
      return "fpt-" + (idm ? idm[1] : "item") + "." + (ext || "json");
    }
    if (svc === "gerrit") return "gerrit-" + (idm ? idm[1] : "change") + "." + (ext || "json");
    if (svc === "people") return "people-" + (r.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || "lookup") + "." + (ext || "json");
    var base = r.replace(/^https?:\/\/[^/]+\//, "").replace(/[?#].*$/, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || svc;
    return base + "." + (ext || "txt");
  }

  // Per-service fetch: call /v1/ws/svc/fetch using the enrolled profile headlessly
  // and show the result (JSON pretty-printed or text). For services whose action
  // needs input (SharePoint path, Glean question, Graph path) a field is shown.
  function ssoServiceAction(serviceId) {
    var svc = _ssoSvc(serviceId);
    if (!svc || !svc.action) { status("no action for " + serviceId); return; }
    var act = svc.action;
    _dlgOpen({
      title: svc.label + " — " + act.label, width: 640,
      render: function (body) {
        body.innerHTML =
          (act.needsInput ? '<label class="ai-dialog-field"><span class="ai-dialog-label">' + esc(act.placeholder || "input") + '</span>' +
            '<input id="svc-in" class="ai-input" value="' + esc(act.defaultResource || "") + '" placeholder="' + esc(act.placeholder || "") + '"></label>' : "") +
          '<button id="svc-go" class="ai-btn ai-btn-primary" style="margin:4px 0 8px">' + esc(act.label) + '</button>' +
          '<button id="svc-save" class="ai-btn" style="margin:4px 0 8px 6px;display:none" title="Save the fetched content into the selected workspace folder">💾 Save to folder</button>' +
          '<div id="svc-stat" class="ws-hint" style="margin-bottom:6px"></div>' +
          '<pre id="svc-out" style="max-height:340px;overflow:auto;background:var(--bg-elevated,#1e1f22);border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;font:12px/1.5 monospace;white-space:pre-wrap;word-break:break-word;margin:0;display:none"></pre>';
        var inEl = body.querySelector("#svc-in");
        var statEl = body.querySelector("#svc-stat");
        var outEl = body.querySelector("#svc-out");
        var goBtn = body.querySelector("#svc-go");
        var saveBtn = body.querySelector("#svc-save");
        var lastPayload = "", lastExt = "txt", lastJson = null;
        saveBtn.onclick = function () {
          _saveToWorkspace(_suggestName(serviceId, inEl ? inEl.value.trim() : "", lastExt, lastJson), lastPayload, statEl);
        };
        function run() {
          var resource = inEl ? inEl.value.trim() : "";
          if (act.needsInput && !resource) { statEl.textContent = "enter a value first"; return; }
          goBtn.disabled = true; statEl.textContent = "fetching (reusing your signed-in session on the remote)…"; outEl.style.display = "none";
          jpost("/v1/ws/svc/fetch", { svc: serviceId, op: act.op, resource: resource }).then(function (r) {
            goBtn.disabled = false;
            var j = r.j || {};
            if (!j.ok) {
              // ON-DEMAND LOCAL-EDGE AUTOPULL: the pod flagged this cookie service
              // as refreshable from the user's local Edge (autopull). The BROWSER
              // (which can reach the local daemon; the pod can't) captures a fresh
              // session, imports it, and retries — ONCE — so an expired cookie
              // self-heals without the user clicking anything.
              if (j.autopull === "local-edge" && !run._pulled) {
                run._pulled = true;
                statEl.style.color = "var(--accent,#7aa2f7)";
                statEl.textContent = "session expired — refreshing from local Edge…";
                _localEdgePull(serviceId).then(function () {
                  statEl.textContent = "refreshed — retrying…"; run();
                }).catch(function (e) {
                  goBtn.disabled = false;
                  statEl.style.color = "var(--color-danger,#ed4245)";
                  statEl.textContent = "auto-refresh failed: " + e.message + " — use ⚡ Local Edge / 🔐 Sign in";
                });
                return;
              }
              statEl.style.color = "var(--color-danger,#ed4245)";
              statEl.textContent = (j.error || ("HTTP " + r.status)) + (j.need_reauth ? "" : "");
              if (j.need_reauth) { statEl.textContent += "  "; var b = document.createElement("button"); b.className = "ai-btn"; b.textContent = "🔐 Sign in"; b.style.cssText = "font-size:12px;padding:2px 8px;margin-left:6px"; b.onclick = function () { ssoLoginDialog(serviceId, function () { ssoServiceAction(serviceId); }); }; statEl.appendChild(b); }
              return;
            }
            statEl.style.color = "var(--color-success,#43b581)";
            statEl.textContent = "✓ " + (j.status ? ("HTTP " + j.status + " — ") : "") + (j.content_type || "");
            var isJson = (j.json !== undefined && j.json !== null);
            var payload = isJson ? JSON.stringify(j.json, null, 2) : (j.text !== undefined ? j.text : (j.b64 ? "(binary, " + Math.round(j.b64.length * 3 / 4) + " bytes)" : JSON.stringify(j, null, 2)));
            outEl.textContent = payload; outEl.style.display = "block";
            // offer to save the fetched content into the current workspace folder
            if (j.b64 === undefined) { lastPayload = payload; lastExt = isJson ? "json" : "txt"; lastJson = isJson ? j.json : null; saveBtn.style.display = "inline-block"; }
          }).catch(function (e) { goBtn.disabled = false; statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "failed: " + e.message; });
        }
        goBtn.onclick = run;
        if (inEl) inEl.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
        if (!act.needsInput) run();   // no-input actions (recent mail) run immediately
      },
      actions: [{ label: "Close" }]
    });
  }

