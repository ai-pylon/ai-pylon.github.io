// analytics/auto_convert — AppUI page: watch-folder rules and their per-file state.
// AppUIToolbar (new rule) + AppUIDataTable (rules; files of the picked rule) + the processing report.
(function () {
  "use strict";
  var API = "/v1/apps/analytics/auto_convert/";
  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json", "X-Confirm": "true"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
  function ok(p) { return p.then(function (r) { if (!r.ok) throw new Error(r._error || "failed"); return r; }); }
  function el(tag, attrs) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    return n;
  }

  window.AppUIReady.then(function () {
    AppUI.createApp({
      id: "analytics-auto-convert", title: "Auto Convert", statusBar: {},
      content: {render: function (root) {
        root.replaceChildren();
        var top = el("div"), body = el("div", {style: "padding:8px;overflow:auto;height:100%"});
        root.appendChild(top); root.appendChild(body);
        var note = el("div", {style: "font-size:12px;padding:4px 0;min-height:16px"}), rep = el("pre", {style: "font-size:12px;white-space:pre-wrap"});
        var rulesBox = el("div"), filesBox = el("div");
        [note, el("h3", {text: "Rules"}), rulesBox, el("h3", {text: "Files"}), rep, filesBox].forEach(function (n) { body.appendChild(n); });
        var picked = null, timer = 0;
        function status(t, bad) { note.textContent = t; note.style.color = bad ? "var(--danger,#e5534b)" : ""; try { AppUI.setStatus(t); } catch (e) { /* optional */ } }
        function val(id) { return bar.element.querySelector("#" + id).value.trim(); }
        function table(box, cols, rows, opts) {
          box.replaceChildren();
          return AppUIDataTable.create(Object.assign({container: box, columns: cols, items: rows, maxRows: 500, empty: "nothing yet"}, opts || {}));
        }
        function loadRules() {
          return ok(api("status", {})).then(function (r) {
            table(rulesBox, [{id: "id", label: "Rule", sortable: true}, {id: "folder", label: "Folder", filterable: true},
              {id: "converter", label: "Converter"}, {id: "patterns", label: "Patterns", render: function (x) { return x.patterns.join(" "); }},
              {id: "enabled", label: "On", render: function (x) { return x.enabled ? "yes" : "paused"; }},
              {id: "counts", label: "Files", render: function (x) { return Object.keys(x.counts).map(function (k) { return k + " " + x.counts[k]; }).join(", "); }}],
              r.rules, {getId: function (x) { return x.id; }, onRowClick: function (x) { picked = x.id; loadFiles(); }});
            if (!picked && r.rules.length) { picked = r.rules[0].id; loadFiles(); }
            status(r.rules.length + " rules; poller " + (r.poller ? "running" : "not running"));
          }).catch(function (e) { status(String(e.message || e), true); });
        }
        function loadFiles() {
          if (!picked) return;
          ok(api("files", {id: picked})).then(function (r) {
            table(filesBox, [{id: "status", label: "Status", sortable: true, filterable: true}, {id: "name", label: "File", sortable: true, filterable: true},
              {id: "size", label: "Bytes", sortable: true}, {id: "duration_s", label: "Seconds", sortable: true},
              {id: "attempts", label: "Tries"}, {id: "out_dir", label: "Output"}, {id: "error", label: "Error"}],
              r.files.map(function (f, i) { return Object.assign({_id: i}, f); }), {getId: function (f) { return f._id; }});
          });
          ok(api("report", {id: picked})).then(function (r) {
            var d = r.duration;
            rep.textContent = "rule " + picked + ":  " + Object.keys(r.counts).map(function (k) { return k + " " + r.counts[k]; }).join(", ") +
              (d ? "\nconverted " + d.files + " files: avg " + d.avg_s + " s, median " + d.median_s + " s, max " + d.max_s + " s, " + d.total_mb + " MB" : "") +
              (r.error_types.length ? "\nfailures: " + r.error_types.map(function (e) { return e.error + " x" + e.files; }).join("; ") : "");
          });
        }
        function add() {
          var args = {folder: val("ac-folder"), converter: val("ac-conv"), confirm: true};
          if (val("ac-pattern")) args.patterns = val("ac-pattern");
          ok(api("rule_add", args)).then(function (r) { picked = r.id; status("rule " + r.id + " added"); loadRules(); })
            .catch(function (e) { status(String(e.message || e), true); });
        }
        function act(op, extra) {
          if (!picked) return status("pick a rule first", true);
          ok(api(op, Object.assign({id: picked, confirm: true}, extra || {}))).then(function () { loadRules(); loadFiles(); status(op + " done"); })
            .catch(function (e) { status(String(e.message || e), true); });
        }
        var bar = AppUIToolbar.create({container: top, label: "Watch folder rule", items: [
          {type: "input", id: "ac-folder", placeholder: "C:\\traces\\incoming"},
          {type: "input", id: "ac-conv", placeholder: "converter: pm_event | pm_counter | bb | log_trace | dcgm"},
          {type: "input", id: "ac-pattern", placeholder: "pattern (optional) *.gpb.gz"},
          {label: "Add rule", primary: true, action: add},
          {separator: true},
          {label: "Run now", action: function () { act("run_now"); }},
          {label: "Pause", action: function () { act("rule_pause"); }},
          {label: "Resume", action: function () { act("rule_pause", {paused: false}); }},
          {label: "Retry failed", action: function () { act("retry"); }},
          {label: "Remove", action: function () { act("rule_remove"); picked = null; }}
        ]});
        ["ac-folder", "ac-conv", "ac-pattern"].forEach(function (id) {
          var i = bar.element.querySelector("#" + id); i.spellcheck = false;
          i.style.cssText += ";width:" + (id === "ac-folder" ? "min(30vw,420px)" : "230px") + ";font-family:ui-monospace,Consolas,monospace";
        });
        loadRules();
        timer = setInterval(function () { if (document.hidden) return; loadRules(); }, 5000);
        window.addEventListener("beforeunload", function () { clearInterval(timer); });
      }},
    });
  });
})();
