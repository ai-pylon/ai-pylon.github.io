/* Gallery demo for request-dialog.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * It walks a LIVE provider dialog (ai/vrs.dialog: FPT backlog, code flow, ...) or a STUB one (opts.call) - nothing is sent anywhere. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el, btn = kit.btn, esc = kit.esc;
  AppUIDemos.register({
    name: "Request dialog",
    global: "AppUIRequestDialog",
    what: "Forms a structured request {vrs, request} with a retrieval provider's dialog (the program + filters, the function + direction); the provider answers it as is, no LLM. open({request}) prefills it for an edit.",
    code: "AppUIRequestDialog.open({ uri: 'vrs://fpt/backlog',\n  onDone: function (text, r) { composer.value = text; } });\nAppUIRequestDialog.parse('{\"vrs\":\"vrs://fpt/backlog\",\"request\":{\"program\":\"1570\"}}');",
    demo: function (host) {
      var out = el("pre", "margin:8px 0 0;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;white-space:pre-wrap;min-height:3em");
      var status = el("div", "font-size:11px;color:var(--text-muted);margin-top:4px");
      out.textContent = "(the formed request appears here)";
      function show(text, r) { out.textContent = text; status.textContent = r && r.complete ? "complete - a chat would answer it as is" : "not complete yet - the provider would say what is missing"; }
      host.appendChild(btn("open()", function () {
        AppUIRequestDialog.targets().then(function (list) {
          if (!list.length) { status.textContent = "no retrieval provider with a dialog is running"; return; }
          AppUIRequestDialog.open({ uri: list[0].uri, doneLabel: "Show the request", onDone: show });
        });
      }));
      host.appendChild(btn("open({request}) - edit", function () {
        var prev = AppUIRequestDialog.parse(out.textContent);
        if (!prev) { status.textContent = "form a request first"; return; }
        AppUIRequestDialog.open({ uri: prev.vrs, request: prev.request, doneLabel: "Show the request", onDone: show });
      }));
      host.appendChild(btn("targets()", function () {
        AppUIRequestDialog.targets().then(function (list) {
          status.innerHTML = list.length ? list.map(function (t) { return esc(t.label) + " <code>" + esc(t.uri) + "</code>"; }).join("<br>") : "none";
        });
      }));
      // a STUB provider (opts.targets + opts.call): a program tree with tick boxes, groups, a dropdown, pills and a live count
      host.appendChild(btn("stub: tree + groups + live count", function () {
        var tree = [{ value: "1", label: "RAN" }, { value: "11", label: "RAN Tribe A", parent: "1" }, { value: "12", label: "RAN Tribe B", parent: "1" },
          { value: "2", label: "Core" }, { value: "21", label: "Core Tribe C", parent: "2" }];
        var items = [{ t: "MR", s: "Ong" }, { t: "MR", s: "Dn" }, { t: "SP", s: "Ong" }, { t: "SP", s: "New" }, { t: "WP", s: "Dn" }];
        function count(req) {
          return items.filter(function (it) {
            return (!(req.types || []).length || req.types.indexOf(it.t) >= 0) && (!(req.status || []).length || req.status.indexOf(it.s) >= 0);
          }).length * [].concat(req.program || []).length;
        }
        function call(op, args) {
          var req = Object.assign({}, args.request || {}), d = req._dialog || {};
          delete req._dialog;
          if (!req.program) {
            var need = { ok: true, need: "program", field: "program", kind: "multi", display: "tree", question: "Which program?", version: "t1", request: req };
            if ((d.versions || {}).program !== "t1") need.choices = tree;
            return Promise.resolve(need);
          }
          var showing = count(req);
          if (d.count_only) return Promise.resolve({ ok: true, count_only: true, showing: showing, showing_text: "Showing " + showing + " Items" });
          var prog = { field: "program", label: "Programs", kind: "multi", display: "tree", required: true, reask: true, version: "t1", group: "Filters" };
          if ((d.versions || {}).program !== "t1") prog.choices = tree;
          return Promise.resolve({ ok: true, need: null, complete: true, live: true, recount: true, showing: showing,
            showing_text: "Showing " + showing + " Items", request: req, optional_fields: [prog,
              { field: "types", label: "Type", kind: "multi", group: "Filters", choices: [{ value: "MR", title: "Main Requirement", count: 2 }, { value: "SP", title: "Sub Project", count: 2 }, { value: "WP", count: 1 }] },
              { field: "status", label: "Status", kind: "multi", group: "Filters", choices: [{ value: "New", count: 1 }, { value: "Ong", title: "Ongoing", count: 2 }, { value: "Dn", title: "Done", count: 2 }] },
              { field: "fields", label: "More columns", kind: "multi", display: "dropdown", group: "Columns of the answer", suggested: ["dod"],
                note: "always shown: id, name, type, status",
                choices: [{ value: "dod", label: "Definition of Done" }, { value: "est", label: "Estimates" }, { value: "rel", label: "Releases" }] }] });
        }
        AppUIRequestDialog.open({ uri: "vrs://demo/backlog", targets: [{ uri: "vrs://demo/backlog", label: "Demo - backlog (stub)" }], call: call,
          doneLabel: "Show the request", onDone: show });
      }));
      host.appendChild(out);
      host.appendChild(status);
    },
  });
})();
