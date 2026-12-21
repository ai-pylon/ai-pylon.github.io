/**
 * AppUILayerBrowser - one tree over the workspace LAYERS: VFS (files: the workspaces, every file provider, the
 * user's references), VIS (structured providers) and VRS (retrieval collections), served by platform/layers
 * (roots / children / search / health / link / set_workspace). Endpoints are grouped by the app that supplies them
 * (the host app's own first); converted documents fold their twins; Enter in the filter searches the layer itself.
 *
 *   const lb = AppUILayerBrowser.create(container, {
 *     layers: ['vfs', 'vis', 'vrs'],    // which tabs (default all)
 *     title: 'Layers',                  // header text
 *     app_id: 'group/app',              // the host app (default: from the page url)
 *     use_label: 'Use',                 // the Use button
 *     accept: ['.pptx'],                // vfs: the files Use takes (folders always)
 *     onSelect(sel) {},                 // sel = {action: 'select' | 'use', layer, uri, name, kind, app_id, node}
 *   });
 *   lb.destroy();
 *
 * Every pick is also a window event: "layers:selected" / "layers:use" (and "layers:linked" after Link here).
 * The platform/layers "layers" SIDEBAR type mounts it (manifest sidebars_shown {"type": "layers", ...}).
 */
(function () {
  "use strict";
  var API = "/v1/apps/platform/layers/";
  var TABS = [{id: "vfs", label: "VFS", icon: "📁", hint: "files"},
              {id: "vis", label: "VIS", icon: "🗂️", hint: "structured providers"},
              {id: "vrs", label: "VRS", icon: "🔎", hint: "retrieval collections"}];
  var GROUP_LABEL = {"workspace": "Workspaces", "this app": "This app", "related": "Apps this page works with",
                     "other": "Other apps"};

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]; }); }
  function call(op, body) {
    return fetch(API + op, {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"},
                            body: JSON.stringify(body || {})}).then(function (r) { return r.json(); });
  }
  function hostAppId(ctx) {
    var c = (ctx && ctx.config) || {};
    if (c.app_id) return String(c.app_id);
    if (c.hostApp) return String(c.hostApp);
    var m = /\/apps\/([^/]+\/[^/]+)\//.exec(location.pathname || "");
    return m ? decodeURIComponent(m[1]) : "";
  }
  function loadTree() {
    if (window.AppUITree) return Promise.resolve();
    return window.AppUIAssets ? AppUIAssets.load("tree") : Promise.reject(new Error("AppUITree unavailable"));
  }

  var CSS = '.lay-sb{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;font-size:12px;color:var(--text-primary)}' +
    '.lay-sb > *{flex:0 0 auto}' +
    '.lay-sb .ly-h{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);font-weight:600}' +
    '.lay-sb .ly-h .ly-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.lay-sb .ly-h .ly-app{font-weight:400;color:var(--text-muted);font-size:11px}' +
    '.lay-sb .ly-ib{width:22px;height:22px;padding:0;background:transparent;border:1px solid transparent;border-radius:var(--radius-sm,4px);color:var(--text-secondary);cursor:pointer}' +
    '.lay-sb .ly-ib:hover{border-color:var(--border);color:var(--text-primary)}' +
    '.lay-sb .ly-tabs{display:flex;gap:2px;padding:6px 8px 0;border-bottom:1px solid var(--border)}' +
    '.lay-sb .ly-tab{flex:1;padding:5px 4px;border:1px solid transparent;border-bottom:0;border-radius:var(--radius-sm,4px) var(--radius-sm,4px) 0 0;background:transparent;color:var(--text-secondary);cursor:pointer;font-size:12px}' +
    '.lay-sb .ly-tab.on{background:var(--bg-elevated);border-color:var(--border);color:var(--text-primary);font-weight:600}' +
    '.lay-sb .ly-tab .ly-n{color:var(--text-muted);font-weight:400;margin-left:3px}' +
    '.lay-sb .ly-find{padding:6px 8px}.lay-sb .ly-find input{width:100%;box-sizing:border-box;padding:4px 7px;border:1px solid var(--border);border-radius:var(--radius-sm,4px);background:var(--bg-primary);color:var(--text-primary);font-size:12px}' +
    '.lay-sb .ly-tree{flex:1 1 auto;min-height:0;overflow:auto;padding:2px 0}' +
    // a copied selection is the names only (the twisty / icon of a flex row would each land on their own line)
    '.lay-sb .ly-tree .twisty,.lay-sb .ly-tree .tree-icon{user-select:none;-webkit-user-select:none}' +
    '.lay-sb .ly-tree .ly-grp{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)}' +
    '.lay-sb .ly-app-tag{margin-left:6px;font-size:10px;color:var(--text-muted)}' +
    // the ACTIVE workspace: accent bar + tint + bold name + an "active" badge
    '.lay-sb .tree-row.ly-ws-active{background:color-mix(in srgb,var(--accent,#2b7de9) 12%,transparent);box-shadow:inset 3px 0 0 var(--accent,#2b7de9)}' +
    '.lay-sb .tree-row.ly-ws-active .tree-name{font-weight:600;color:var(--text-primary)}' +
    '.lay-sb .ly-badge{margin-left:6px;padding:0 6px;border-radius:8px;font-size:10px;font-weight:600;background:var(--accent,#2b7de9);color:var(--text-inverse,#fff);vertical-align:1px;user-select:none}' +
    '.lay-sb .ly-sel{border-top:1px solid var(--border);padding:7px 10px;display:flex;flex-direction:column;gap:4px;max-height:40%;overflow:auto}' +
    '.lay-sb .ly-sel:empty{display:none}' +
    '.lay-sb .ly-uri{font-family:var(--font-mono,monospace);font-size:11px;word-break:break-all;color:var(--text-secondary)}' +
    '.lay-sb .ly-desc{color:var(--text-muted);font-size:11px}' +
    '.lay-sb .ly-acts{display:flex;gap:6px;flex-wrap:wrap}' +
    '.lay-sb .ly-acts button,.lay-sb .ly-acts a{padding:3px 9px;font-size:11px;border:1px solid var(--border);border-radius:var(--radius-sm,4px);background:var(--bg-elevated);color:var(--text-primary);cursor:pointer;text-decoration:none}' +
    '.lay-sb .ly-acts .ly-use{border-color:var(--accent);background:var(--accent);color:var(--text-inverse,#fff)}' +
    '.lay-sb .ly-acts button:disabled{opacity:.5;cursor:default}' +
    '.lay-sb .ly-empty{color:var(--text-muted);padding:8px 10px}' +
    '.lay-sb .ly-ask input{width:100%;box-sizing:border-box;padding:4px 7px;border:1px solid var(--border);border-radius:var(--radius-sm,4px);background:var(--bg-primary);color:var(--text-primary);font-size:12px}' +
    '.lay-sb .ly-ans{white-space:pre-wrap;font-size:11px;margin-top:4px;max-height:220px;overflow:auto}' +
    '.lay-sb .ly-msg{font-size:11px}.lay-sb .ly-msg:empty{display:none}' +
    '.lay-sb .ly-hb{margin-left:5px;font-size:10px;user-select:none}' +
    '.lay-sb .ly-res{flex:1 1 auto;min-height:0;overflow:auto;padding:2px 0}' +
    '.lay-sb .ly-res .ly-hit{padding:3px 10px;cursor:pointer;display:flex;gap:6px;align-items:baseline}' +
    '.lay-sb .ly-res .ly-hit:hover,.lay-sb .ly-res .ly-hit.on{background:var(--bg-hover,rgba(127,127,127,.12))}' +
    '.lay-sb .ly-res .ly-hit small{color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.lay-sb .ly-res .ly-rh{display:flex;justify-content:space-between;padding:4px 10px;color:var(--text-muted);font-size:11px}';

  function mountSidebar(outer, ctx) {
    var cfg = (ctx && ctx.config) || {};
    var appId = hostAppId(ctx), alive = true;
    var want = (Array.isArray(cfg.layers) && cfg.layers.length ? cfg.layers : ["vfs", "vis", "vrs"]);
    var tabs = TABS.filter(function (t) { return want.indexOf(t.id) >= 0; });
    var accept = Array.isArray(cfg.accept) ? cfg.accept.map(function (x) { return String(x).toLowerCase(); }) : null;
    var state = {tab: tabs[0] && tabs[0].id, roots: null, trees: {}, sel: null, cache: {}, health: {}};
    // the last tab of THIS host app comes back
    var TAB_KEY = "layers-sb:" + (appId || "page") + ":tab";
    try {
      var lastTab = window.AppUIStorage && AppUIStorage.getJSON(TAB_KEY, null);
      if (lastTab && tabs.some(function (t) { return t.id === lastTab; })) state.tab = lastTab;
    } catch (_e) { /* optional */ }
    var root = document.createElement("div");
    root.className = "lay-sb";
    outer.replaceChildren(root);
    root.innerHTML = "<style>" + CSS + "</style>" +
      '<div class="ly-h">🧭 <span class="ly-t">' + esc(cfg.title || "Layers") + ' <span class="ly-app"></span></span>' +
      '<button class="ly-ib" data-a="reload" title="Reload">⟳</button></div>' +
      '<div class="ly-tabs">' + tabs.map(function (t) {
        return '<button class="ly-tab" data-tab="' + t.id + '" title="' + esc(t.label + " - " + t.hint) + '">' + t.icon + " " +
          esc(t.label) + "</button>";
      }).join("") + "</div>" +
      '<div class="ly-find"><input type="search" placeholder="Filter… (Enter searches the layer)" aria-label="Filter the tree; Enter searches the layer"></div>' +
      tabs.map(function (t) { return '<div class="ly-tree" data-tree="' + t.id + '" hidden></div>'; }).join("") +
      '<div class="ly-res" hidden></div>' +
      '<div class="ly-sel" aria-live="polite"></div>';
    root.querySelector(".ly-app").textContent = appId ? "· " + appId : "";
    var selEl = root.querySelector(".ly-sel"), findEl = root.querySelector(".ly-find input");

    var routeId=window.AppUINodePolicy.namespace('layers:'+(cfg.id||window.AppUINodePolicy.elementId(outer)));
    var tabBehavior=window.AppUINodeBehavior.create({id:routeId,route:cfg.route===false?false:{param:'layer'},
      restore:function(layer){if(!state.roots||!tabs.some(function(t){return t.id===layer;}))return false;show(layer,true);return true;}});
    function emit(action, n) {
      var sel = {action: action, layer: n.layer, uri: n.uri, name: n.name, kind: n.kind || null,
                 app_id: n.app_id || null, node: n};
      try { if (typeof cfg.onSelect === "function") cfg.onSelect(sel); } catch (e) { /* the page's hook */ }
      try { window.dispatchEvent(new CustomEvent("layers:" + (action === "use" ? "use" : "selected"), {detail: sel})); } catch (e) {}
    }
    function usable(n) {
      if (n.layer !== "vfs" || !accept) return true;
      if (n.kind === "dir" || n.has_children) return true;
      var low = String(n.uri || "").toLowerCase();
      return accept.some(function (x) { return low.slice(-x.length) === x; });
    }
    function showSel(n) {
      state.sel = n;
      var page = n.page || (n.root && n.root.page);
      selEl.innerHTML = '<div><b>' + esc(n.icon || "") + " " + esc(n.name) + "</b>" +
        (n.app_title ? ' <span class="ly-app-tag">' + esc(n.app_title) + "</span>" : "") + "</div>" +
        '<div class="ly-uri">' + esc(n.uri) + "</div>" +
        (n.description ? '<div class="ly-desc">' + esc(n.description) + "</div>" : "") +
        '<div class="ly-acts"><button class="ly-use" data-a="use"' + (usable(n) ? "" : " disabled title=\"this page does not take this kind of file\"") + ">" +
        esc(cfg.use_label || "Use") + '</button><button data-a="copy">Copy address</button>' +
        '<button data-a="open">Open</button>' +
        (!n.workspace && n.uri && !/^(group:|.*#(err|warn|empty|more))/.test(n.uri) ?
          '<button data-a="link" title="Record this address as a link in the active workspace (nothing is copied)">Link here</button>' : "") +
        (n.layer === "vfs" && n.kind === "file" ? '<button data-a="preview" title="Open it in the app that previews this file type">Preview</button>' : "") +
        (n.layer === "vrs" && n.kind === "collection" ? '<button data-a="ask">Ask…</button>' : "") +
        (n.workspace && !n.active ? '<button data-a="activate" title="Make this the active workspace for every app">Make active</button>' : "") +
        (page ? '<a href="' + esc(page) + '" target="_blank" rel="noopener">App page ↗</a>' : "") + "</div>" +
        '<div class="ly-ask" hidden><input type="text" placeholder="Ask this collection…"><div class="ly-ans"></div></div>' +
        '<div class="ly-msg"></div>';
    }
    function msg(t, bad) {
      var m = selEl.querySelector(".ly-msg");
      if (m) { m.textContent = t || ""; m.style.color = bad ? "var(--danger,#d33)" : "var(--text-muted)"; }
    }
    var _previewers = null;
    function previewerFor(uri) {                       // the app-declared previewers (GET /v1/previewers), longest suffix wins
      var get = _previewers || (_previewers = fetch("/v1/previewers", {credentials: "same-origin"})
        .then(function (r) { return r.json(); }).catch(function () { return {}; }));
      return get.then(function (j) {
        var low = String(uri || "").toLowerCase(), best = null, bl = 0;
        (j.previewers || j.items || []).forEach(function (p) {
          (p.ext || []).forEach(function (e) {
            e = "." + String(e).toLowerCase().replace(/^\./, "");
            if (low.slice(-e.length) === e && e.length > bl && p.url) { best = p; bl = e.length; }
          });
        });
        return best;
      });
    }
    selEl.addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]"), n = state.sel;
      if (!b || !n) return;
      var a = b.getAttribute("data-a");
      if (a === "use") emit("use", n);
      else if (a === "copy") { try { navigator.clipboard.writeText(n.uri); b.textContent = "Copied"; } catch (_e) {} }
      else if (a === "activate") {
        b.disabled = true; b.textContent = "Switching…";
        call("set_workspace", {workspace: n.path || n.uri, confirm: true}).then(function (r) {
          if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "switch failed");
          // the same signal the workspace page sends: the page's other parts (chat location, ...) follow too
          try { window.dispatchEvent(new CustomEvent("workspace-changed", {detail: {path: r.current, source: "layers"}})); } catch (_e) {}
          sync(true);
        }).catch(function (e) { b.disabled = false; b.textContent = "⚠ " + (e.message || e); });
      }
      else if (a === "link") {
        b.disabled = true; msg("linking…");
        call("link", {uri: n.uri, title: n.name, kind: (n.kind === "dir" || (n.has_children && n.layer === "vfs")) ? "dir" : "file",
                      confirm: true}).then(function (r) {
          if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "link failed");
          b.textContent = "Linked ✓";
          msg("linked as “" + r.name + "” in " + (r.workspace || "the active workspace"));
          try { window.dispatchEvent(new CustomEvent("layers:linked", {detail: {uri: n.uri, name: r.name, workspace: r.workspace}})); } catch (_e) {}
        }).catch(function (e) { b.disabled = false; msg("⚠ " + (e.message || e), true); });
      }
      else if (a === "preview") {
        previewerFor(n.uri).then(function (p) {
          if (!p) { msg("no app previews this file type", true); return; }
          var u = p.url + (p.url.indexOf("?") >= 0 ? "&" : "?") + "src=" + encodeURIComponent(n.uri);
          window.open(u, "_blank", "noopener");
        });
      }
      else if (a === "ask") {
        var box = selEl.querySelector(".ly-ask");
        box.hidden = false;
        var inp = box.querySelector("input");
        inp.focus();
        if (!inp._wired) {
          inp._wired = true;
          inp.addEventListener("keydown", function (ev) {
            if (ev.key !== "Enter" || !inp.value.trim()) return;
            var ans = box.querySelector(".ly-ans");
            ans.textContent = "asking…";
            fetch("/v1/apps/ai/vrs/ask", {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"},
                                          body: JSON.stringify({uri: n.uri, question: inp.value.trim()})})
              .then(function (r) { return r.json(); }).then(function (r) {
                if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "no answer");
                ans.textContent = r.answer || "(empty answer)";
                if ((r.citations || []).length) ans.textContent += "\n\n" + r.citations.map(function (c) { return "[" + c.n + "] " + (c.title || ""); }).join("\n");
              }).catch(function (e) { ans.textContent = "⚠ " + (e.message || e); });
          });
        }
      }
      else if (a === "open") {
        var pu = window.AppUIProviderUri;
        (pu && pu.openUrl ? pu.openUrl(n.uri) : Promise.resolve(null)).then(function (url) {
          var to = url || n.page || (n.root && n.root.page);
          if (to) window.open(to, "_blank", "noopener"); else b.textContent = "No page for this address";
        });
      }
    });

    function treeNode(n, rootNode) {
      var d = Object.assign({}, n, {root: rootNode || n.root || null});
      // a converted document groups its twins (md / htm / page pictures) under it, like the workspace tree
      if (Array.isArray(n.twins) && n.twins.length) {
        d.twinsOf = true;
        return {name: n.name, path: n.uri, icon: n.icon, hasChildren: true, data: {node: d,
          group: n.twins.map(function (t) { return Object.assign({}, t, {root: d.root}); })}};
      }
      return {name: n.name + (n.count ? " (" + n.count + ")" : ""), path: n.uri, icon: n.icon,
              className: n.active ? "ly-ws-active" : "", hasChildren: !!n.has_children, data: {node: d}};
    }
    function section(layer, key, label, icon, list, open) {
      // children are preloaded only for a section that starts OPEN (a preloaded node renders expanded); a folded one
      // fills from data.group on its first expand
      var node = {name: label + " (" + list.length + ")", path: "group:" + layer + ":" + key, icon: icon, hasChildren: true,
                  className: "ly-grp", data: {group: list, open: !!open}};
      if (open) node.children = list.map(function (n) { return treeNode(n); });
      return node;
    }
    function groupNodes(layer, nodes) {
      // VFS: every workspace under ONE "Workspaces" node (open by default), the active one first and highlighted
      var wss = nodes.filter(function (n) { return n.workspace; });
      nodes = nodes.filter(function (n) { return !n.workspace; });
      var wsHead = wss.length ? [section(layer, "workspaces", "Workspaces", "🗂️", wss, true)] : [];
      if (layer === "vfs") {
        // then EVERY file provider file/vfs serves (this page's own first), then the user's references (folded)
        var provs = nodes.filter(function (n) { return n.section !== "reference"; });
        var refs = nodes.filter(function (n) { return n.section === "reference"; });
        return wsHead.concat(provs.length ? [section(layer, "providers", "Providers", "🧩", provs, true)] : [])
          .concat(refs.length ? [section(layer, "references", "References", "🔗", refs, false)] : []);
      }
      // always visible at the top: this page's own endpoints
      var top = nodes.filter(function (n) { return n.group === "this app"; });
      var rest = nodes.filter(function (n) { return n.group !== "this app"; });
      var groups = [], by = {};
      rest.forEach(function (n) {
        if (!by[n.group]) { by[n.group] = []; groups.push(n.group); }
        by[n.group].push(n);
      });
      var head = wsHead.concat(top.map(function (n) { return treeNode(n); }));
      // a short rest is one flat list (the app shows as a tag); a long one is folded by who supplies it
      if (rest.length <= 8 || (groups.length === 1 && groups[0] === "other")) return head.concat(rest.map(function (n) { return treeNode(n); }));
      return head.concat([].concat.apply([], groups.map(function (g) {
        if (by[g].length === 1) return [treeNode(by[g][0])];          // a group of one is just that endpoint
        return [{name: (GROUP_LABEL[g] || g) + " (" + by[g].length + ")", path: "group:" + layer + ":" + g, icon: "",
                 hasChildren: true, className: "ly-grp", data: {group: by[g]}}];
      })));
    }
    function expand(node, cb) {
      var d = node.data || {};
      if (d.group) { cb(d.group.map(function (n) { return treeNode(n); })); return; }
      var n = d.node || {}, uri = d.more ? d.more.uri : n.uri, offset = d.more ? d.more.next : 0;
      call("children", {uri: uri, offset: offset}).then(function (r) {
        if (!alive) return;
        if (!r || !r.ok) { cb([{name: "⚠ " + ((r && (r.error || r._error)) || "failed"), path: uri + "#err", hasChildren: false, data: {info:true}}]); return; }
        var rootNode = n.root || n;
        var kids = (r.nodes || []).map(function (k) { k.root = rootNode; k.app_title = rootNode.app_title; k.app_id = rootNode.app_id; return treeNode(k, rootNode); });
        if (r.more) kids.push({name: "… more", path: uri + "#more" + r.next, hasChildren: true, icon: "",
                               data: {more: {uri: uri, next: r.next}, node: n}});
        if (r.warning) kids.unshift({name: "⚠ " + r.warning, path: uri + "#warn", hasChildren: false, data: {info:true}});
        if (!kids.length) kids.push({name: "(empty)", path: uri + "#empty", icon: "", hasChildren: false, data: {info:true}});
        cb(kids);
      }).catch(function (e) { cb([{name: "⚠ " + e, path: uri + "#err", hasChildren: false, data: {info:true}}]); });
    }
    function ensureTree(layer) {
      if (state.trees[layer] || !state.roots) return;
      var el = root.querySelector('[data-tree="' + layer + '"]');
      var nodes = state.roots[layer] || [];
      if (!nodes.length) { el.innerHTML = '<div class="ly-empty">No ' + esc(layer.toUpperCase()) + " endpoints.</div>"; return; }
      var storageKey = "layers-sb:" + (appId || "page") + ":" + layer;
      var top = groupNodes(layer, nodes);
      // a node marked open (Workspaces) starts EXPANDED - unless the user folded it before (their choice is kept)
      try {
        var st = (window.AppUIStorage && AppUIStorage.getJSON(storageKey, {})) || {};
        var seeded = false;
        top.forEach(function (g) { if (g.data && g.data.open && !(g.path in st)) { st[g.path] = true; seeded = true; } });
        if (seeded && window.AppUIStorage) AppUIStorage.setJSON(storageKey, st);
      } catch (_e) { /* storage is optional */ }
      var loadedChildren=new Map();
      function loadChildren(node,done){expand(node,function(kids){loadedChildren.set(node.path,kids);done(kids);});}
      function runAction(node,action){showSel(node);selEl.querySelector('[data-a="'+action+'"]')?.click();}
      var t = AppUITree.create({container: el,id:routeId+':'+layer,
        route:cfg.route===false?false:{id:routeId+':'+layer,autoRestore:false},contextMenu:cfg.contextMenu===false?false:undefined,searchable:false,
        contextMenuItems:async function(node){var n=node.data?.node,items=[];
          if(n&&!node.data?.more){
            items.push({id:'layer-use',label:cfg.use_label||'Use',disabled:!usable(n),action:function(){runAction(n,'use');}},
              {id:'layer-source',label:'Open source',action:function(){runAction(n,'open');}});
            if(!n.workspace)items.push({id:'layer-link',label:'Link here',action:function(){runAction(n,'link');}});
            if(n.layer==='vfs'&&n.kind==='file')items.push({id:'layer-preview',label:'Preview',action:function(){runAction(n,'preview');}});
            if(n.layer==='vrs'&&n.kind==='collection')items.push({id:'layer-ask',label:'Ask this collection',action:function(){runAction(n,'ask');}});
            if(n.workspace&&!n.active)items.push({id:'layer-activate',label:'Make active',action:function(){runAction(n,'activate');}});
          }
          var extra=typeof cfg.contextMenuItems==='function'?await cfg.contextMenuItems(n||node,layer):cfg.contextMenuItems;
          return items.concat(extra||[]);
        },onRefresh:function(){load(null,{refresh:true});},
        storageKey: storageKey, onExpand: loadChildren,
        onLoadMore:function(pager,parent){return new Promise(function(resolve){expand(pager,function(kids){var all=(loadedChildren.get(parent.path)||[]).filter(function(n){return n.path!==pager.path;}).concat(kids);loadedChildren.set(parent.path,all);resolve(all);});});},
        onSelect: function (node) {
          var d = node.data || {};
          if (!d.node || d.more || state.tab!==layer) return;
          showSel(d.node);
          emit("select", d.node);
        },
        decorateRow: function (node, row, parts) {
          var d = node.data || {};
          if (d.group && parts && parts.nameEl) parts.nameEl.classList.add("ly-grp");
          var n = d.node;
          // a DRAG SOURCE: drop the address into the page (a text field, a drop zone that takes text/uri-list)
          if (n && n.uri && row && !row._lyDrag) {
            row._lyDrag = true;
            row.draggable = true;
            row.addEventListener("dragstart", function (ev) {
              try {
                ev.dataTransfer.setData("text/plain", n.uri);
                ev.dataTransfer.setData("text/uri-list", n.uri);
                ev.dataTransfer.setData("application/x-pylon-layer", JSON.stringify({layer: n.layer, uri: n.uri, name: n.name, kind: n.kind || null}));
                ev.dataTransfer.effectAllowed = "copyLink";
              } catch (_e) { /* old browser */ }
            });
          }
          var hl = n && state.health[n.uri];
          if (hl && hl.state !== "ok" && parts && parts.nameEl && !parts.nameEl.querySelector(".ly-hb")) {
            var hb = document.createElement("span");
            hb.className = "ly-hb";
            hb.textContent = {empty: "∅", slow: "⏳", warning: "⚠", error: "⛔"}[hl.state] || "?";
            hb.title = hl.state + (hl.error ? ": " + hl.error : "");
            parts.nameEl.appendChild(hb);
          }
          if (n && n.active && parts && parts.nameEl && !parts.nameEl.querySelector(".ly-badge")) {
            var bd = document.createElement("span");
            bd.className = "ly-badge"; bd.textContent = "active";
            parts.nameEl.appendChild(bd);
          }
          var nm = String((n && n.name) || "").toLowerCase(), at = String((n && n.app_title) || "").toLowerCase();
          if (n && !n.root && !n.workspace && at && n.group !== "this app" && nm.indexOf(at) < 0 && at.indexOf(nm) < 0
              && parts && parts.nameEl && !parts.nameEl.querySelector(".ly-app-tag")) {
            var tag = document.createElement("span");
            tag.className = "ly-app-tag"; tag.textContent = n.app_title;
            parts.nameEl.appendChild(tag);
          }
        }});
      state.trees[layer] = t;
      t.setRoots(top);
      void t.restoreRoute();
      probeHealth(layer);
    }
    function probeHealth(layer) {
      // the provider endpoints of this tab answer / are empty / fail? (one child each, off the first paint)
      state.healthAsked = state.healthAsked || {};
      if (state.healthAsked[layer]) return;
      state.healthAsked[layer] = true;
      var uris = (state.roots[layer] || []).filter(function (n) { return !n.workspace && n.section !== "reference"; })
        .map(function (n) { return n.uri; }).slice(0, 40);
      if (!uris.length) return;
      call("health", {uris: uris}).then(function (r) {
        if (!alive || !r || !r.ok) return;
        var bad = false;
        Object.keys(r.health || {}).forEach(function (u) { state.health[u] = r.health[u]; if (r.health[u].state !== "ok") bad = true; });
        if (bad && state.trees[layer]) {                 // repaint with the badges (expansion is kept in storage)
          try { state.trees[layer].destroy(); } catch (_e) {}
          delete state.trees[layer];
          root.querySelector('[data-tree="' + layer + '"]').innerHTML = "";
          ensureTree(layer);
          if (state.tab === layer) show(layer);
        }
      }).catch(function () { /* badges are a convenience */ });
    }
    function show(layer,restoring) {
      if(!alive)return;
      state.tab = layer;
      if(!restoring)tabBehavior.persist({path:layer});
      if (resEl) { resEl.hidden = true; resEl.innerHTML = ""; }
      try { if (window.AppUIStorage) AppUIStorage.setJSON(TAB_KEY, layer); } catch (_e) { /* optional */ }
      root.querySelectorAll(".ly-tab").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === layer); });
      root.querySelectorAll("[data-tree]").forEach(function (el) { el.hidden = el.getAttribute("data-tree") !== layer; });
      var mounted=!!state.trees[layer];ensureTree(layer);
      if(restoring&&mounted)void state.trees[layer].restoreRoute();
      if (state.trees[layer] && state.trees[layer].setFilter) state.trees[layer].setFilter(findEl.value || "");
    }
    root.querySelector(".ly-tabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-tab]"); if (b) show(b.getAttribute("data-tab"));
    });
    findEl.addEventListener("input", function () {
      var t = state.trees[state.tab]; if (t && t.setFilter) t.setFilter(findEl.value || "");
      if (!findEl.value) hideResults();
    });
    // Enter SEARCHES the layer itself (the filter only narrows the loaded rows): under the selected container of
    // this tab, else the active workspace (VFS) / every provider (VIS, VRS)
    var resEl = root.querySelector(".ly-res");
    function hideResults() {
      resEl.hidden = true; resEl.innerHTML = "";
      root.querySelectorAll("[data-tree]").forEach(function (el) { el.hidden = el.getAttribute("data-tree") !== state.tab; });
    }
    function searchScope() {
      var s = state.sel;
      if (s && s.layer === state.tab && (s.has_children || s.kind === "dir") && !s.twinsOf) return s;
      if (state.tab === "vfs") {
        var ws = (state.roots && state.roots.vfs || []).filter(function (x) { return x.active; })[0];
        return ws || null;
      }
      return {uri: state.tab + "://", name: "every " + state.tab.toUpperCase() + " provider"};
    }
    findEl.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { findEl.value = ""; hideResults(); var t = state.trees[state.tab]; if (t && t.setFilter) t.setFilter(""); return; }
      if (e.key !== "Enter" || !findEl.value.trim()) return;
      var scope = searchScope();
      if (!scope) return;
      root.querySelectorAll("[data-tree]").forEach(function (el) { el.hidden = true; });
      resEl.hidden = false;
      resEl.innerHTML = '<div class="ly-empty">Searching ' + esc(scope.name || scope.uri) + "…</div>";
      call("search", {query: findEl.value.trim(), uri: scope.uri}).then(function (r) {
        if (!alive) return;
        if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "search failed");
        var hits = r.nodes || [];
        resEl.innerHTML = '<div class="ly-rh"><span>' + hits.length + " hit(s) in " + esc(scope.name || scope.uri) +
          '</span><a href="#" data-a="close">× back to the tree</a></div>' + (hits.length ? hits.map(function (h, i) {
            return '<div class="ly-hit" data-i="' + i + '">' + esc(h.icon || "") + " <span>" + esc(h.name) + "</span>" +
              (h.description ? "<small>" + esc(h.description) + "</small>" : "") + "</div>";
          }).join("") : '<div class="ly-empty">Nothing found.</div>');
        resEl.onclick = function (ev) {
          if (ev.target.closest('[data-a="close"]')) { ev.preventDefault(); hideResults(); return; }
          var row = ev.target.closest(".ly-hit");
          if (!row) return;
          resEl.querySelectorAll(".ly-hit.on").forEach(function (x) { x.classList.remove("on"); });
          row.classList.add("on");
          var h = Object.assign({}, hits[Number(row.getAttribute("data-i"))], {root: scope.root || scope});
          showSel(h); emit("select", h);
        };
      }).catch(function (err) { resEl.innerHTML = '<div class="ly-empty">⚠ ' + esc(err.message || err) + "</div>"; });
    });
    function fetchRoots(extra) {
      return call("roots", Object.assign({app_id: appId, layers: tabs.map(function (t) { return t.id; })}, extra || {}));
    }
    function signature(r) {
      var L = (r && r.layers) || {};
      return JSON.stringify(Object.keys(L).sort().map(function (k) {
        return [k, (L[k] || []).map(function (n) { return [n.uri, n.name, !!n.active, n.group]; })];
      }));
    }
    function load(given, extra) {
      Object.keys(state.trees).forEach(function (k) { try { state.trees[k].destroy(); } catch (_e) {} });
      state.trees = {};
      state.healthAsked = {};
      root.querySelectorAll("[data-tree]").forEach(function (el) { el.innerHTML = '<div class="ly-empty">Loading…</div>'; });
      Promise.all([loadTree(), given ? Promise.resolve(given) : fetchRoots(extra)]).then(function (res) {
        if (!alive) return;
        var r = res[1];
        if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "roots failed");
        state.sig = signature(r);
        state.srvSig = r.sig || null;
        state.roots = r.layers || {};
        state.active = (r.active_workspace || {}).path || null;
        if (state.sel && state.sel.workspace) {            // the selected workspace's "active" state may have changed
          var fresh = (state.roots.vfs || []).filter(function (x) { return x.uri === state.sel.uri; })[0];
          if (fresh) showSel(fresh); else selEl.innerHTML = "";
        }
        root.querySelectorAll("[data-tree]").forEach(function (el) { el.innerHTML = ""; });
        var counts = r.counts || {};
        tabs.forEach(function (t) {
          // no number ON the tab (a bare count meant different things per tab and confused); the tooltip says what is there
          var c = counts[t.id] || {}, parts = [];
          [["workspaces", "workspace"], ["providers", "provider"], ["references", "reference"]].forEach(function (k) {
            if (c[k[0]]) parts.push(c[k[0]] + " " + k[1] + (c[k[0]] === 1 ? "" : "s"));
          });
          var b = root.querySelector('[data-tab="' + t.id + '"]');
          if (b) b.title = t.label + " - " + t.hint + (parts.length ? ": " + parts.join(", ") : "");
        });
        tabBehavior.restore().then(function(restored){if(alive&&!restored)show(state.tab);});
      }).catch(function (e) {
        if (!alive) return;
        root.querySelectorAll("[data-tree]").forEach(function (el) { el.innerHTML = '<div class="ly-empty">⚠ ' + esc(e.message || e) + "</div>"; });
      });
    }
    root.querySelector('[data-a="reload"]').addEventListener("click", function () { state.health = {}; load(null, {refresh: true}); });
    // FOLLOW what is there: the active workspace ("workspace-changed" on this page), the app set (host EventBus
    // app_registry/changed: a provider app added / reloaded / removed), runtime providers (EventBus providers/changed:
    // a vfs handler, a vis / vrs runtime endpoint, an alias), and a return to this tab (a change made elsewhere).
    // Each is ONE roots call; the trees are rebuilt only when the roots really changed (their expansion is kept).
    var syncTimer = null;
    function sync(force) {
      if (!alive) return;
      if (force) { load(); return; }
      clearTimeout(syncTimer);
      syncTimer = setTimeout(function () {
        fetchRoots({since: state.srvSig || ""}).then(function (r) {
          if (alive && r && r.ok && !r.unchanged && signature(r) !== state.sig) load(r);
        }).catch(function () { /* next time */ });
      }, 400);                                         // a burst (a discover loading several apps) is one re-read
    }
    var onWs = function (e) { if (!(e && e.detail && e.detail.source === "layers")) sync(true); };
    var onVis = function () { if (document.visibilityState === "visible") sync(false); };
    window.addEventListener("workspace-changed", onWs);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    var bus = null;
    (window.AppUIEventBus ? Promise.resolve() : (window.AppUIAssets ? AppUIAssets.load("runtimeServices") : Promise.reject()))
      .then(function () {
        if (!alive || !window.AppUIEventBus) return;
        bus = new AppUIEventBus(["app_registry", "providers"]);
        bus.on("app_registry", "changed", function (ev, meta) {
          // a RELOAD that changed no block the roots are built from (a code-only reload in a dev loop) is ignored;
          // a debounced BATCH is judged event by event (any relevant one re-syncs)
          var ROOT_KEYS = ["vfs_provider", "vis_provider", "vrs_provider", "title", "page", "needs_apps", "workspace",
                           "workspace_surfaces", "icon", "category", "*"];
          var all = (meta && Array.isArray(meta.batch) && meta.batch.length) ? meta.batch.map(function (b) { return b.data; }) : [ev];
          var relevant = all.some(function (d) {
            d = d || {};
            return !(d.action === "reloaded" && Array.isArray(d.changed) &&
                     !d.changed.some(function (k) { return ROOT_KEYS.indexOf(k) >= 0; }));
          });
          if (relevant) sync(false);
        });
        bus.on("providers", "changed", function () { sync(false); });
        bus.on("_system", "reconnected", function () { sync(false); });    // missed events while away: re-check
      }).catch(function () { /* no live updates: focus / reload still re-sync */ });
    load();
    return function cleanup() {
      alive = false;
      tabBehavior.destroy();
      clearTimeout(syncTimer);
      try { if (bus) bus.close(); } catch (_e) {}
      window.removeEventListener("workspace-changed", onWs);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      Object.keys(state.trees).forEach(function (k) { try { state.trees[k].destroy(); } catch (_e) {} });
    };
  }

  // the component: a layer browser in any container (the Layers sidebar is a thin wrapper over it)
  function create(container, opts) {
    if (!container) throw new Error("AppUILayerBrowser.create requires a container");
    var cleanup = mountSidebar(container, {config: opts || {}});
    return {destroy: cleanup};
  }
  window.AppUILayerBrowser = {create: create};
})();
