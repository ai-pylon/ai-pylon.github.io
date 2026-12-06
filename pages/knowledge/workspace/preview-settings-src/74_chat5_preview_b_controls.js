    function _wireTypes(pane) {
      pane.innerHTML = typesHtml;
      try {
        var _adv = pane.querySelector("#ws-rend-advanced");
        if (_adv) _adv.onclick = function (e) {
          e.preventDefault();
          if (typeof _previewerManagerDialog === "function") _previewerManagerDialog();
          else status("advanced registry unavailable");
        };
      } catch (e) {}
      pane.querySelectorAll(".ws-rend-sel").forEach(function (sel) {
        sel.onchange = function () {
          _setRendererDefault(sel.getAttribute("data-ext"), sel.value);
          status("default renderer for " + sel.getAttribute("data-ext") + " → " + (sel.value || "plugin default"));
        };
      });
      function _reopen() { try { AppUIDialog.close && AppUIDialog.close(); } catch (e) {} setTimeout(function () { renderersDialog("types"); }, 0); }
      var addBtn = pane.querySelector("#ws-rend-add");
      if (addBtn) addBtn.onclick = function () {
        var ex = (pane.querySelector("#ws-rend-newext").value || "").trim().toLowerCase();
        var id = pane.querySelector("#ws-rend-newid").value;
        if (!ex) { status("enter an extension (e.g. .csv)"); return; }
        if (ex[0] !== ".") ex = "." + ex;
        _setRendererDefault(ex, id);
        status("mapped " + ex + " → " + id);
        _reopen();
      };
      pane.querySelectorAll(".ws-rend-del").forEach(function (a) {
        a.onclick = function (e) {
          e.preventDefault();
          _setRendererDefault(a.getAttribute("data-ext"), "");
          status("removed mapping " + a.getAttribute("data-ext"));
          _reopen();
        };
      });
    }
    function _wireOpts(pane) {
      pane.innerHTML = optsHtml;
      _withOpts.forEach(function (p) {
        (p.options || []).forEach(function (o) {
          if (o.type !== "select" || typeof o.choices !== "function") return;
          var oid = "ws-opt-" + p.id + "-" + o.key;
          if (p.id === "sysdoc" && o.key === "template_file") oid = "template_file";
          var selEl = pane.querySelector("#" + (window.CSS && CSS.escape ? CSS.escape(oid) : oid));
          if (!selEl) return;
          var curVal = selEl.getAttribute("data-cur") || "";
          try {
            o.choices(function (choices) {
              selEl.innerHTML = (choices || []).map(function (c) {
                return '<option value="' + esc(c.value) + '"' + (c.value === curVal ? " selected" : "") + '>' + esc(c.label) + '</option>';
              }).join("");
            });
          } catch (e) { /* leave the placeholder */ }
        });
      });
      pane.querySelectorAll(".ws-popt").forEach(function (inp) {
        inp.onchange = function () {
          var pid = inp.getAttribute("data-pid"), key = inp.getAttribute("data-key");
          var val = inp.type === "checkbox" ? inp.checked : inp.value;
          _setPreviewerOpt(pid, key, val);
          if (pid === "sysdoc" && key === "template_file") {
            var tval = (val || "").trim();
            try { state._tmplArg = tval || null; } catch (e) {}
            try { state._tmplForPath = tval ? state._lastPreviewPath : null; } catch (e) {}
            try {
              var u = new URL(window.location.href);
              if (tval) u.searchParams.set("template_file", tval);
              else u.searchParams.delete("template_file");
              history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
            } catch (e) {}
            var lp = state._lastPreviewPath, nm = lp ? (String(lp).split("/").pop() || lp) : null;
            if (lp && nm) {
              // Force the sysdoc previewer for this file's ext so the template is
              // honored (otherwise a .md stays on the plain-markdown previewer).
              try { _rememberPreviewer(nm, "sysdoc"); } catch (e) {}
              state._lastPreviewPath = null;
              try { previewFile(nm, lp); } catch (e) {}
              status("sysdoc: applied template '" + (tval || "(none)") + "' to " + nm);
              return;
            }
          }
          if (pid === "sysdoc" && key === "show_hidden") {
            try {
              var u2 = new URL(window.location.href);
              if (val) u2.searchParams.set("show_hidden", "1");
              else u2.searchParams.delete("show_hidden");
              history.replaceState(history.state, "", u2.pathname + (u2.search || "") + u2.hash);
            } catch (e) {}
            var lp2 = state._lastPreviewPath, nm2 = lp2 ? (String(lp2).split("/").pop() || lp2) : null;
            if (lp2 && nm2) {
              state._lastPreviewPath = null;
              try { previewFile(nm2, lp2); } catch (e) {}
              status("sysdoc: show hidden " + (val ? "on" : "off") + " → " + nm2);
              return;
            }
          }
          status(pid + ": " + key + " → " + val + " (reopen a doc to apply)");
          try { var _c = pane.querySelector("#ws-cli-cmd"); if (_c) _c.value = _cliCommandFor(); } catch (e) {}
          try { var _a = pane.querySelector("#ws-api-cmd"); if (_a) _a.value = _apiCallFor(); } catch (e) {}
          try { var _fa = pane.querySelector("#ws-final-cmd"); if (_fa) _fa.value = _finalApiCallFor(); } catch (e) {}
        };
      });
      function _copy(btnId, taId, okMsg) {
        var btn = pane.querySelector("#" + btnId);
        if (!btn) return;
        btn.onclick = function () {
          var ta = pane.querySelector("#" + taId);
          if (!ta) return;
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value);
            else { ta.select(); document.execCommand("copy"); }
            status(okMsg);
          } catch (e) { ta.select(); status("select + copy the command"); }
        };
      }
      _copy("ws-cli-copy", "ws-cli-cmd", "CLI command copied");
      _copy("ws-api-copy", "ws-api-cmd", "API call copied");
      _copy("ws-final-copy", "ws-final-cmd", "final-output API call copied");
    }
    function _wirePrefs(pane) {
      pane.innerHTML = _prefsPaneHtml();
      var _setCredBox = pane.querySelector("#ws-set-credconfirm");
      if (_setCredBox) _setCredBox.onchange = function () {
        _setCredAlwaysConfirm(_setCredBox.checked);
        status(_setCredBox.checked ? "document store: confirm each time" : "document store: silently reuse login");
      };
      var _setIdentity = pane.querySelector("#ws-set-identity");
      if (_setIdentity) { _setIdentity.value = _netrcIdentityPref();
        _setIdentity.onchange = function () { _setNetrcIdentityPref(_setIdentity.value); status("netrc identity: " + _setIdentity.value); }; }
    }
    function _wireView(pane) {
      pane.innerHTML = _viewPaneHtml();
      function _rebuildWs() {
        try { state._wsFeShape = null; if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
      }
      var _setCommon = pane.querySelector("#ws-set-common");
      if (_setCommon) _setCommon.onchange = function () {
        try { if (_setCommon.checked) _ls.remove("hideCommon"); else _ls.set("hideCommon", "1"); } catch (e) {}
        _rebuildWs(); status(_setCommon.checked ? "Common shown" : "Common hidden");
      };
      var _setGuest = pane.querySelector("#ws-set-guest");
      if (_setGuest) _setGuest.onchange = function () {
        try { if (_setGuest.checked) _ls.remove("hideGuest"); else _ls.set("hideGuest", "1"); } catch (e) {}
        _rebuildWs(); status(_setGuest.checked ? "Guest shown" : "Guest hidden");
      };
    }

    var _initial = ["opts", "prefs", "view"].indexOf(initialTab) >= 0 ? initialTab : "types";
    if (window.AppUITabbedDialog && AppUITabbedDialog.open) {
      AppUITabbedDialog.open({
        title: "Preview & Settings", width: "480px", active: _initial,
        tabs: [
          { id: "types", labelHtml: "File types", render: _wireTypes },
          { id: "opts", labelHtml: "Rendering options", render: _wireOpts },
          { id: "prefs", labelHtml: "Preferences", render: _wirePrefs },
          { id: "view", labelHtml: "View", render: _wireView }
        ]
      });
      return;
    }

    // Fallback (older vendored AppUI without AppUITabbedDialog): hand-bound tabs.
    var box = document.createElement("div");
    box.innerHTML =
      '<div class="ai-tab-strip ws-rend-tabs" style="padding-left:0;padding-right:0;margin-bottom:10px">' +
        '<button class="ai-tab ws-rtab" data-tab="types">File types</button>' +
        '<button class="ai-tab ws-rtab" data-tab="opts">Rendering options</button>' +
        '<button class="ai-tab ws-rtab" data-tab="prefs">Preferences</button>' +
        '<button class="ai-tab ws-rtab" data-tab="view">View</button>' +
      '</div>' +
      '<div class="ws-rpane" data-tab="types"></div>' +
      '<div class="ws-rpane" data-tab="opts" style="display:none"></div>' +
      '<div class="ws-rpane" data-tab="prefs" style="display:none"></div>' +
      '<div class="ws-rpane" data-tab="view" style="display:none"></div>';
    var _paneByTab = {};
    box.querySelectorAll(".ws-rpane").forEach(function (p) { _paneByTab[p.getAttribute("data-tab")] = p; });
    var _wired = {};
