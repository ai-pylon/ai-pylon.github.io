  var _histHost = null;
  function renderHistory(host) { _histHost = host; _paintHistory(); }
  function _paintHistory() {
    var host = _histHost; if (!host) return;
    try { host.style.height = "100%"; host.style.overflow = "hidden"; } catch (e) {}
    var items = _history.list();
    if (!items.length) {
      host.innerHTML = '<div class="ws-hint" style="padding:10px;font-size:12px">No history yet.<br>Files you open appear here (most recent first).</div>';
      return;
    }
    function esc2(s) { return esc(String(s == null ? "" : s)); }
    var rows = items.map(function (f) {
      var badge = f.local
        ? '<span title="local (this host)" style="color:var(--text-dim,#9aa0a6);font-size:10px">⌂</span>'
        : '<span title="remote: ' + esc2(f.host) + '" style="color:var(--accent,#5865f2);font-size:10px">☁</span>';
      return '<div class="hist-row" data-url="' + esc2(f.url) + '" title="' + esc2(f.url) + '" ' +
        'style="display:flex;align-items:center;gap:6px;padding:4px 8px;cursor:pointer;font-size:12px">' +
        badge + '<span>📄</span>' +
        '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc2(f.name) + '</span>' +
        '<a href="#" class="hist-del" data-url="' + esc2(f.url) + '" title="Remove from history" ' +
        'style="text-decoration:none;color:var(--text-dim,#9aa0a6);padding:0 3px">&#10005;</a></div>';
    }).join("");
    host.innerHTML =
      '<div style="height:100%;display:flex;flex-direction:column">' +
      '<div class="hist-list" style="flex:1 1 auto;min-height:0;overflow:auto;padding:2px 0">' + rows + '</div>' +
      // FILTER + Clear at the BOTTOM (footer): list fills the top, controls pin low.
      '<div id="hist-filter" style="flex:0 0 auto;padding:4px 8px;border-top:1px solid var(--border,#3f4147)"></div>' +
      '<div style="flex:0 0 auto;display:flex;justify-content:flex-end;padding:4px 8px;border-top:1px solid var(--border,#3f4147)">' +
      '<a href="#" id="hist-clear" style="font-size:11px;text-decoration:underline;color:var(--text-dim,#9aa0a6)">Clear history</a></div>' +
      '</div>';
    // Collapsible FILTER (live name filter over the history rows), bottom-placed.
    try {
      var _hfSlot = host.querySelector("#hist-filter");
      if (_hfSlot && typeof _collapsibleFilterBar === "function") {
        _hfSlot.appendChild(_collapsibleFilterBar(function () {
          var inp = document.createElement("input");
          inp.className = "ai-input";
          inp.type = "text";
          inp.placeholder = "filter history by name…";
          inp.style.cssText = "width:100%;font-size:12px;padding:3px 6px;box-sizing:border-box";
          inp.addEventListener("input", function () {
            var q = (inp.value || "").trim().toLowerCase();
            [].forEach.call(host.querySelectorAll(".hist-row"), function (r) {
              var nm = (r.textContent || "").toLowerCase();
              r.style.display = (!q || nm.indexOf(q) >= 0) ? "" : "none";
            });
          });
          return inp;
        }, "history", "bottom"));
      }
    } catch (e) {}
    var clr = host.querySelector("#hist-clear");
    if (clr) clr.onclick = function (e) { e.preventDefault(); if (window.confirm("Clear the open-file history?")) { _history.clear(); _paintHistory(); } };
    var listEl = host.querySelector(".hist-list");
    listEl.querySelectorAll(".hist-row").forEach(function (row) {
      var url = row.getAttribute("data-url");
      row.onclick = function (e) {
        if (e.target.classList && e.target.classList.contains("hist-del")) return;
        var nm = (row.textContent || url).trim();
        try { previewFile(nm, url); } catch (ex) { status("could not open " + url); }
      };
    });
    listEl.querySelectorAll(".hist-del").forEach(function (x) {
      x.onclick = function (e) { e.preventDefault(); e.stopPropagation(); _history.remove(x.getAttribute("data-url")); _paintHistory(); };
    });
  }
