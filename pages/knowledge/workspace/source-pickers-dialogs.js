// source-pickers-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split, slice 3).
// The "pick a source to download / mount" dialogs: downloadFilePicker (choose a
// fetch source), outlookMessagePicker (search+copy a local Outlook message), and
// mountLocationPicker (+ its _mountSshAccountDialog helper — mount a live source
// as a virtual folder). Previously eager in src/51_source_pickers.js (~300 lines)
// — now loaded ON FIRST OPEN via AppUILazyFeature. Thin entry stubs stay in
// src/51_source_pickers.js. Built from source-pickers-src/*.js (page_assets, minified).
//
// All closure deps are injected (the single-IIFE scope doesn't cross the module
// boundary): core state/status/jget/jpost/esc + _dlgOpen/_workspaceReady; the
// cross-group dialog openers it chains to (_choicePicker[50_], codeServicePicker/
// ssoServicePicker[43_], addSourceDialog[54_], mountDialog[50_], the slice-2 lazy
// stubs addGitlabLinkDialog/addGerritLinkDialog/addInstanceDialog[52_],
// wsFolderOptions/refreshSources[39_], _folderPicker/_remotePathPicker[44_],
// _accounts[09_], _refreshTreesAfterMount[02_]). The write-shared workspace state
// it touches (state._wfCwd / state._lastAddFolder / state._wsFe / state.shell) is
// on the shared `state` obj (the #12 _wf*->state promotion). AppUIDialog/window/
// document/setTimeout/Promise are globals.
export function createSourcePickersDialogs(deps) {
  var state = deps.state, status = deps.status, jget = deps.jget, jpost = deps.jpost, esc = deps.esc,
      _dlgOpen = deps._dlgOpen, _workspaceReady = deps._workspaceReady,
      _choicePicker = deps._choicePicker, codeServicePicker = deps.codeServicePicker,
      ssoServicePicker = deps.ssoServicePicker, addSourceDialog = deps.addSourceDialog,
      mountDialog = deps.mountDialog, addGitlabLinkDialog = deps.addGitlabLinkDialog,
      addGerritLinkDialog = deps.addGerritLinkDialog, addInstanceDialog = deps.addInstanceDialog,
      wsFolderOptions = deps.wsFolderOptions, refreshSources = deps.refreshSources,
      _folderPicker = deps._folderPicker, _remotePathPicker = deps._remotePathPicker,
      _accounts = deps._accounts, _refreshTreesAfterMount = deps._refreshTreesAfterMount;
  function downloadFilePicker() {
    if (!_workspaceReady()) { status("workspace not available — connect to the remote, or run locally"); return; }
    _choicePicker("⬇ Download a file",
      "Fetch a single file and cache it in your workspace. Pick where it comes from:",
      [
        { icon: "🧩", label: "FPT item", desc: "Fetch a Feature/Product Tracker BacklogItem (by id/URL) or search a program by keyword.", onPick: function () { codeServicePicker("fpt"); } },
        { icon: "📧", label: "Outlook message", desc: "Search your local Outlook mailbox by keyword and copy a message (.msg) into the folder.", onPick: function () { outlookMessagePicker(); } },
        { icon: "⎇", label: "Gerrit change", desc: "Fetch a Gerrit change (change URL, number, or query).", onPick: function () { codeServicePicker("gerrit"); } },
        { icon: "⌁", label: "Other tracker (Mimer, PLM-WS, Jenkins)", desc: "Query another REST tracker with your connected login.", onPick: function () { codeServicePicker(); } },
        (state.docKind ? { icon: "📑", label: "Document (document store)", desc: "Fetch a document from this site's document store by id / URL.", onPick: function () { addSourceDialog(state.docKind); } } : null),
        { icon: "🌐", label: "HTTP / Artifactory URL", desc: "Download any URL (optional auth header, never stored).", onPick: function () { addSourceDialog("http"); } },
        { icon: "📖", label: "Wiki page", desc: "Fetch a MediaWiki page's wikitext.", onPick: function () { addSourceDialog("wiki"); } },
        { icon: "🔐", label: "Signed-in service (SharePoint, Glean, …)", desc: "Fetch from a service you sign into once; session reused.", onPick: function () { ssoServicePicker(); } }
      ].filter(Boolean));
  }

  // 📧 OUTLOOK MESSAGE — its OWN dedicated search→pick→copy dialog (distinct
  // from the FPT picker). Searches the user's LOCAL Outlook over COM (folder +
  // keyword + optional recency), lists matching mails, and copies the chosen one
  // as a .msg (or .mht) into the selected workspace folder via /v1/ws/add-source
  // {kind:'outlook', origin:<entry_id>}. COM is LOCAL-ONLY, so the panel first
  // probes /v1/ws/outlook/available and explains if classic Outlook isn't here.
  function outlookMessagePicker() {
    if (!_workspaceReady()) { status("workspace not available — connect to the remote, or run locally"); return; }
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    _dlgOpen({
      title: "📧 Add an Outlook message", width: 620,
      render: function (body) {
        body.innerHTML =
          '<div id="ol-avail" class="ws-hint" style="margin-bottom:8px">checking local Outlook…</div>' +
          '<div id="ol-panel" style="display:none">' +
            '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">' +
              '<label class="ai-dialog-field" style="flex:0 0 120px;margin:0"><span class="ai-dialog-label">Folder</span>' +
                '<select id="ol-folder" class="ai-input">' +
                  '<option value="inbox" selected>Inbox</option>' +
                  '<option value="sent">Sent</option>' +
                  '<option value="drafts">Drafts</option>' +
                  '<option value="deleted">Deleted</option>' +
                  '<option value="junk">Junk</option>' +
                '</select></label>' +
              '<label class="ai-dialog-field" style="flex:1 1 180px;margin:0"><span class="ai-dialog-label">Keyword</span>' +
                '<input id="ol-kw" class="ai-input" autocomplete="off" placeholder="subject / body / sender  (| = OR)"></label>' +
              '<label class="ai-dialog-field" style="flex:0 0 110px;margin:0"><span class="ai-dialog-label">Within</span>' +
                '<select id="ol-days" class="ai-input">' +
                  '<option value="0">any time</option>' +
                  '<option value="7">last 7 days</option>' +
                  '<option value="30" selected>last 30 days</option>' +
                  '<option value="90">last 90 days</option>' +
                  '<option value="365">last year</option>' +
                '</select></label>' +
              '<button id="ol-go" class="ai-btn ai-btn-primary" style="flex:0 0 auto">Search</button>' +
            '</div>' +
            '<div style="display:flex;gap:14px;align-items:center;margin:8px 0 2px">' +
              '<label style="font-size:12px;display:flex;align-items:center;gap:5px">Save as ' +
                '<select id="ol-fmt" class="ai-input" style="width:auto;padding:2px 6px">' +
                  '<option value="msg" selected>.msg (native)</option>' +
                  '<option value="mht">.mht (HTML)</option>' +
                '</select></label>' +
              '<span id="ol-stat" class="ws-hint" style="flex:1"></span>' +
            '</div>' +
            '<div id="ol-results" style="max-height:300px;overflow:auto;margin-top:4px"></div>' +
            '<label class="ai-dialog-field" style="margin-top:8px"><span class="ai-dialog-label">Destination folder</span></label>' +
            '<div id="ol-dest-pick"></div>' +
          '</div>';

        var availEl = body.querySelector("#ol-avail");
        var panel = body.querySelector("#ol-panel");
        var folderEl = body.querySelector("#ol-folder");
        var kwEl = body.querySelector("#ol-kw");
        var daysEl = body.querySelector("#ol-days");
        var fmtEl = body.querySelector("#ol-fmt");
        var goBtn = body.querySelector("#ol-go");
        var statEl = body.querySelector("#ol-stat");
        var resultsEl = body.querySelector("#ol-results");

        // Destination folder picker — reuse the shared folder picker if present,
        // else a flat select populated from wsFolderOptions() (same as the main
        // Add-source dialog). _folderPicker(host, defFolder) returns {get()}.
        var _destPick = null;
        var _destFallback = state._lastAddFolder || "";
        (function _mountDest() {
          var host = body.querySelector("#ol-dest-pick");
          if (!host) return;
          if (typeof _folderPicker === "function") {
            try { _destPick = _folderPicker(host, _destFallback); return; } catch (e) {}
          }
          host.innerHTML = '<select id="ol-dest" class="ai-input"><option value="">(workspace root)</option></select>';
          var sel = host.querySelector("#ol-dest");
          sel.onchange = function () { _destFallback = sel.value; };
          if (typeof wsFolderOptions === "function") {
            wsFolderOptions().then(function (opts) {
              if (!opts || !opts.length) return;
              sel.innerHTML = opts.map(function (o) {
                return '<option value="' + esc(o.v) + '"' + (o.v === _destFallback ? " selected" : "") + ">" + esc(o.l) + "</option>";
              }).join("");
            });
          }
        })();
        function _destFolderValue() {
          if (_destPick && typeof _destPick.get === "function") { try { return _destPick.get(); } catch (e) {} }
          return _destFallback;
        }

        // Probe local-Outlook availability before enabling the panel.
        jget("/v1/ws/outlook/available").then(function (r) {
          var j = r.j || {};
          if (j.available) {
            availEl.innerHTML = '🟢 Local Outlook: <b>' + esc(j.account || "signed in") + "</b>" +
              (j.version ? ' <span style="color:var(--text-muted,#9aa0a6)">(Outlook ' + esc(j.version) + ")</span>" : "");
            panel.style.display = "block";
            try { kwEl.focus(); } catch (e) {}
          } else {
            availEl.innerHTML = '⚠ Classic Outlook desktop isn\'t available here. ' +
              '<span style="color:var(--text-muted,#9aa0a6)">' + esc(j.error || "COM/MAPI not found") +
              '. Outlook search needs the classic desktop app (the new Outlook has no COM).</span>';
          }
        }).catch(function (e) {
          availEl.innerHTML = '⚠ could not probe Outlook: ' + esc((e && e.message) || "error");
        });

        function _runSearch() {
          var kw = kwEl.value.trim();
          var folder = folderEl.value;
          var days = daysEl.value;
          goBtn.disabled = true; statEl.style.color = ""; statEl.textContent = "searching your mailbox…"; resultsEl.innerHTML = "";
          jget("/v1/ws/outlook/search?folder=" + encodeURIComponent(folder) +
               "&q=" + encodeURIComponent(kw) + "&days=" + encodeURIComponent(days) + "&limit=40").then(function (r) {
            goBtn.disabled = false;
            var j = r.j || {};
            if (!j.ok) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = j.error || ("HTTP " + r.status); return; }
            statEl.style.color = "var(--color-success,#43b581)";
            statEl.textContent = "✓ " + j.count + " message" + (j.count === 1 ? "" : "s");
            var rows = (j.results || []).map(function (m) {
              var paper = m.has_attachments ? " 📎" : "";
              var unread = m.unread ? "font-weight:600;" : "";
              return '<div class="ol-hit" data-id="' + esc(m.entry_id) + '" ' +
                'style="padding:6px 8px;border:1px solid var(--border,#2a2c31);border-radius:5px;margin:3px 0;cursor:pointer;font-size:12px" ' +
                'title="Copy this message into the workspace">' +
                '<div style="' + unread + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(m.subject || "(no subject)") + paper + '</div>' +
                '<div style="color:var(--text-muted,#9aa0a6);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                esc(m.sender || "") + ' · ' + esc(m.received || "") + '</div></div>';
            }).join("");
            resultsEl.innerHTML = rows || '<div class="ws-hint">no matching messages</div>';
            [].forEach.call(resultsEl.querySelectorAll(".ol-hit"), function (el) {
              el.onclick = function () { _addMessage(el.getAttribute("data-id"), el); };
            });
          }).catch(function (e) {
            goBtn.disabled = false; statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "failed: " + ((e && e.message) || "error");
          });
        }

        function _addMessage(entryId, rowEl) {
          if (!entryId) return;
          if (rowEl) { rowEl.style.opacity = ".5"; rowEl.style.pointerEvents = "none"; }
          statEl.style.color = ""; statEl.textContent = "copying message into workspace…";
          jpost("/v1/ws/add-source", {
            kind: "outlook", origin: entryId, fmt: fmtEl.value,
            dest_folder: _destFolderValue()
          }).then(function (rr) {
            var j = (rr && rr.j) || {};
            if (!(rr.ok && j.ok)) {
              statEl.style.color = "var(--color-danger,#ed4245)";
              statEl.textContent = (j.error || "copy failed") + (j.need_outlook ? " (open classic Outlook and retry)" : "");
              if (rowEl) { rowEl.style.opacity = ""; rowEl.style.pointerEvents = ""; }
              return;
            }
            var rel = (j.source && j.source.local_path) || "";
            statEl.style.color = "var(--color-success,#43b581)";
            statEl.textContent = "✓ copied → " + (rel || (j.source && j.source.name) || "workspace");
            state._lastAddFolder = _destFolderValue();
            // Refresh the sources + tree and reveal the new file (same as the
            // main Add-source success path).
            Promise.resolve(typeof refreshSources === "function" && refreshSources()).then(function () {
              try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(); } catch (e) {}
              setTimeout(function () {
                try { if (state._wsFe && state._wsFe.expandTo && rel) state._wsFe.expandTo(rel); } catch (e) {}
              }, 250);
            }).catch(function () {});
          }).catch(function (e) {
            statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "failed: " + ((e && e.message) || "error");
            if (rowEl) { rowEl.style.opacity = ""; rowEl.style.pointerEvents = ""; }
          });
        }

        goBtn.onclick = _runSearch;
        kwEl.addEventListener("keydown", function (e) { if (e.key === "Enter") _runSearch(); });
      },
      actions: [{ label: "Close" }]
    });
  }

  // 📁 MOUNT A LOCATION — pick a remote source to browse as a VIRTUAL FOLDER in
  // the tree (lazy-listed; files fetched on click). GitLab + Gerrit both work.
  function mountLocationPicker() {
    _choicePicker("🔗 Mount a live source",
      "Add a LIVE reference into the Browse tree — no copy; browsed on demand, always current. A URL, folder, or file:",
      [
        { icon: "🖥", label: "SSH host / folder / file", desc: "Mount an SSH location: pick (or type) a HOST and an absolute PATH (folder OR file). On the host you're already connected to, the path is detected as a folder/file (→ 🔗 live mount) or a workspace (→ adopted as a nested root). A DIFFERENT host connects first. Uses the host's account credential.", onPick: function () { mountDialog(); } },
        { icon: "🔗", label: "SSH account folder / file (second host)", desc: "Mount a folder OR a single file from a SAVED SSH account as a live 🔗 node in THIS workspace — without switching the workspace to that host. Pick an account (manage in Accounts), choose an absolute path, and it mounts alongside your current files (full read/write). The account's credential is reused (encrypted, DPAPI).", onPick: function () { if (!_workspaceReady()) { status("connect to a remote first (SSH host)"); return; } _mountSshAccountDialog(); } },
        { icon: "🦊", label: "GitLab repository", desc: "Browse a GitLab repo as a live virtual folder, into any workspace folder you pick. Uses your GitLab account.", onPick: function () { if (!_workspaceReady()) { status("connect to a remote first (SSH host)"); return; } addGitlabLinkDialog(); } },
        { icon: "⎇", label: "Gerrit project", desc: "Browse a Gerrit project branch as a live virtual folder (files fetched + cached on click; uses your account/connect login).", onPick: function () { if (!_workspaceReady()) { status("connect to a remote first (SSH host)"); return; } addGerritLinkDialog(); } },
        { icon: "🛰", label: "Another remote-ws instance (http)", desc: "Browse ANOTHER remote-ws pod's workspace over its VFS API (cross-instance, live, read-only). Enter its endpoint URL, e.g. https://pod-b.internal/ns/remote-ws.", onPick: function () { addInstanceDialog(); } }
      ]);
  }

  // MOUNT a SAVED SSH ACCOUNT'S folder (#6) as a 🔗 node in THIS workspace — a
  // SECOND host browsed alongside the current workspace, not a workspace switch.
  // Pick an ssh account, choose an absolute path on it (browse tree or type),
  // choose a target workspace folder, then POST /v1/ws/mount/ssh. The account's
  // DPAPI-staged credential authenticates host2 (no live connect needed).
  function _mountSshAccountDialog() {
    var _dlgFn = window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open);
    if (!_dlgFn) { status("dialog unavailable"); return; }
    var _defDest = "";
    try { _defDest = (state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); } catch (e) {}
    var body = document.createElement("div");
    body.innerHTML =
      '<label class="ai-dialog-field"><span class="ai-dialog-label">SSH account</span>' +
        '<select id="mssh-acct" class="ai-input" style="width:100%"><option value="">— loading accounts… —</option></select>' +
        '<div id="mssh-acctstat" class="ws-hint" style="font-size:11px;min-height:1.1em;margin-top:2px"></div></label>' +
      '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">Folder or file on that host</span></label>' +
      '<div id="mssh-path"></div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:6px">' +
        '<input type="checkbox" id="mssh-isfile"> <span>Mount a single <b>file</b> (live) instead of a folder</span></label>' +
      '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">Mount under folder (this workspace)</span></label>' +
      '<div id="mssh-dest"></div>' +
      '<div class="ws-hint" style="margin-top:6px">Mounts as a live 🔗 reference (full read/write) using the account\'s saved credential — no copy. ' +
      'No accounts yet? Add one in <b>Accounts</b>.</div>';
    var _pick = null, _destPick = null, _acctList = [], _closed = false, _setupTimer = null;
    _dlgFn.call(AppUIDialog, {
      title: "Mount from an SSH account", width: "540px", body: body,
      onClose: function () {
        _closed = true;
        if (_setupTimer !== null) clearTimeout(_setupTimer);
        if (_pick && _pick.destroy) _pick.destroy();
        if (_destPick && _destPick.destroy) _destPick.destroy();
      },
      buttons: [
        { text: "Mount", action: function () {
          var acctEl = body.querySelector("#mssh-acct");
          var acct = acctEl ? acctEl.value : "";
          if (!acct) { status("pick an SSH account (or add one in Accounts)"); return false; }
          var remotePath = _pick ? _pick.get() : "";
          if (!remotePath) { status("choose a folder or file on the host"); return false; }
          var dest = _destPick ? _destPick.get() : "";
          var isFile = !!(body.querySelector("#mssh-isfile") && body.querySelector("#mssh-isfile").checked);
          jpost("/v1/ws/mount/ssh", { account: acct, remote_path: remotePath, dest_dir: dest, type: (isFile ? "file" : "dir") }).then(function (r) {
            var j = r.j || {};
            if (r.ok && j.ok) {
              _refreshTreesAfterMount();   // TODO #2: refresh BOTH trees now (no reload)
              if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("browse");
              status("🔗 mounted " + (isFile ? "file " : "") + (j.node && j.node.path ? j.node.path : acct) + " — see it in the Browse tree");
            } else {
              status("mount failed: " + (j.error || "error"));
            }
          }).catch(function () { status("mount failed"); });
          return true;
        } },
        { text: "Cancel" },
      ],
    });
    try { _setupTimer = setTimeout(function () {
      _setupTimer = null;
      if (_closed) return;
      var acctEl = body.querySelector("#mssh-acct");
      var statEl = body.querySelector("#mssh-acctstat");
      var pathHost = body.querySelector("#mssh-path");
      var destHost = body.querySelector("#mssh-dest");
      if (destHost && !_destPick) { try { _destPick = _folderPicker(destHost, _defDest); } catch (e) {} }
      function _buildPathPicker(host) {
        if (_closed) return;
        if (_pick && _pick.destroy) _pick.destroy();
        _pick = null;
        if (!host || typeof _remotePathPicker !== "function") {
          pathHost.innerHTML = '<input id="mssh-pathmanual" class="ai-input" placeholder="/home/you/folder" style="width:100%">';
          _pick = { get: function () { var e = pathHost.querySelector("#mssh-pathmanual"); return e ? (e.value || "").trim() : ""; } };
          return;
        }
        pathHost.innerHTML = "";
        try { _pick = _remotePathPicker(pathHost, host, undefined); }
        catch (e) { pathHost.innerHTML = '<input id="mssh-pathmanual" class="ai-input" placeholder="/home/you/folder" style="width:100%">'; _pick = { get: function () { var el = pathHost.querySelector("#mssh-pathmanual"); return el ? (el.value || "").trim() : ""; } }; }
      }
      function _onAcctChange() {
        if (_closed) return;
        var a = _acctList.filter(function (x) { return x.name === acctEl.value; })[0];
        if (!a) { if (statEl) statEl.textContent = ""; _buildPathPicker(null); return; }
        if (statEl) statEl.textContent = a.user + "@" + a.host + (a.has_secret ? " · 🔒 ready" : " · ⚠ no saved secret (add one in Accounts)");
        _buildPathPicker(a.host);
      }
      _accounts.refresh(function (accs) {
        if (_closed) return;
        _acctList = (accs || []).filter(function (x) { return x.kind === "ssh"; });
        if (!_acctList.length) {
          acctEl.innerHTML = '<option value="">— no SSH accounts — add one in Credentials ▸ Accounts —</option>';
          if (statEl) statEl.textContent = "";
          return;
        }
        acctEl.innerHTML = _acctList.map(function (a) {
          return '<option value="' + esc(a.name) + '">' + esc(a.name) + " (" + esc(a.user || "") + "@" + esc(a.host || "") + ")</option>";
        }).join("");
        acctEl.onchange = _onAcctChange;
        _onAcctChange();
      });
    }, 30); } catch (e) {}
  }


  return { downloadFilePicker: downloadFilePicker, outlookMessagePicker: outlookMessagePicker, mountLocationPicker: mountLocationPicker };
}
