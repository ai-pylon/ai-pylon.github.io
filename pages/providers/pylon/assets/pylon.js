// providers/pylon — the pylon:// endpoint: other pylon-servers (hosts) whose own vis / vrs / vfs providers answer
// vis://pylon://<host>/..., vrs://pylon://<host>/..., vfs://pylon://<host>/... Served at /apps/providers/pylon/.
// The hosts table (AppUIDataTable): add / test / remove; an address box opens one pylon:// address.
(function () {
  "use strict";
  function call(app, op, args) {
    return fetch("/v1/apps/" + app + "/" + op, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
  function api(op, args) { return call("providers/pylon", op, args); }
  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(text, attr, fn) {
    var b = el("button", "font-size:11px;margin-right:4px", text);
    b.type = "button";
    if (attr) b.setAttribute("data-pl", attr);
    b.onclick = fn;
    return b;
  }
  function err(r) { return (r && (r._error || r.error)) || "failed"; }

  // ---- LEFT SIDEBAR: every host and, under it, its layers - VFS (its file locations), VIS (its providers), VRS (its
  // retrieval collections), Workspaces (the ws:// roots it exposes) and Tools (its tool catalog). Everything loads on
  // expand through this app's read-only layer ops (fs_list / vis_children / vrs_collections), so it runs THERE.
  var LAYERS = [
    {id: "vfs", name: "VFS - files", icon: "\uD83D\uDCC1"},
    {id: "vis", name: "VIS - providers", icon: "\uD83E\uDDED"},
    {id: "vrs", name: "VRS - retrieval", icon: "\uD83D\uDD0E"},
    {id: "ws", name: "Workspaces", icon: "\uD83D\uDDC2"},
    {id: "tools", name: "Tools", icon: "\uD83E\uDDF0"}];
  var SEL = {bar: null};
  var SELF_NAME = '';                              // this server's own host name (host_list transport 'self')
  function hostKids(h) {
    return LAYERS.map(function (L) {
      return {name: L.name, path: "L:" + h + ":" + L.id, icon: L.icon, hasChildren: true, data: {kind: "layer", layer: L.id, host: h}};
    });
  }
  // a fs_list entry -> a tree node; its url is vfs://pylon://<host>/<inner> and the provider path is <host>/<inner>
  // A LINK STUB (<name>.<layer>.pylon, framework/link_stubs.py) is a link node that expands into its TARGET. file/vfs marks
  // the entry (entry.link, address = the target usable from here) and AppUILinkStub (appui foundation) reads / routes it.
  function fsNode(e) {
    var p = String(e.url || "").replace(/^vfs:\/\/pylon:\/\//, "");
    var dir = e.kind === "dir";
    var lk = !dir && window.AppUILinkStub ? AppUILinkStub.fromEntry(e) : null;
    if (lk) {
      return {name: AppUILinkStub.title(lk) || String(e.name), path: "F:" + p, icon: "\uD83D\uDD17", hasChildren: lk.layer !== "vrs", badge: lk.layer + " link",
              data: {kind: "link", layer: lk.layer, p: p, link: lk.pending ? null : lk, address: "pylon://" + p.replace(/^([^/]+)\//, "$1/vfs://")}};
    }
    return {name: e.title || e.name, path: "F:" + p, icon: dir ? "\uD83D\uDCC1" : "\uD83D\uDCC4", hasChildren: dir,
            data: {kind: "vfs", p: p, dir: dir, address: "pylon://" + p.replace(/^([^/]+)\//, "$1/vfs://")}};
  }
  // a stub's target as the provider path on the stub's host: {layer, path: "<host>/<inner>", target}. From the listing's
  // entry.link, else file/vfs.link_resolve of the stub url (AppUILinkStub.route turns the address into the host path).
  function linkTarget(d) {
    if (d.resolved) return Promise.resolve(d.resolved);
    var have = d.link ? Promise.resolve(d.link) : AppUILinkStub.resolve("vfs://pylon://" + d.p);
    return have.then(function (lk) {
      var r = AppUILinkStub.route(lk);
      if (!r.hostPath) throw new Error("not a link target: " + (lk.target || ""));
      d.resolved = {layer: r.layer, path: r.hostPath, target: lk.target, title: lk.title || ""};
      return d.resolved;
    });
  }
  function linkKids(d) {
    return linkTarget(d).then(function (t) {
      if (t.layer === "vfs") return api("fs_list", {path: t.path}).then(function (r) { return r.ok ? (r.entries || []).map(fsNode) : [msgNode("E:" + t.path, err(r))]; });
      if (t.layer === "vis") return api("vis_children", {path: t.path}).then(function (r) { return r.ok ? (r.children || []).map(visNode) : [msgNode("E:" + t.path, err(r))]; });
      return [];
    }).catch(function (e) { return [msgNode("E:" + d.p, "link: " + e.message)]; });
  }
  function visNode(c) {
    var p = String(c.path || "");
    var m = /^([^/]+)\/tool_catalog:\/\/(.+\.[a-z0-9_]+)$/.exec(p);   // a TOOL leaf of a host's tool catalog: <host>/tool_catalog://<group>/<app>.<op>
    if (m && c.has_children === false) {
      return {name: c.title || p, path: "V:" + p, icon: "\u2699\uFE0F", hasChildren: false,
              data: {kind: "tool", host: m[1], address: "pylon://" + m[1] + "/tool://" + m[2]}};
    }
    return {name: c.title || p, path: "V:" + p, icon: c.kind === "provider" ? "\uD83E\uDDED" : (c.has_children ? "\uD83D\uDCC2" : "\u2022"),
            hasChildren: c.has_children !== false, badge: c.badge || null,
            data: {kind: "vis", p: p, address: "pylon://" + p.replace(/^([^/]+)\//, "$1/vis://")}};
  }
  function msgNode(path, text) { return {name: text, path: path, icon: "\u2139\uFE0F", hasChildren: false, data: {kind: "msg"}}; }
  // the VRS branch of a host is paged (a host can have hundreds of collections): VRS_PAGE at a time, the rest behind a
  // "Load more" node that appends the next page to the SAME children (tree.setChildren replaces the list, so the loaded ones are kept)
  var VRS_PAGE = 100, VRS_ALL = {}, TREE = null;
  function vrsNode(h, c) {
    var inner = String(c.id).slice(h.length + 1);
    return {name: String(c.title || c.id).replace(new RegExp("^" + h + " \\u00b7 "), ""), path: "R:" + c.id, icon: "\uD83D\uDD0E", hasChildren: false,
            data: {kind: "vrs", address: "pylon://" + h + "/vrs://" + inner, description: c.description || "",
                   // what the VRS page lists: its OWN collections for this server (vrs://glean://all), the pylon provider's for another host
                   vrsUri: h === SELF_NAME ? "vrs://" + inner : "vrs://pylon://" + h + "/" + inner}};
  }
  function vrsPage(h, offset) {
    return api("vrs_collections", {path: h, page_limit: VRS_PAGE, page_offset: offset}).then(function (r) {
      if (!r.ok) return [msgNode("E:" + h + ":vrs", err(r))];
      var mine = (r.collections || []).filter(function (c) { return String(c.id || "").indexOf(h + "/") === 0; });
      if (!mine.length && !offset) return [msgNode("E:" + h + ":vrs", "no retrieval collections on " + h)];
      var all = (offset ? VRS_ALL[h] || [] : []).concat(mine.map(function (c) { return vrsNode(h, c); }));
      VRS_ALL[h] = all;
      if (!r.has_more) return all;
      return all.concat([{name: "Load more\u2026 (" + (r.total - r.next_offset) + " left)", path: "M:" + h + ":vrs:" + r.next_offset, icon: "\u22EF",
                          hasChildren: false, data: {kind: "more", host: h, next: r.next_offset}}]);
    });
  }
  function loadMoreVrs(d) {
    return vrsPage(d.host, d.next).then(function (kids) { if (TREE) TREE.setChildren("L:" + d.host + ":vrs", kids); return kids; });
  }
  function expandLayer(d) {
    var h = d.host;
    if (d.layer === "vfs") return api("fs_list", {path: h}).then(function (r) {
      if (!r.ok) return [msgNode("E:" + h + ":vfs", err(r))];
      return (r.entries || []).filter(function (e) { return String(e.url || "").indexOf("ws://") < 0; }).map(fsNode);
    });
    if (d.layer === "ws") return api("ws_list", {path: h}).then(function (r) {
      if (!r.ok) return [msgNode("E:" + h + ":ws", err(r))];
      var ws = (r.workspaces || []).map(function (w) {
        var n = fsNode({name: w.name, kind: "dir", url: w.url});
        n.badge = w.current ? "current" : (w.default ? "default" : (w.exists === false ? "missing" : null));
        n.data.description = w.path;
        return n;
      });
      return ws.length ? ws : [msgNode("E:" + h + ":ws", "no workspaces registered on " + h)];
    });
    if (d.layer === "vis") return api("vis_children", {path: h}).then(function (r) {
      if (!r.ok) return [msgNode("E:" + h + ":vis", err(r))];
      return (r.children || []).filter(function (c) { return !/^[^/]+\/(tool_catalog|tools|tool_guides):\/\/$/.test(c.path); }).map(visNode);
    });
    if (d.layer === "tools") return api("vis_children", {path: h + "/tool_catalog://"}).then(function (r) {
      return r.ok ? (r.children || []).map(visNode) : [msgNode("E:" + h + ":tools", err(r))];
    });
    if (d.layer === "vrs") return vrsPage(h, 0);
    
    return Promise.resolve([]);
  }
  // where a selected node opens in a full page: the workspace previews vis:// and vfs:// addresses of any pylon host
  // (checked: vis://pylon://<host>/... and vfs://pylon://<host>/...), the VIS bench browses vis nodes, ai/vrs asks a collection
  function openLinks(d) {
    if (d.kind === "vis") return [["Open in workspace", "/apps/knowledge/workspace/?vfs=" + encodeURIComponent("vis://pylon://" + d.p)],
                                  ["Open in VIS", "/apps/knowledge/vis/?vis=" + encodeURIComponent("vis://pylon://" + d.p)]];
    if (d.kind === "vfs") return [["Open in workspace", "/apps/knowledge/workspace/?vfs=" + encodeURIComponent("vfs://pylon://" + d.p)],
                                  ["Open in files", "/apps/file/vfs/?path=" + encodeURIComponent("vfs://pylon://" + d.p)]];
    if (d.kind === "vrs") return [["Open in VRS", "/apps/ai/vrs/?uri=" + encodeURIComponent(d.vrsUri || d.address)]];
    return [];
  }
  // ---- PREVIEW of the selected node, in place: the shared AppUIAddressPreview (one rule set for every page: link stubs,
  // VIS nodes - with their provider's own page embedded - and files by their app previewer, images, pdf or text read in
  // byte ranges). The tree owns the URL; a folder is browsed in the tree, so it has no preview.
  var PV = null, PV_READY = null;
  function previewAddress(d) {
    if (d.kind === "vis") return "vis://pylon://" + d.p;
    if (d.kind === "link" || (d.kind === "vfs" && !d.dir)) return "vfs://pylon://" + d.p;
    return null;
  }
  function preview(d) {
    var P = SEL.preview, address = previewAddress(d);
    if (!P) return;
    if (!address) { P.style.display = "none"; if (PV) PV.show(""); return; }
    P.style.display = "block";
    PV_READY = PV_READY || AppUIAssets.load("addressPreview");
    PV_READY.then(function () {
      if (!PV) PV = AppUIAddressPreview.create({container: P});
      PV.show(address);
    }).catch(function (e) { P.replaceChildren(el("div", "color:var(--color-error,#c62828)", "preview unavailable: " + e.message)); });
  }
  function selBar() {
    var wrap = el("div", "");
    var bar = el("div", "display:none;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;margin-bottom:8px;border:1px solid var(--border);" +
                        "border-radius:var(--radius-sm);background:var(--bg-elevated);font-size:12px");
    bar.setAttribute("aria-live", "polite");
    SEL.bar = bar;
    SEL.runner = el("div", "display:none;margin-bottom:12px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);font-size:12px");
    SEL.runner.id = "pl-runner";
    SEL.preview = el("div", "display:none;margin-bottom:12px");
    SEL.preview.id = "pl-preview";
    wrap.append(bar, SEL.runner, SEL.preview);
    return wrap;
  }

  // ---- TOOL RUNNER: a selected tool of a host's catalog -> its params as inputs, Run on THAT host, the reply below.
  // platform/provider_router.tool_describe / tool_call {uri: pylon://<host>/tool://<group>/<app>.<op>} - a read-only op
  // runs at once; any other op is a dry run first and runs for real only after an explicit confirmation.
  function parseVal(v) {
    var s = String(v);
    if (/^\s*$/.test(s)) return undefined;
    if (/^(true|false|null)$/.test(s.trim()) || /^-?\d+(\.\d+)?$/.test(s.trim()) || /^\s*[\[{]/.test(s)) {
      try { return JSON.parse(s); } catch (_) { /* plain text */ }
    }
    return s;
  }
  // a param hint is "<type> (optional) - what it is" (tool_describe params): the type word picks the input
  function typeOf(hint) {
    var w = (/^\s*([a-z]+)/i.exec(String(hint || "")) || [])[1];
    w = String(w || "").toLowerCase();
    if (w === "boolean" || w === "bool") return "bool";
    if (w === "integer" || w === "int" || w === "number" || w === "float") return "num";
    if (w === "array" || w === "list" || w === "object" || w === "dict" || w === "json") return "json";
    if (w === "string" || w === "str" || w === "text" || w === "path" || w === "url") return "str";
    return "";                                  // unknown: parseVal guesses, as before
  }
  function makeInput(k, hint) {
    var ty = typeOf(hint), inp;
    if (ty === "bool") {
      inp = el("select", "font-size:12px;padding:3px 6px");
      ["", "true", "false"].forEach(function (v) { var o = el("option", "", v || "(not set)"); o.value = v; inp.appendChild(o); });
    } else if (ty === "json") {
      inp = el("textarea", "font:12px ui-monospace,Consolas,monospace;padding:3px 6px;min-width:0;min-height:38px;resize:vertical");
      inp.placeholder = "JSON";
    } else {
      inp = el("input", "font-size:12px;padding:3px 6px;min-width:0");
      if (ty === "num") { inp.type = "number"; inp.step = "any"; }
    }
    inp.id = "pl-arg-" + k;
    if (ty !== "json") inp.placeholder = String(hint || "");
    inp.title = String(hint || "");
    inp._ty = ty;
    return inp;
  }
  function readInput(k, inp) {                  // -> the typed value, undefined = not set; throws an Error naming the field
    var v = inp.value;
    if (/^\s*$/.test(v)) return undefined;
    if (inp._ty === "bool") return v === "true";
    if (inp._ty === "num") { var n = Number(v); if (!isFinite(n)) throw new Error(k + " is not a number"); return n; }
    if (inp._ty === "json") { try { return JSON.parse(v); } catch (e) { throw new Error(k + " is not valid JSON: " + e.message); } }
    if (inp._ty === "str") return v;            // a declared string stays a string ("123" is not 123)
    return parseVal(v);
  }
  function writeInput(inp, v) {
    if (v === undefined || v === null) { inp.value = ""; return; }
    inp.value = inp._ty === "json" || (typeof v === "object") ? JSON.stringify(v) : String(v);
  }
  // the last RUNS_KEPT runs of each tool (this browser): pick one to fill the form again
  var RUNS_KEPT = 10;
  function runsKey(address) { return "providers-pylon.runs:" + address; }
  function loadRuns(address) { try { var a = JSON.parse(localStorage.getItem(runsKey(address)) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveRun(address, run) {
    try {
      var a = loadRuns(address).filter(function (r) { return JSON.stringify(r.args) !== JSON.stringify(run.args); });
      a.unshift(run);
      localStorage.setItem(runsKey(address), JSON.stringify(a.slice(0, RUNS_KEPT)));
    } catch (e) { /* storage full / blocked: the run history is a convenience */ }
  }
  function runLabel(r) {
    var s = JSON.stringify(r.args || {});
    return new Date(r.at).toLocaleTimeString() + (r.ok ? " \u2714 " : " \u2716 ") + r.ms + " ms  " + (s.length > 60 ? s.slice(0, 57) + "\u2026" : s);
  }
  function showTool(d) {
    var R = SEL.runner;
    if (!R) return;
    R.style.display = "block";
    R.replaceChildren(el("div", "color:var(--text-muted)", "Loading " + d.address + "\u2026"));
    call("platform/provider_router", "tool_describe", {uri: d.address}).then(function (r) {
      R.replaceChildren();
      if (!r.ok || !r.tool) { R.appendChild(el("div", "color:var(--color-error,#c62828)", err(r))); return; }
      var t = r.tool, ro = t.safety === "read_only";
      var head = el("div", "display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-bottom:4px");
      head.appendChild(el("strong", "font-size:13px", t.app + "." + t.op));
      head.appendChild(el("span", "font-size:11px;padding:0 6px;border-radius:8px;border:1px solid var(--border);color:" +
        (ro ? "var(--color-success,#2e7d32)" : "var(--color-warning,#b26a00)"), t.safety + (ro ? "" : " - dry run first")));
      head.appendChild(el("span", "color:var(--text-muted)", "on " + r.host));
      R.appendChild(head);
      if (t.description) R.appendChild(el("div", "color:var(--text-muted);margin-bottom:8px", t.description));
      var params = t.params || {}, inputs = {};
      var form = el("div", "display:grid;grid-template-columns:max-content 1fr;gap:4px 10px;align-items:center;margin-bottom:6px");
      Object.keys(params).forEach(function (k) {
        if (k === "confirm") return;                           // confirm is the Run-for-real button, not an input
        var lab = el("label", "font-family:ui-monospace,Consolas,monospace", k);
        var inp = makeInput(k, params[k]);                     // typed by the param hint: bool / number / JSON / string
        lab.setAttribute("for", inp.id);
        inputs[k] = inp;
        form.append(lab, inp);
      });
      if (!Object.keys(inputs).length) form.appendChild(el("div", "grid-column:1/-1;color:var(--text-muted)", "no arguments"));
      R.appendChild(form);
      var rawToggle = el("label", "display:block;margin:4px 0;color:var(--text-muted);cursor:pointer");
      var rawCb = el("input", ""); rawCb.type = "checkbox";
      rawToggle.append(rawCb, document.createTextNode(" raw JSON arguments (overrides the fields)"));
      var raw = el("textarea", "display:none;width:100%;min-height:70px;font:12px ui-monospace,Consolas,monospace;box-sizing:border-box");
      raw.setAttribute("aria-label", "Raw JSON arguments");
      rawCb.onchange = function () { raw.style.display = rawCb.checked ? "block" : "none"; if (rawCb.checked && !raw.value) raw.value = JSON.stringify(collect(), null, 1); };
      R.append(rawToggle, raw);
      var runsBox = el("div", "margin:4px 0");
      function drawRuns() {
        var runs = loadRuns(d.address);
        runsBox.replaceChildren();
        if (!runs.length) return;
        var sel = el("select", "font-size:11px;max-width:100%");
        sel.setAttribute("aria-label", "Recent runs of this tool");
        var o0 = el("option", "", "Recent runs (" + runs.length + ")\u2026"); o0.value = "";
        sel.appendChild(o0);
        runs.forEach(function (r, i) { var o = el("option", "", runLabel(r)); o.value = String(i); sel.appendChild(o); });
        sel.onchange = function () { if (sel.value !== "") fill(runs[Number(sel.value)].args || {}); sel.value = ""; };
        runsBox.appendChild(sel);
      }
      R.appendChild(runsBox);
      var out = el("pre", "display:none;margin:8px 0 0;padding:8px;max-height:420px;overflow:auto;background:var(--bg);border:1px solid var(--border);" +
                          "border-radius:var(--radius-sm);font:11.5px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word");
      out.setAttribute("aria-live", "polite");
      var meta = el("div", "color:var(--text-muted);margin-top:6px");
      function collect() {
        if (rawCb.checked) return JSON.parse(raw.value || "{}");
        var a = {};
        Object.keys(inputs).forEach(function (k) { var v = readInput(k, inputs[k]); if (v !== undefined) a[k] = v; });
        return a;
      }
      function fill(args) {                                    // a recent run back into the form (or the raw box)
        if (rawCb.checked) { raw.value = JSON.stringify(args, null, 1); return; }
        Object.keys(inputs).forEach(function (k) { writeInput(inputs[k], args[k]); });
      }
      function run(confirm) {
        var args;
        try { args = collect(); } catch (e) { meta.textContent = rawCb.checked ? "the raw arguments are not valid JSON: " + e.message : e.message; return; }
        var body = {uri: d.address, args: args};
        if (confirm) body.confirm = true;
        meta.textContent = (confirm ? "running for real" : (ro ? "running" : "dry run")) + "\u2026";
        out.style.display = "none";
        var t0 = performance.now();
        call("platform/provider_router", "tool_call", body).then(function (res) {
          var ms = Math.round(performance.now() - t0);
          meta.textContent = (res && res.ok === false ? "\u2716 failed" : (res && res.dry_run ? "\u25CB dry run (nothing ran)" : "\u2714 done")) + " \u00B7 " + ms + " ms";
          saveRun(d.address, {at: Date.now(), args: args, ok: !(res && res.ok === false), ms: ms});
          drawRuns();
          out.textContent = JSON.stringify(res, null, 1);
          out.style.display = "block";
        }).catch(function (e) { meta.textContent = "\u2716 " + e.message; });
      }
      var bar = el("div", "display:flex;gap:6px;margin-top:6px");
      bar.appendChild(btn(ro ? "Run" : "Dry run", "run", function () { run(false); }));
      if (!ro) bar.appendChild(btn("Run for real\u2026", "run-confirm", function () {
        var go = window.AppUIDialog && AppUIDialog.confirmAsync
          ? AppUIDialog.confirmAsync("Run " + t.app + "." + t.op + " on " + r.host + " for real? It is a '" + t.safety + "' op: it may change things there.",
                                     {danger: true, confirmText: "Run"})
          : Promise.resolve(window.confirm("Run " + t.app + "." + t.op + " on " + r.host + " for real?"));
        go.then(function (yes) { if (yes) run(true); });
      }));
      R.append(bar, meta, out);
      drawRuns();
    });
  }
  function showSel(n) {
    var d = n.data || {}, bar = SEL.bar;
    if (d.kind === "more") { loadMoreVrs(d); return; }
    if (!bar || !d.address) return;
    bar.replaceChildren();
    bar.style.display = "flex";
    bar.appendChild(el("span", "color:var(--text-muted)", "Selected"));
    var code = el("code", "font-family:ui-monospace,Consolas,monospace;word-break:break-all;flex:1;min-width:200px", d.address);
    bar.appendChild(code);
    bar.appendChild(btn("Copy", "copy", function () {
      try { navigator.clipboard.writeText(d.address); } catch (_) { /* clipboard blocked */ }
    }));
    openLinks(d).forEach(function (l) {
      bar.appendChild(btn(l[0], "open", function () { window.open(l[1], "_blank", "noopener"); }));
    });
    if (d.description) bar.appendChild(el("div", "flex-basis:100%;color:var(--text-muted)", d.description));
    if (d.kind === "tool") showTool(d);
    else if (SEL.runner) SEL.runner.style.display = "none";
    preview(d);
  }
  // ---- DEEP LINKS (?providers-pylon=<node path>&providers-pylon.parents=[<trail>]). Node paths are H:<host>,
  // L:<host>:<layer>, F:<host>/<inner> (a folder, file or link stub), V:<host>/<vis path>, R:<host>/<collection>.
  var ROUTE_KEY = "providers-pylon";
  // the host part of a node path, and the same path with another host
  function nodeHost(path) { var m = /^(?:H:|L:|[FVR]:)([^/:]+)/.exec(String(path || "")); return m ? m[1] : null; }
  function withHost(path, h) { return String(path).replace(/^(H:|L:|[FVR]:)[^/:]+/, "$1" + h); }
  // A link that names this server by its alias (self) is rewritten to its host name: the tree's nodes are named by it.
  // A link with only the node (no stored trail, e.g. typed or shared by hand) gets a trail derived from the path:
  // host -> layer -> each parent folder of a vfs path (file:///a/b, C:/a/b, alias://x/a) or the VIS provider root.
  function deriveTrail(want) {
    var h = nodeHost(want);
    if (!h) return [];
    if (/^H:/.test(want)) return [];
    if (/^L:/.test(want)) return ["H:" + h];
    var inner = String(want).slice(2 + h.length + 1), kind = want.charAt(0);
    if (kind === "R") return ["H:" + h, "L:" + h + ":vrs"];
    if (kind === "V") {
      var pm = /^([a-z0-9_]+:\/\/)/.exec(inner);
      return ["H:" + h, "L:" + h + ":vis"].concat(pm && inner !== pm[1] ? ["V:" + h + "/" + pm[1]] : []);
    }
    var m = /^([a-z][a-z0-9_]*:\/\/\/?|[A-Za-z]:\/)(.*)$/.exec(inner);   // file:/// , alias:// , app:// , C:/
    if (!m) return ["H:" + h, "L:" + h + ":vfs"];
    var root = m[1], parts = m[2].split("/").filter(Boolean), trail = ["H:" + h, "L:" + h + ":vfs"];
    var acc = root;
    if (/:\/\/$/.test(root) && !/:\/\/\/$/.test(root) && parts.length) { acc = root + parts.shift(); }   // alias://x is the root entry
    else if (/:\/\/\/$/.test(root) || /^[A-Za-z]:\/$/.test(root)) { /* file:/// and C:/ list as their own root entry */ }
    trail.push("F:" + h + "/" + acc);
    for (var i = 0; i < parts.length - 1; i++) {
      acc = acc + (/\/$/.test(acc) ? "" : "/") + parts[i];
      trail.push("F:" + h + "/" + acc);
    }
    return trail;
  }
  function fixRoute(selfName) {
    try {
      var q = new URLSearchParams(location.search), want = q.get(ROUTE_KEY);
      var stray = Array.from(q.keys()).filter(function (k) { return /^pl-preview/.test(k); });   // an old preview explorer's own route
      if (stray.length) {
        stray.forEach(function (k) { q.delete(k); });
        history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q.toString() : "") + location.hash);
      }
      if (!want) return null;
      var raw = q.get(ROUTE_KEY + ".parents"), trail = [];
      try { trail = raw ? JSON.parse(raw) : []; } catch (_) { trail = []; }
      var fix = function (p) { return selfName && nodeHost(p) === "self" ? withHost(p, selfName) : p; };
      var w2 = fix(want), t2 = (Array.isArray(trail) && trail.length ? trail : deriveTrail(w2)).map(fix);
      if (w2 !== want || JSON.stringify(t2) !== raw) {
        q.set(ROUTE_KEY, w2);
        if (t2.length) q.set(ROUTE_KEY + ".parents", JSON.stringify(t2)); else q.delete(ROUTE_KEY + ".parents");
        history.replaceState(history.state, "", location.pathname + "?" + q.toString() + location.hash);
      }
      return {want: w2, trail: t2};
    } catch (_) { return null; }
  }
  // The tree restores a deep link one level at a time (each level waits for its parent's listing). Every level's
  // listing only needs its own path, so they are all started at once here; onExpand takes the prefetched reply.
  var PREFETCH = {};
  function childrenOf(d) {
    return d.kind === "host" ? Promise.resolve(hostKids(d.host))
      : d.kind === "layer" ? expandLayer(d)
      : d.kind === "vfs" && d.dir ? api("fs_list", {path: d.p}).then(function (r) { return r.ok ? (r.entries || []).map(fsNode) : [msgNode("E:" + d.p, err(r))]; })
      : d.kind === "link" ? linkKids(d)
      : d.kind === "vis" ? api("vis_children", {path: d.p}).then(function (r) { return r.ok ? (r.children || []).map(visNode) : [msgNode("E:" + d.p, err(r))]; })
      : Promise.resolve([]);
  }
  function dataOf(path) {   // the node data a trail path stands for (what onExpand needs to list it)
    var m;
    if ((m = /^H:(.+)$/.exec(path))) return {kind: "host", host: m[1]};
    if ((m = /^L:([^:]+):(\w+)$/.exec(path))) return {kind: "layer", host: m[1], layer: m[2]};
    if ((m = /^F:(.+)$/.exec(path))) return /\.(vfs|vis|vrs)\.pylon$/.test(m[1]) ? {kind: "link", p: m[1]} : {kind: "vfs", p: m[1], dir: true};
    if ((m = /^V:(.+)$/.exec(path))) return {kind: "vis", p: m[1]};
    return null;
  }
  function prefetch(route) {
    if (!route || !route.trail.length) return;
    route.trail.forEach(function (p) {
      var d = dataOf(p);
      if (d && d.kind !== "host") PREFETCH[p] = childrenOf(d).catch(function () { return null; });
    });
    setTimeout(function () { PREFETCH = {}; }, 60000);    // only for this restore: later expands list afresh
  }
  function renderHostTree(host) {
    host.style.cssText += ";display:flex;flex-direction:column;height:100%;min-height:0";
    var top = el("div", "display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--border)");
    top.appendChild(el("strong", "flex:1;font-size:12px", "Hosts and their layers"));
    var box = el("div", "flex:1;min-height:0;overflow:auto");
    host.append(top, box);
    var tree = AppUITree.create({
      // route: a click writes the node into the URL (?…=<node path>, plus its ancestor trail) and a reload / shared
      // link re-expands that trail through onExpand and selects it again (showSel runs: bar, runner, preview)
      container: box, searchable: true, searchPlaceholder: "Filter loaded nodes\u2026", storageKey: "providers-pylon.tree", id: "providers-pylon",
      route: {param: "node", expandTimeoutMs: 45000},
      onExpand: function (n, cb) {
        var pre = PREFETCH[n.path];
        delete PREFETCH[n.path];
        var p = (pre || Promise.resolve(null)).then(function (kids) { return kids || childrenOf(n.data || {}); });
        p.then(cb, function (e) { cb([msgNode("E:" + n.path, String(e))]); });
      },
      onLoadMore: function (pager) { return pager.data && pager.data.kind === "more" ? vrsPage(pager.data.host, pager.data.next) : null; },
      onSelect: showSel
    });
    TREE = tree;
    top.appendChild(btn("\u21BB", "tree-reload", load));
    function load() {
      api("host_list", {}).then(function (r) {
        var me = (r.hosts || []).filter(function (h) { return h.transport === "self"; })[0];
        SELF_NAME = me ? me.name : "";
        prefetch(fixRoute(me && me.name));             // before setRoots: it restores the (fixed) link at once
        tree.setRoots((r.hosts || []).map(function (h) {
          var me = h.transport === "self";                 // this server itself (alias self): its label already names it
          return {name: me ? h.label || h.name : (h.label || h.name) + "  (" + h.name + ")", path: "H:" + h.name, icon: me ? "\uD83C\uDFE0" : "\uD83D\uDDA5",
                  hasChildren: true, badge: me ? "this server" : h.transport, data: {kind: "host", host: h.name, address: "pylon://" + h.name + "/"}};
        }));
      });
    }
    load();
  }

  // ---- SHARING: the other direction - what THIS PC offers to a frontend over its daemon's outbound bridge
  // (share_* ops; formerly platform/pylon_bridge). Owner-only; "not available" where no Windows daemon runs.
  function ask(text) {
    if (window.AppUIDialog && AppUIDialog.confirmAsync) { var p = el("p", "white-space:pre-wrap", text); return AppUIDialog.confirmAsync(p).catch(function () { return window.confirm(text); }); }
    return Promise.resolve(window.confirm(text));
  }
  function wss(raw) {
    var v = String(raw || "").trim(); if (!v || /^(http|ws):\/\//i.test(v)) return "";
    v = v.replace(/^(https|wss):\/\//i, "").replace(/\/+$/, ""); if (!/\/agent$/.test(v)) v += "/agent"; return "wss://" + v;
  }
  function sharing(root) {
    var box = el("div", "margin-top:18px;border-top:1px solid var(--border,#8884);padding-top:8px");
    var head = el("h3", "margin:6px 0;font-size:13px", "Sharing - what this PC offers to a frontend");
    var state = el("div", "font-size:12px;margin:4px 0"), msg = el("div", "font-size:12px;margin:6px 0;color:var(--text-muted)");
    var table = el("div"), allowBox = el("div", "margin-top:8px");
    box.appendChild(head); box.appendChild(state); box.appendChild(table); box.appendChild(allowBox); box.appendChild(msg);
    root.appendChild(box);
    var v = null, checks = {};
    function say(t, bad) { msg.textContent = t || ""; msg.style.color = bad ? "var(--text-danger,#b91c1c)" : "var(--text-muted)"; }
    function set(args, text) {
      return ask(text).then(function (ok) {
        if (!ok) return say("Cancelled.");
        args.confirm = true;
        return api("share_set", args).then(function (r) { if (!r.ok) return say(err(r), true); v = r; draw(); say("Saved - the daemon follows within a few seconds."); setTimeout(load, 3000); });
      });
    }
    function draw() {
      if (!v) return;
      var cur = (v.targets || []).filter(function (t) { return t.framework_url === v.framework_url; })[0];
      state.textContent = (v.enabled ? (v.connected ? "On - connected" : "On - connecting" + (v.last_error ? " (" + String(v.last_error).slice(0, 80) + ")" : "")) : "Off") +
        " - target: " + (cur ? cur.name : "none") + (v.endpoint_id ? " - endpoint " + v.endpoint_id : "") + (v.token ? "" : " - no device token here (not a daemon PC?)");
      table.replaceChildren();
      table.appendChild(btn(v.enabled ? "Turn sharing off" : "Turn sharing on", "share-toggle", function () {
        set({enabled: !v.enabled}, (v.enabled ? "Stop sharing this PC with " : "Share this PC with ") + (cur ? cur.name : "the frontend") + "?"); }));
      table.appendChild(btn("Test all targets", "share-test", function () { test(); }));
      var t = el("table", "border-collapse:collapse;font-size:12px;margin-top:6px;width:100%");
      (v.targets || []).forEach(function (x) {
        var tr = el("tr"), isCur = x.framework_url === v.framework_url, c = checks[x.framework_url];
        [(isCur ? "* " : "") + x.name, x.framework_url, x.endpoint_id || "(unchanged)",
         c === "pending" ? "testing..." : c ? (c.reachable ? "reachable " + c.rtt_ms + " ms" + (c.current ? (c.connected ? ", connected" : ", not connected") : "") : "x " + (c.error || "unreachable")) : ""
        ].forEach(function (s) { tr.appendChild(el("td", "padding:3px 6px;border-bottom:1px solid var(--border,#8884)", s)); });
        var td = el("td", "padding:3px 6px;border-bottom:1px solid var(--border,#8884)");
        var use = btn(isCur ? "Current" : "Use", "share-use", function () {
          var a = {enabled: true, framework_url: x.framework_url}; if (x.endpoint_id) a.endpoint_id = x.endpoint_id;
          set(a, "Share this PC with " + x.name + " (" + x.framework_url + ")?"); });
        use.disabled = isCur && v.enabled;
        var rm = btn("Remove", "share-rm", function () {
          set({targets: v.targets.filter(function (y) { return y.framework_url !== x.framework_url; })}, "Remove target " + x.name + "?"); });
        rm.disabled = isCur;
        td.appendChild(use); td.appendChild(btn("Test", "share-test1", function () { test(x.framework_url); })); td.appendChild(rm);
        tr.appendChild(td); t.appendChild(tr);
      });
      table.appendChild(t);
      var nm = el("input", "font-size:12px;margin:6px 4px 0 0;width:9em"), ad = el("input", "font-size:12px;margin:6px 4px 0 0;width:24em"), ep = el("input", "font-size:12px;margin:6px 4px 0 0;width:13em");
      nm.placeholder = "name"; ad.placeholder = "host, https://host/root or wss://host/root/agent"; ep.placeholder = "managed-win-<name> (optional)";
      nm.setAttribute("aria-label", "Target name"); ad.setAttribute("aria-label", "Target address"); ep.setAttribute("aria-label", "Endpoint id");
      table.appendChild(nm); table.appendChild(ad); table.appendChild(ep);
      table.appendChild(btn("Add target", "share-add", function () {
        var u = wss(ad.value), e = ep.value.trim();
        if (!/^wss:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~-]+)*\/agent$/.test(u)) return say("Enter a host, an https:// frontend URL or a wss://.../agent URL.", true);
        if (e && !/^managed-win-[a-z0-9][a-z0-9-]{0,47}$/.test(e)) return say("Endpoint id: managed-win-<name>, or empty.", true);
        var n = {name: nm.value.trim() || u.replace(/^wss:\/\//, "").replace(/\/agent$/, ""), framework_url: u}; if (e) n.endpoint_id = e;
        set({targets: (v.targets || []).filter(function (y) { return y.framework_url !== u; }).concat([n])}, "Add target " + n.name + "?");
      }));
    }
    function test(url) {
      (url ? [url] : (v.targets || []).map(function (x) { return x.framework_url; })).forEach(function (u) { checks[u] = "pending"; });
      draw();
      api("share_check", url ? {framework_url: url} : {}).then(function (r) {
        if (!r.ok) { say(err(r), true); return; }
        r.results.forEach(function (c) { checks[c.framework_url] = c; });
        var bad = r.results.filter(function (c) { return !c.reachable; }).length;
        say(bad ? bad + " target(s) not reachable from this PC." : "All tested targets are reachable from this PC.", bad > 0); draw();
      });
    }
    function drawAllow(a) {
      allowBox.replaceChildren();
      allowBox.appendChild(el("div", "font-size:12px;font-weight:600;margin-top:6px", "Apps this PC forwards to the frontend"));
      var inp = el("input", "font-size:12px;width:46em;margin:4px 4px 0 0");
      inp.value = a.apps === "default" ? "" : (a.apps || []).join(", ");
      inp.placeholder = a.apps === "default" ? "default (ai/llm_server, knowledge/workspace, ai/kiro_cli, platform/home)" : "group/name, group/*";
      inp.setAttribute("aria-label", "Forwarded apps");
      allowBox.appendChild(inp);
      allowBox.appendChild(btn("Save", "share-apps", function () {
        var list = inp.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        ask("Forward exactly these apps from this PC?\n" + (list.join("\n") || "(the default list)") + "\n\nThe daemon restarts its bridge (connected peers reconnect in seconds).").then(function (ok) {
          if (!ok) return say("Cancelled.");
          api("share_apps_set", {apps: list.length ? list : null, confirm: true}).then(function (r) { if (!r.ok) return say(err(r), true); say("Saved."); drawAllow(r); });
        });
      }));
      allowBox.appendChild(el("div", "font-size:11px;color:var(--text-muted)", "Never forwarded, whatever this says: platform/credential, platform/auth_*, platform/deploy. The frontend's own host record must also allow an app."));
    }
    function load() {
      api("share_status", {}).then(function (r) {
        if (!r.ok) { state.textContent = "Not available on this host: " + err(r); return; }
        v = r; draw();
        if (!r.token && !r.framework_url) { state.textContent = "Not available on this host (no Windows daemon bridge here)."; table.replaceChildren(); return; }
        api("share_apps", {}).then(function (a) { if (a.ok) drawAllow(a); });
      });
    }
    load();
  }
  window.AppUIReady.then(function () { return AppUIAssets.load("dataTable", "tree"); }).then(function () {
    AppUI.createApp({
      id: "providers-pylon",
      title: "Pylon hosts",
      leftSidebar: {width: 330, tabs: [{id: "hosts", label: "Hosts", active: true, render: renderHostTree}]},
      content: { render: function (root) {
        root.style.cssText = "padding:10px 14px;overflow:auto;height:100%;box-sizing:border-box";
        root.appendChild(selBar());
        window.PylonAndroid.mount(root);
        root.appendChild(el("div", "color:var(--text-muted);font-size:12px",
          "Another pylon-server's address is its own address with pylon://<host>/ in front - a local address is the " +
          "same without it: pylon://<host>/vfs:///home/x (its files, writes included), pylon://<host>/vis://mom://GNBDU " +
          "(its VIS), pylon://<host>/vrs://glean://all (its retrieval), pylon://<host>/ws://MyWs/a.md (its workspaces). " +
          "Its providers run there. A host is reached over https (base url + the NAME of a platform/credential entry " +
          "with its bearer token, e.g. a deploy token) or ssh (a platform/auth_ssh host; a forward to its loopback " +
          "pylon port)."));

        var head = el("h3", "margin:14px 0 6px;font-size:13px", "Hosts");
        head.appendChild(btn("Add host…", "add", addHost));
        root.appendChild(head);
        var box = el("div", "min-height:40px");
        root.appendChild(box);
        var table = AppUIDataTable.create({
          container: box, stateKey: "providers-pylon.hosts", maxRows: 200, empty: "No pylon hosts yet - Add host…",
          getId: function (r) { return r.name; },
          columns: [
            {id: "name", label: "Name", sortable: true},
            {id: "transport", label: "Transport", width: "80px", sortable: true},
            {id: "address", label: "Address", sortable: true},
            {id: "port", label: "Port", width: "60px", render: function (r) { return r.port || ""; }},
            {id: "credential", label: "Credential", render: function (r) { return r.credential || ""; }},
            {id: "status", label: "Test", width: "360px", render: function (r) { return r.status || ""; }},
            {id: "_act", label: "", width: "330px", render: function (r) {
              var w = el("span");
              w.appendChild(btn("Test", "test", function () { test(r.name); }));
              if (r.transport === "self") { w.appendChild(el("span", "color:var(--text-muted);font-size:11px", "this server (alias self) - built in")); return w; }
              w.appendChild(btn("Notify…", "notify", function () { notify(r.name); }));
              w.appendChild(btn("E2E test", "e2e", function () { writeTest(r.name); }));
              w.appendChild(btn("Scope", "scope", function () { scope(r.name); }));
              w.appendChild(btn("Remove", "remove", function () { remove(r.name); }));
              return w;
            }},
          ],
          items: [],
        });
        var rows = [];
        function load() {
          return api("host_list", {}).then(function (r) {
            var st = {};
            rows.forEach(function (x) { st[x.name] = x.status; });
            rows = (r.hosts || []).map(function (h) { return Object.assign({}, h, {status: st[h.name] || ""}); });
            table.setItems(rows);
          });
        }
        function setStatus(name, s) {
          rows = rows.map(function (x) { return x.name === name ? Object.assign({}, x, {status: s}) : x; });
          table.setItems(rows);
        }
        function test(name) {
          setStatus(name, "⏳ testing…");
          api("host_test", {name: name}).then(function (r) {
            if (!r.ok) { setStatus(name, "🔴 " + err(r)); return; }
            var m = r.memory && r.memory.limit ? " · mem " + Math.round(r.memory.used / 1048576) + "/" +
              Math.round(r.memory.limit / 1048576) + " MB" : "";
            setStatus(name, (r.warning ? "🟡 " : "🟢 ") + r.ms + " ms" + (r.build ? " · " + String(r.build).slice(0, 8) : "") + m +
              (r.warning ? " · " + r.warning : ""));
          });
        }
        // a notification on that host's desktop (pylon.notify: title / message / plain type only)
        function notify(name) {
          AppUIDialog.form({
            title: "Notify " + name,
            note: "Shows a desktop notification on " + name + " (its notification center too). Plain text only.",
            fields: [
              {name: "title", label: "Title", type: "text", value: "ai-pylon test", default: "ai-pylon test"},
              {name: "message", label: "Message", type: "text", value: "Sent from " + location.host, default: "Sent from " + location.host},
              {name: "type", label: "Type", type: "select", options: ["info", "success", "warning", "error"].map(
                function (t) { return {value: t, label: t}; })},
            ],
            onSubmit: function (v) {
              setStatus(name, "⏳ notifying…");
              api("notify", {host: name, title: v.title, message: v.message, type: v.type || "info", confirm: true})
                .then(function (r) {
                  var one = (r.results || [])[0] || r;
                  setStatus(name, one.ok ? "🔔 notification shown" : "🔴 " + err(one));
                });
            },
          });
        }
        // end to end: the host runs python (1+3) and writes ~/ai-pylon-test.txt, then it is read back here through
        // pylon://<host>/vfs:///... and the 4 checked (pylon.host_write_test)
        function writeTest(name) {
          setStatus(name, "⏳ python 1+3 → ~/ai-pylon-test.txt → vfs read…");
          api("host_write_test", {name: name, confirm: true}).then(function (r) {
            if (r.ok) {
              setStatus(name, "✅ python " + (r.python || "") + ": 1+3 = " + r.python_result + " · " + r.path +
                " read back via vfs · " + r.write_ms + " + " + r.read_ms + " ms");
            } else {
              setStatus(name, "🔴 " + (r.step ? r.step + ": " : "") + err(r));
            }
          });
        }
        function scope(name) {
          AppUIDialog.confirmAsync("Give " + name + " its own read-only token? A new token is installed there (with " +
            "the host's current deploy-token credential), kept here as pylon-host-" + name + ", and the host switches " +
            "to it: file/vfs, knowledge/vis, ai/vrs and providers/pylon read ops only - writes through pylon://" + name +
            " then get 403.", {confirmText: "Make scoped token"}).then(function (yes) {
            if (!yes) return;
            api("host_scope_token", {name: name, confirm: true}).then(function (r) {
              if (!r.ok) { AppUIToast.error(err(r)); return; }
              AppUIToast.success(name + " now uses " + r.credential);
              load().then(function () { test(name); });
            });
          });
        }
        function remove(name) {
          AppUIDialog.confirmAsync("Remove the pylon host " + name + "? Addresses vis:// vrs:// vfs://pylon://" + name +
            "/… stop resolving.", {danger: true, confirmText: "Remove"}).then(function (yes) {
            if (!yes) return;
            api("host_remove", {name: name, confirm: true}).then(function (r) {
              if (!r.ok) AppUIToast.error(err(r)); else load();
            });
          });
        }
        function addHost() {
          AppUIDialog.form({
            title: "Add pylon host",
            note: "https: the remote's base url (e.g. https://application-forge.…/remote/pylon-server) and the NAME " +
              "of the platform/credential entry holding its token. ssh: a platform/auth_ssh host and the remote " +
              "pylon's loopback port. A name that exists is replaced.",
            fields: [
              {name: "name", label: "Name (used in pylon://<name>/…)", type: "text", placeholder: "appforge"},
              {name: "transport", label: "Transport", type: "select",
               options: [{value: "https", label: "https"}, {value: "ssh", label: "ssh"}, {value: "http", label: "http"}]},
              {name: "address", label: "Address", type: "text", placeholder: "https://host/root  ·  an auth_ssh host"},
              {name: "port", label: "Remote pylon port (ssh)", type: "text", placeholder: "8910",
               showIf: function (v) { return v.transport === "ssh"; }},
              {name: "credential", label: "Credential name (optional)", type: "text", placeholder: "pylon-deploy-token"},
              {name: "start", label: "Start command (ssh, optional)", type: "text", placeholder: "/repo/me/ai-pylon/start.sh",
               showIf: function (v) { return v.transport === "ssh"; }},
              {name: "idle_stop_s", label: "Stop after idle seconds (ssh with start, optional)", type: "text",
               placeholder: "3600", showIf: function (v) { return v.transport === "ssh"; }},
              {name: "label", label: "Label (optional)", type: "text"},
            ],
            onSubmit: function (v) {
              var args = {name: v.name, transport: v.transport, address: v.address, credential: v.credential,
                          label: v.label};
              if (v.transport === "ssh" && v.port) args.port = Number(v.port);
              if (v.transport === "ssh" && v.start) args.start = v.start;
              if (v.transport === "ssh" && v.idle_stop_s) args.idle_stop_s = Number(v.idle_stop_s);
              api("host_add", args).then(function (dry) {          // validate first (dry run), then store
                if (!dry.ok) throw new Error(err(dry));
                return api("host_add", Object.assign(args, {confirm: true}));
              }).then(function (r) {
                if (!r.ok) throw new Error(err(r));
                AppUIToast.success("Host " + r.host.name + " saved");
                return load().then(function () { test(r.host.name); });
              }).catch(function (e) { AppUIToast.error("Host not saved: " + e.message); });
            },
          });
        }

        // open one pylon:// address through the layer that owns it
        root.appendChild(el("h3", "margin:16px 0 6px;font-size:13px", "Open an address"));
        var bar = el("div", "display:flex;gap:6px");
        var inp = el("input", "flex:1;padding:4px 6px;font-family:monospace");
        inp.placeholder = "pylon://appforge/vis://mom://   ·   pylon://appforge/vfs:///home   ·   pylon://appforge/ws://MyWs";
        inp.setAttribute("aria-label", "Address");
        bar.appendChild(inp);
        bar.appendChild(btn("Open", "open", open));
        root.appendChild(bar);
        var out = el("pre", "margin:6px 0 0;padding:6px;border:1px solid var(--border);border-radius:4px;" +
          "font-size:11px;white-space:pre-wrap;display:none");
        out.id = "pl-out"; out.setAttribute("aria-live", "polite");
        root.appendChild(out);
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
        function show(lines) { out.textContent = lines.join("\n"); out.style.display = ""; }
        // the written form of a routing-form address (AppUIProviderUri.toPylon = framework/layer_uri.to_pylon, chains too)
        function toPylon(u) { return window.AppUIProviderUri ? AppUIProviderUri.toPylon(u) : u; }
        function layerOf(u) {      // the layer a written address belongs to (pylon://<host>/<address>: its address)
          var low = u.toLowerCase(), m = /^pylon:\/\/[^/]+\/?(.*)$/i.exec(u);
          if (m) low = m[1].toLowerCase();
          if (!low || low.indexOf("ws://") === 0 || low.indexOf("vfs://") === 0) return "vfs";
          if (low.indexOf("vis://") === 0) return "vis";
          if (low.indexOf("vrs://") === 0) return "vrs";
          return "";
        }
        function open() {
          var u = inp.value.trim();
          if (!u) return;
          show(["… " + u]);
          var p, layer = layerOf(u);
          if (layer === "vis") {
            p = call("knowledge/vis", "open", {uri: u}).then(function (r) {
              if (!r.ok) return ["✗ " + err(r)];
              var l = [(r.title || toPylon(r.uri)) + (r.kind ? "  (" + r.kind + ")" : ""), r.description || ""];
              if (r.content) l.push("", String(r.content).slice(0, 1500));
              (r.children || []).slice(0, 40).forEach(function (c) { l.push("  ▸ " + (c.title || c.path) + "   " + toPylon(c.uri)); });
              return l;
            });
          } else if (layer === "vfs") {
            p = call("file/vfs", "list", {url: u, limit: 200}).then(function (r) {
              if (!r.ok) return ["✗ " + err(r)];
              return [u, ""].concat((r.entries || []).map(function (e) {
                return (e.kind === "dir" ? "  📁 " : "  📄 ") + e.name + (e.size ? "  " + e.size + " B" : "");
              }));
            });
          } else if (layer === "vrs") {
            var host = (/^pylon:\/\/([^/]+)/i.exec(u) || [])[1];
            p = call("ai/vrs", "collections", {provider: "pylon"}).then(function (r) {
              var cols = (r.collections || []).filter(function (c) {
                return !host || toPylon(c.uri).indexOf("pylon://" + host + "/") === 0; });
              var l = cols.map(function (c) { return "  " + toPylon(c.uri) + "   " + (c.title || ""); });
              (r.errors || []).forEach(function (e) { l.push("✗ " + (e.provider || e.host) + ": " + e.error); });
              return [cols.length + " collection(s)", ""].concat(l);
            });
          } else {
            p = Promise.resolve(["an address: pylon://<host>/<vfs:// vis:// vrs:// ws:// address there>"]);
          }
          p.then(show).catch(function (e) { show(["✗ " + e.message]); });
        }
        load();
        sharing(root);
      } },
    });
  });
})();
