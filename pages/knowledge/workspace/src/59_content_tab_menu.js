  // File-tab menu actions, with live record/selection dependencies.
  function _createContentTabMenu({getRecord, getActive, status, _stripVfs, sshUrl, _urlParam}) {
    return function (ev, tab, actions) {
          ev.preventDefault();
          var rec = getRecord(tab.id) || {};
          var items = [
            { label: "Close", action: function () { actions.close(); } },
            { label: "Close others", action: function () { actions.closeOthers(); } },
            { label: "Close all", action: function () { actions.closeAll(); } },
            { separator: true },
            { label: "Copy path", action: function () {
                try { (navigator.clipboard && navigator.clipboard.writeText)
                  ? navigator.clipboard.writeText(rec.path || "") : 0; status("path copied"); } catch (e) {} } },
            { label: "Copy preview link", action: function () {
                try {
                  var u = new URL(window.location.href);
                  // Single canonical deep link: ?vfs=vfs://{transport}://host/path
                  // — the FULL protocol is kept (see _writeDeepLink) so the link
                  // round-trips unambiguously + always shows what it is.
                  u.search = ""; u.searchParams.set("vfs", _stripVfs(sshUrl(rec.path || "")));
                  var isActive = false;
                  try { var a = getActive(); isActive = !!(a && a.id === tab.id); } catch (e) {}
                  if (isActive) {
                    ["template_file", "previewer", "layout", "show_hidden"].forEach(function (k) {
                      var v = _urlParam(k);
                      if (v) u.searchParams.set(k, v);
                    });
                  }
                  var link = u.pathname + u.search.replace(/%2F/gi, "/").replace(/%3A/gi, ":");
                  (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(location.origin + link) : 0;
                  status("preview link copied");
                } catch (e) {} } }
          ];
          try {
            if (window.AppUIContextMenu && AppUIContextMenu.show) {
              AppUIContextMenu.show(ev, items);
            } else if (window.AppUIContextMenu && AppUIContextMenu.open) {
              AppUIContextMenu.open(ev, items);
            } else {
              // No context-menu component → at least offer close via confirm-less default.
              actions.close();
            }
          } catch (e) { try { actions.close(); } catch (e2) {} }
    };
  }
