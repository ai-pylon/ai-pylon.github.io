  function importCurrentLink(href) {
    var connected = _workspaceReady();
    var kind = detectLinkKind(href);
    if (kind === "http" && !connected) {
      if (window.AppUI && AppUI.toast) AppUI.toast("Connect to a remote to import an http link — saved to scrap.md for now.", "warn");
      status("not connected — http source needs a remote; saving the link to scrap.md instead");
      importLinkToScrap(href);
      return;
    }
    var info = kind === _docKind() ? parseLinkMeta(href) : null;
    // Context of the referring file (the doc the link was found in): its FULL
    // vfs path (shown in the new 'Imported from' field) + its parent FOLDER
    // (used as the default Destination folder — so the import lands next to the
    // file it came from, not at the workspace root).
    var _refVfs = "", _refFolder = "", _refWsId = "";
    try {
      var _rp = state._lastPreviewPath;
      if (_rp) {
        _refVfs = (typeof sshUrl === "function") ? sshUrl(_rp) : String(_rp);
        var _norm = function (s) {
          s = String(s || "").split("?")[0].replace(/\\/g, "/").replace(/\/+$/, "");
          s = s.replace(/^vfs:\/\//i, "");
          s = s.replace(/^ssh:\/\/[^/]+\/?/i, "");   // ssh://host/ → ""
          s = s.replace(/^file:\/\/+/i, "");
          s = s.replace(/^https?:\/\/[^/]+\//i, "");  // http(s)://host/ → ""
          return s.replace(/^\/+/, "");
        };
        var _p = _norm(_rp);
        var _dir = _p.slice(0, _p.lastIndexOf("/"));
        // ORIGINATING WORKSPACE: find the REGISTERED workspace that actually
        // CONTAINS the previewed file — not just the active one. A file opened
        // by a direct ?vfs= URL can live in a DIFFERENT workspace than the one
        // loaded in the tree; matching only the active root failed there and
        // fell back to root ("doesn't recognize the originating workspace").
        var _ws = (typeof _workspaceForPath === "function") ? _workspaceForPath(_rp) : null;
        if (!_ws) {
            // fall back to the ACTIVE workspace root
            var _active = _norm((typeof workspaceRoot === "function") ? workspaceRoot() : "");
            if (_active) _ws = { root: _active.toLowerCase(), id: "" };
        }
        var _wsRoot = _ws ? String(_ws.root || "").toLowerCase() : "";
        _refWsId = (_ws && _ws.id) || "";
        var _dirl = _dir.toLowerCase();
        if (_wsRoot && (_dirl === _wsRoot || _dirl.indexOf(_wsRoot + "/") === 0)) {
          _refFolder = _dir.slice(_wsRoot.length).replace(/^\/+|\/+$/g, "");   // under the workspace → relative
        } else {
          _refFolder = "";   // outside any known workspace → no valid dest, use the default
        }
      }
    } catch (e) {}
    // Open the dialog on an ORIGIN-capable kind (href as presetOrigin) with the
    // Destination defaulted to the referring file's folder WITHIN its OWN
    // workspace, the originating workspace id, and the referrer path carried in
    // the 'Imported from' field.
    //
    // ORIGINATING-WORKSPACE SWITCH: the server's add-source operates on the
    // CURRENT workspace, and the folder picker browses it — so if the previewed
    // file lives in a DIFFERENT registered workspace than the active one (e.g.
    // you opened an Intent file by URL while RRP is active), the dialog defaulted
    // to RRP ("RRP chosen in the dropdown"). Switch the current workspace to the
    // file's OWN workspace FIRST (reusing /v1/ws/workspace/set), then open the
    // dialog — so the whole dialog (picker + import) is anchored to the right
    // workspace. Best-effort + non-blocking: if there's no switch to make (same
    // workspace, or none resolved) we open immediately.
    var _openDlg = function () {
      try { addSourceDialog(kind, href, { destFolder: _refFolder, importedFrom: _refVfs, workspaceId: _refWsId }); }
      catch (e) { status("could not open Add-source dialog"); return; }
      _ensureOrigin();
    };
    // Belt + suspenders: once the fields render, ensure origin is set/sniffed.
    // Runs in BOTH paths (immediate open AND post-switch open) via _openDlg.
    function _ensureOrigin() {
      var tries = 0;
      var iv = setInterval(function () {
        tries++;
        var o = document.getElementById("src-origin");
        if (o) {
          clearInterval(iv);
          try {
            if (!o.value) { o.value = href; o.dispatchEvent(new Event("input", { bubbles: true })); o.dispatchEvent(new Event("change", { bubbles: true })); }
            if (info && info.docno) { var nm = document.getElementById("src-name"); if (nm && !nm.value) nm.placeholder = info.docno; }
          } catch (e) {}
          status(kind === _docKind() && info
            ? (_docKindLabel() + " link ready" + (info.docno ? " — " + info.docno : "") + " — review and click Add")
            : "link ready to import — review and click Add");
        } else if (tries > 40) { clearInterval(iv); }
      }, 50);
    }
    var _ws2 = (typeof _workspaceForPath === "function") ? _workspaceForPath(state._lastPreviewPath) : null;
    var _curRoot = "";
    try { _curRoot = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); } catch (e) {}
    if (_ws2 && _ws2.path && _ws2.root && _ws2.root !== _curRoot && typeof jpost === "function") {
      status("switching to workspace “" + (_ws2.name || _ws2.path) + "” …");
      jpost("/v1/ws/workspace/set", { path: _ws2.path }).then(function (r) {
        if (r && (r.ok || (r.j && r.j.ok))) {
          try { if (typeof _afterWorkspaceSwitch === "function") _afterWorkspaceSwitch(_ws2.path); } catch (e) {}
          setTimeout(_openDlg, 200);   // let the switch settle (registry/current)
        } else { _openDlg(); }
      }).catch(function () { _openDlg(); });
      return;
    }
    _openDlg();
  }
  // Right-click "Extract links" on a FILE → fast server-side URL extraction
  // (converter's extension-routed extractor; no full conversion) → a dialog
  // Right-click "Extract links" on a FILE → list every URL in it. Link
  // extraction is READ-ONLY and needs NO authentication: when the right-clicked
  // file is the one already rendered in the preview, we extract CLIENT-SIDE from
  // the rendered DOM (zero backend, zero SSH). Only a file that ISN'T on screen
  // falls back to the server extractor (which reads the bytes).
  function _extractLinksFromDom() {
    var box = document.getElementById("ws-prevbox");
    if (!box) return null;
    var out = [], seen = {};
    function add(url, text, where) {
      var u = String(url || "").trim();
      if (!/^https?:\/\//i.test(u)) return;
      u = u.replace(/[.,;:]+$/, "");
      if (seen[u]) { return; }
      seen[u] = 1; out.push({ url: u, text: (text || "").trim(), where: where });
    }
    // 1) anchors (the document's real hyperlinks)
    box.querySelectorAll("a[href]").forEach(function (a) {
      add(a.getAttribute("href") || a.href, a.textContent, "link");
    });
    // 2) bare URLs in the visible text
    var txt = box.textContent || "";
    var m, re = /https?:\/\/[^\s"'<>)\]}]+/gi;
    while ((m = re.exec(txt))) { add(m[0], "", "text"); }
    return out;
  }
  function _showLinksDialog(links, fname) {
    if (!links.length) {
      if (window.AppUI && AppUI.toast) AppUI.toast("No links found in this document.", "info");
      status("no links found");
      return;
    }
    status(links.length + " link(s) found");
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) return;
    var rows = links.map(function (l, i) {
      var isDocLink = detectLinkKind(l.url) === _docKind();
      var label = esc(l.text || "");
      var safeUrl = esc(l.url);
      var where = esc(l.where || "");
      return '<div class="xl-row" data-i="' + i + '" style="display:flex;gap:8px;align-items:flex-start;' +
        'padding:6px 4px;border-bottom:1px solid var(--border,#3f4147)">' +
        '<div style="flex:1;min-width:0">' +
          (label ? ('<div style="font-size:11px;color:var(--text-muted,#aaa)">' + label + '</div>') : '') +
          '<a href="' + safeUrl + '" target="_blank" rel="noopener" style="word-break:break-all;font-size:12px">' + safeUrl + '</a>' +
          (where ? (' <span style="font-size:10px;color:var(--text-muted,#888)">[' + where + ']</span>') : '') +
        '</div>' +
        (isDocLink ? ('<button class="ai-btn xl-import" data-i="' + i + '" style="font-size:11px;white-space:nowrap">📑 Import</button>') : '') +
      '</div>';
    }).join("");
    _dlgOpen({ title: "Links in " + fname + " (" + links.length + ")", width: 560,
      render: function (body, dlg) {
        body.innerHTML =
          '<div style="max-height:52vh;overflow:auto">' + rows + '</div>' +
          '<div class="ai-dialog-hint" style="font-size:11px;margin-top:8px">Document store links can be imported into your workspace.</div>';
        body.querySelectorAll(".xl-import").forEach(function (btn) {
          btn.onclick = function () {
            var l = links[parseInt(btn.getAttribute("data-i"), 10)];
            if (l) { try { dlg.close(); } catch (e) {} importCurrentLink(l.url); }
          };
        });
      },
      actions: [{ label: "Close" }],
    });
  }
  function extractLinksDialog(path) {
    if (!path) return;
    var fname = path.split("/").pop();
    status("extracting links from " + fname + "…");   // immediate feedback
    // Preserve an already-qualified VFS url (local://guest|common, or ssh://) —
    // a guest/common file MUST stay local:// so the backend reads the pod scratch
    // (forcing ssh:// made it a REMOTE read → 409/502 "not working"). Only a bare
    // path gets ssh-ified to the connected host.
    var vurl = /^(ssh|local):\/\//.test(path) ? path : sshUrl(path);
    var lp = state._lastPreviewPath || "";
    var lpName = String(lp).split("/").pop();
    var isCurrent = (lp === path || lp === vurl || sshUrl(lp) === vurl ||
                     (lpName && lpName === fname));
    if (isCurrent) {
      try {
        var domLinks = _extractLinksFromDom();
        if (domLinks && domLinks.length) { _showLinksDialog(domLinks, fname); return; }
      } catch (e) { /* fall through to the backend */ }
    }
    status("reading file for links…");
    jpost("/v1/ws/extract-links", { url: vurl }).then(function (r) {
      if (!(r.ok && r.j && r.j.ok)) {
        var em = (r.j && r.j.error) || ("failed (" + r.status + ")");
        // Link extraction is best-effort + auth-free in spirit: if the server
        // couldn't read the remote file (no cred / unreachable), try the rendered
        // DOM as a fallback before surfacing an error.
        var domLinks = _extractLinksFromDom();
        if (domLinks && domLinks.length) { _showLinksDialog(domLinks, fname); return; }
        if (window.AppUI && AppUI.toast) AppUI.toast("Extract links: " + em, "error");
        status("extract links failed");
        return;
      }
      _showLinksDialog(r.j.links || [], fname);
    }).catch(function (e) {
      var domLinks = _extractLinksFromDom();
      if (domLinks && domLinks.length) { _showLinksDialog(domLinks, fname); return; }
      if (window.AppUI && AppUI.toast) AppUI.toast("Extract links error: " + e.message, "error");
    });
  }
