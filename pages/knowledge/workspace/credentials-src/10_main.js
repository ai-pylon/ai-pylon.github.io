  // ===== UNIFIED Credentials dialog ========================================
  // One dialog, three sections (replaces the former separate netrc / per-site /
  // wiki credential dialogs — those are now thin wrappers that open this on the
  // right section):
  //   • shared  — the SHARED MASTER account (one id/pw reused by SSH + kinit)
  //   • site    — per-site credentials (pod-local auth; docstore/wiki/GitLab)
  //   • netrc   — the remote ~/.netrc (chmod 600 on the remote)
  // ``section`` picks the initial tab ("shared"|"site"|"netrc"); ``presetName``
  // prefills the per-site Site selector (e.g. "docstore"/"lte-5g-wiki").
  function credentialsDialog(section, presetName) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    section = section || "shared";
    // Use the shared AppUITabbedDialog primitive (dialog + framework tabs, with
    // keyboard + ARIA + lazy per-tab render). Falls back to a hand-bound dialog
    // only if the pod vendors an older AppUI without the primitive.
    if (window.AppUITabbedDialog && AppUITabbedDialog.open) {
      AppUITabbedDialog.open({
        title: "Accounts & Credentials", width: "600px", active: section,
        tabs: [
          { id: "accounts", labelHtml: "👤 Accounts", render: function (pane) { _renderAccountsSection(pane); } },
          { id: "shared", labelHtml: "🔑 Shared account", render: function (pane) { _renderSharedSection(pane); } },
          { id: "site", labelHtml: "🌐 Per-site", render: function (pane) { _renderSiteSection(pane, presetName); } },
          { id: "netrc", labelHtml: "📄 Remote ~/.netrc", render: function (pane) { _renderNetrcSection(pane); } }
        ]
      });
      return;
    }
    _credentialsDialogFallback(section, presetName);
  }

  // Fallback for an older vendored AppUI with no AppUITabbedDialog: the previous
  // hand-bound tab dialog (ai-tab-strip + AppUITabs.bind). Kept minimal.
  function _credentialsDialogFallback(section, presetName) {
    var TABS = [
      { id: "accounts", label: "👤 Accounts" },
      { id: "shared", label: "🔑 Shared account" },
      { id: "site", label: "🌐 Per-site" },
      { id: "netrc", label: "📄 Remote ~/.netrc" }
    ];
    _dlgOpen({ title: "Credentials", width: 560,
      render: function (body) {
        body.innerHTML =
          '<div class="ai-tab-strip ws-cred-tabs" style="padding-left:0;padding-right:0;margin-bottom:10px">' +
            TABS.map(function (t) { return '<button class="ai-tab ws-ctab" data-tab="' + t.id + '">' + t.label + '</button>'; }).join("") +
          '</div>' +
          TABS.map(function (t) { return '<div class="ws-cpane" data-tab="' + t.id + '"' + (t.id === section ? "" : ' style="display:none"') + '></div>'; }).join("");
        var _rendered = {};
        function _fill(id) {
          var pane = body.querySelector('.ws-cpane[data-tab="' + id + '"]');
          if (!pane || _rendered[id]) return;
          _rendered[id] = true;
          if (id === "accounts") _renderAccountsSection(pane);
          else if (id === "shared") _renderSharedSection(pane);
          else if (id === "site") _renderSiteSection(pane, presetName);
          else _renderNetrcSection(pane);
        }
        var _tabStrip = body.querySelector(".ws-cred-tabs");
        var _panes = [].slice.call(body.querySelectorAll(".ws-cpane"));
        var _tabsApi = null;
        function _paintTabs(id) {
          body.querySelectorAll(".ws-ctab").forEach(function (b) {
            b.classList.toggle("is-active", b.getAttribute("data-tab") === id);
          });
          _panes.forEach(function (p) { p.style.display = (p.getAttribute("data-tab") === id) ? "" : "none"; });
        }
        function _activate(id) {
          _fill(id);
          if (_tabsApi && _tabsApi.switch) { _tabsApi.switch(id); }
          _paintTabs(id);
        }
        if (window.AppUITabs && AppUITabs.bind) {
          try {
            _tabsApi = AppUITabs.bind({ container: _tabStrip, panels: _panes,
              onSwitch: function (t) { var id = t && t.id; _fill(id); _paintTabs(id); } });
          } catch (e) { _tabsApi = null; }
        }
        body.querySelectorAll(".ws-ctab").forEach(function (b) {
          b.onclick = function () { _activate(b.getAttribute("data-tab")); };
        });
        _activate(section);
      },
      actions: [{ label: "Close" }]
    });
  }

