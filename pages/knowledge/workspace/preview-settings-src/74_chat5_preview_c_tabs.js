    function _fillPane(id) {
      if (_wired[id]) return; _wired[id] = true;
      if (id === "types") _wireTypes(_paneByTab.types);
      else if (id === "opts") _wireOpts(_paneByTab.opts);
      else if (id === "prefs") _wirePrefs(_paneByTab.prefs);
      else if (id === "view") _wireView(_paneByTab.view);
    }
    var _tabStrip = box.querySelector(".ws-rend-tabs");
    var _panes = [].slice.call(box.querySelectorAll(".ws-rpane"));
    var _tabsApi = null;
    function _paintTabs(id) {
      box.querySelectorAll(".ws-rtab").forEach(function (b) {
        b.classList.toggle("is-active", b.getAttribute("data-tab") === id);
      });
      _panes.forEach(function (p) { p.style.display = (p.getAttribute("data-tab") === id) ? "" : "none"; });
    }
    function _activateTab(tab) {
      _fillPane(tab);
      if (_tabsApi && _tabsApi.switch) { _tabsApi.switch(tab); }
      _paintTabs(tab);
    }
    if (window.AppUITabs && AppUITabs.bind) {
      try {
        _tabsApi = AppUITabs.bind({ container: _tabStrip, panels: _panes,
          onSwitch: function (t) { var id = t && t.id; _fillPane(id); _paintTabs(id); } });
      } catch (e) { _tabsApi = null; }
    }
    box.querySelectorAll(".ws-rtab").forEach(function (b) {
      b.onclick = function () { _activateTab(b.getAttribute("data-tab")); };
    });
    _activateTab(_initial);
    AppUIDialog.show({ title: "Preview settings", width: "480px", body: box, buttons: [{ text: "Close" }] });
  }
  // Stable per-chat SESSION id (persisted per user) so the server's steering
  // inbox + job→conversation auto-resume target THIS chat. Reset on New chat.
