  const AppUI = {
    createApp: function (config) {
      const menubar = document.getElementById('app-menubar');
      const content = document.getElementById('app-content');
      const left = document.getElementById('app-left');
      const right = document.getElementById('app-right');
      const statusbar = document.getElementById('app-statusbar');

      if (config.title) document.title = config.title;
      var _menuCtl = menubar ? buildMenu(menubar, config.menu, config.onAction) : null;
      // Expose a shared-AppUI-compatible Menu facade so callers/LLM can
      // trigger menu actions + enumerate capabilities uniformly.
      if (_menuCtl) {
        AppUI.components = AppUI.components || {};
        AppUI.components.Menu = {
          trigger: _menuCtl.trigger,
          getActions: _menuCtl.getActions,
          getDefinition: _menuCtl.getDefinition,
          rebuild: _menuCtl.rebuild,
        };
      }
      var _updateAccount = menubar ? buildAccount(menubar, config.account) : function () {};
      // Wire the cross-side MOVE coordinator from the page's config (it owns the
      // single-source sidebar list and knows how to re-derive both sides).
      if (typeof config.onTabMove === 'function') _onTabMove = config.onTabMove;
      if (left) buildSidebar(left, config.leftSidebar, 'left');
      if (right) buildSidebar(right, config.rightSidebar, 'right');
      // Phone / narrow window: sidebars become drawers (35_compact.js).
      var _compact = _mountCompact(document.getElementById('app-main'), left, right,
        {left: function () { return shell.toggleLeftSidebar(); }, right: function () { return shell.toggleRightSidebar(); }});
      var _compactRefresh = function () { if (_compact) _compact.refresh(); };

      if (content && config.content && typeof config.content.render === 'function') {
        content.replaceChildren();
        config.content.render(content);
      }

      const shell = {
        setStatus: function (text) {
          _statusSet(text);
        },
        showStatusLog: function () { _statusShowLog(); },
        toggleLeftSidebar: function () {
          if (_compact && _compact.active()) return _compact.toggle('left');
          if (left) left.classList.toggle('ai-app-hidden');
        },
        toggleRightSidebar: function () {
          if (_compact && _compact.active()) return _compact.toggle('right');
          if (right) right.classList.toggle('ai-app-hidden');
        },
        activateLeftTab: function (tabId) {
          if (left && left._activateTab) return left._activateTab(tabId);
          return false;
        },
        activateRightTab: function (tabId) {
          if (right && right._activateTab) return right._activateTab(tabId);
          return false;
        },
        // ADD a tab to the right sidebar at runtime (used by the Sidebar Gallery
        // to ADD a sidebar rather than replace the current one). Pushes onto the
        // live tabs array, rebuilds, reveals the sidebar, and activates the tab.
        addRightTab: function (tab) {
          if (!right || !tab || !tab.id) return false;
          config.rightSidebar = config.rightSidebar || {tabs: []};
          config.rightSidebar.tabs = config.rightSidebar.tabs || [];
          var existing = config.rightSidebar.tabs.filter(function (t) { return t.id === tab.id; })[0];
          if (existing) { Object.assign(existing, tab); }
          else config.rightSidebar.tabs.push(tab);
          buildSidebar(right, config.rightSidebar, 'right');
          right.classList.remove('ai-app-hidden');
          if (right._activateTab) right._activateTab(tab.id);
          _compactRefresh();
          if (_compact && _compact.active()) _compact.open('right');
          return true;
        },
        // Remove a right-sidebar tab by id (the × on closable tabs). Sidebar-only.
        removeRightTab: function (tabId) {
          if (right && right._removeTab) return right._removeTab(tabId);
          return false;
        },
        // Symmetric LEFT-sidebar add/remove (so any panel can live on either side).
        addLeftTab: function (tab) {
          if (!left || !tab || !tab.id) return false;
          config.leftSidebar = config.leftSidebar || {tabs: []};
          config.leftSidebar.tabs = config.leftSidebar.tabs || [];
          var ex = config.leftSidebar.tabs.filter(function (t) { return t.id === tab.id; })[0];
          if (ex) { Object.assign(ex, tab); } else config.leftSidebar.tabs.push(tab);
          buildSidebar(left, config.leftSidebar, 'left');
          left.classList.remove('ai-app-hidden');
          if (left._activateTab) left._activateTab(tab.id);
          _compactRefresh();
          if (_compact && _compact.active()) _compact.open('left');
          return true;
        },
        removeLeftTab: function (tabId) {
          if (left && left._removeTab) return left._removeTab(tabId);
          return false;
        },
        // Re-derive BOTH sidebars from fresh tab lists (used after a cross-side
        // MOVE: the page recomputes left/right from its single-source list +
        // the new side override, then calls this to rebuild both regions).
        setSidebars: function (lists) {
          lists = lists || {};
          if (left && lists.left) { config.leftSidebar = config.leftSidebar || {}; config.leftSidebar.tabs = lists.left; buildSidebar(left, config.leftSidebar, 'left'); left.classList.remove('ai-app-hidden'); }
          if (right && lists.right) { config.rightSidebar = config.rightSidebar || {}; config.rightSidebar.tabs = lists.right; buildSidebar(right, config.rightSidebar, 'right'); if (lists.right.length) right.classList.remove('ai-app-hidden'); }
          _compactRefresh();
          if (lists.activate) { var sideCtl = (lists.activateSide === 'left') ? left : right; if (sideCtl && sideCtl._activateTab) sideCtl._activateTab(lists.activate); }
          return true;
        },
        updateAccount: function (acct) { try { _updateAccount(acct); } catch (e) { /* no-op */ } },
        menu: _menuCtl,
      };

      // The real framework AppUI exposes the sidebar toggles on the GLOBAL
      // AppUI (see pylon/appui/src/index.js), and app.js's View menu calls
      // AppUI.toggleLeftSidebar()/toggleRightSidebar() accordingly. The shim
      // previously only put them on the returned shell, so the global calls
      // were undefined and the View→"Toggle sidebar" items silently no-op'd.
      // Mirror the contract: delegate the global methods to the current shell.
      AppUI.toggleLeftSidebar = function () { return shell.toggleLeftSidebar(); };
      AppUI.toggleRightSidebar = function () { return shell.toggleRightSidebar(); };
      // Shared status facility on the GLOBAL AppUI + the bottom-right log button.
      AppUI.setStatus = function (text) { return _statusSet(text); };
      AppUI.showStatusLog = function () { return _statusShowLog(); };
      AppUI.toast = function (text, type) { return _toast(text, type); };
      // Log-only (append to history WITHOUT writing the bar text) — for a page
      // that renders its own status text span but still wants its messages in
      // the shared 📋 history.
      AppUI.logStatus = function (text) {
        if (text) { _STATUS_LOG.push({ t: new Date(), text: String(text) });
          if (_STATUS_LOG.length > _STATUS_MAX) _STATUS_LOG.shift(); }
      };
      try { _mountStatusLogButton(); } catch (e) { /* no statusbar region */ }

      if (typeof config.onReady === 'function') {
        // Match AppUI: onReady fires after the shell is mounted.
        setTimeout(function () {
          config.onReady();
        }, 0);
      }
      return shell;
    },
  };

  window.AppUI = AppUI;

