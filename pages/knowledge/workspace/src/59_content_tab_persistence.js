  // Content-tab persistence and restoration, independent of the mounted DOM.
  function _createContentTabPersistence({getStorage, getScope, isSelfScope, isIntroDismissed}) {
    function key() { return "remote_ws.contentTabs.open." + getScope(); }
    function read() {
      try {
        var saved = JSON.parse(getStorage().getItem(key()) || "null");
        return saved && Array.isArray(saved.tabs) ? saved : null;
      } catch (_) { return null; }
    }
    function activeId(api) {
      var active = api && api.active && api.active();
      return active && typeof active === "object" ? active.id : active;
    }
    function save(api, records) {
      try {
        var order = [];
        if (api && api.tabs) api.tabs().forEach(function (tab) {
          var record = records[tab.id];
          if (record) order.push({name: record.name, path: record.path});
        });
        var activePath = null;
        try {
          var id = activeId(api);
          if (id && records[id]) activePath = records[id].path;
        } catch (_) {}
        getStorage().setItem(key(), JSON.stringify({tabs: order, active: activePath}));
      } catch (_) {}
    }
    function restore({api, byId, byPath, tabIcon, addOpen, switchTab, setCurrent}) {
      var saved = read();
      if (!saved || !saved.tabs.length) return false;
      saved.tabs.forEach(function (record) {
        if (!record || !record.path || Object.hasOwn(byPath, record.path)) return;
        if (getScope() !== "conn" && !isSelfScope(String(record.path))) return;
        try {
          if (String(record.path).indexOf("getting-started.htm") >= 0 &&
              (isIntroDismissed() || getStorage().getItem("remote_ws.introDismissed") === "1")) return;
        } catch (_) {}
        var tab = api.add({title: record.name, icon: tabIcon(record.name), data: {path: record.path}});
        byId[tab.id] = {name: record.name, path: record.path};
        byPath[record.path] = tab.id;
        addOpen(record.name, record.path);
      });
      var activeId = saved.active && Object.hasOwn(byPath, saved.active) && byPath[saved.active];
      if (!activeId && api && api.tabs && api.tabs().length) activeId = api.tabs()[0].id;
      if (activeId) switchTab(activeId);
      var active = byId[activeId];
      if (active) setCurrent({name: active.name, path: active.path});
      return true;
    }
    return {read: read, save: save, restore: restore, activeId: activeId};
  }
