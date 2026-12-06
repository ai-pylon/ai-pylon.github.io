import { esc, api, note, vecs, ask, toast } from "./utils.js";
import { watchIndexing } from "./indexing.js";
import { refreshStale } from "./monitor.js";
import { refreshLeft } from "./sidebar.js";
import { S, els } from "./state.js";

  // The managed workspace is in the URL (?ws=<name>) through the framework router
  // (AppUIRouter), so a click is deep-linkable, survives a refresh, and back /
  // forward switch back to the previous workspace.
  var _router = null;
  function wsRouter() {
    if (!_router && window.AppUIRouter && AppUIRouter.create) {
      AppUIRouter.alias("wsrag", "ws", "ws");
      _router = AppUIRouter.create("wsrag", function () {          // popstate / hashchange
        var w = _router.get("ws") || "";
        if (w && w !== S.ws && (S.all || []).some(function (x) { return x.name === w; })) {
          selectWorkspace(w, { route: false });
        }
      });
    }
    return _router;
  }
  function routedWs() {
    var r = wsRouter(), w = r ? (r.get("ws") || "") : "";
    return (w && (S.all || []).some(function (x) { return x.name === w; })) ? w : "";
  }

  // List the workspaces at once (the left sidebar renders immediately), then
  // fill in every one's index state with ONE workspaces{stats:true} call — not
  // a status call per workspace: 26 parallel calls filled the browser's
  // per-host connection pool and held up the chat sidebar's own requests.
  export function loadWorkspaces() {
    return api("workspaces", {}).then(function (r) {
      var wss = (r && r.ok && r.workspaces) || [];
      S.all = wss.map(function (w) { return { name: w.name, current: !!w.current, vectors: null }; });
      refreshLeft();
      if (!wss.length) {
        note("No workspaces are registered. Add one in the Workspace app first.", "err");
        return;
      }
      var fromUrl = routedWs();
      var pick = S.all.filter(function (w) { return w.current; })[0] || S.all[0];
      var picked = fromUrl || pick.name;
      selectWorkspace(picked, { replace: true });
      return api("workspaces", { stats: true }).then(function (sr) {
        var by = {};
        ((sr && sr.ok && sr.workspaces) || []).forEach(function (x) { by[x.name] = x; });
        S.all.forEach(function (w) {
          var x = by[w.name];
          w.vectors = x ? (x.vectors || 0) : 0;
          w.documents = x ? (x.documents || 0) : 0;
        });
        refreshLeft();
      }).then(function () {
        // Default to an INDEXED workspace when the current one has no index and
        // the user hasn't picked another meanwhile, so the first search works
        // (never overriding a workspace the URL named).
        var cur = S.all.filter(function (w) { return w.name === S.ws; })[0];
        if (!fromUrl && S.ws === picked && cur && !cur.vectors) {
          var idx = S.all.filter(function (w) { return w.vectors > 0; })[0];
          if (idx) selectWorkspace(idx.name, { replace: true });
        }
      });
    });
  }

  // Make `name` the PRIMARY workspace: the one this page indexes/manages and
  // whose saved links (ws:// entries) define the default ask scope.
  // opts.route=false: don't touch the URL (it already says so — back/forward);
  // opts.replace: rewrite the current history entry (automatic picks) instead
  // of pushing one (a user click).
  export function selectWorkspace(name, opts) {
    opts = opts || {};
    var r = opts.route === false ? null : wsRouter();
    if (r && name && r.get("ws") !== name) r.set("ws", name, { replace: !!opts.replace, silent: true });
    S.ws = name || "";
    S.scope = {};
    S.wsScope = {};
    S.linkedWs = [];
    if (els.wsName) els.wsName.textContent = S.ws || "(none)";
    refreshLeft();
    renderScope();
    if (!S.ws) return Promise.resolve();
    return api("status", { workspace: S.ws, links: true }).then(function (st) {
      if (S.ws !== name) return;             // user switched again meanwhile
      S.status = (st && st.ok) ? st : null;
      S.linked = (st && st.linked_code) || [];
      S.prebuilt = (st && st.prebuilt_code) || [];
      S.linked.forEach(function (ns) { S.scope[ns] = true; });
      S.linkedWs = ((st && st.linked_workspaces) || []).filter(function (n) { return n !== name; });
      S.linkedWs.forEach(function (n) { S.wsScope[n] = true; });
      refreshLeft();
      renderScope();
      if (!st || !st.ok) { note("Could not read status: " + ((st || {})._error || "?"), "err"); return; }
      // #20: refresh the staleness badge for the selected workspace (cheap walk).
      refreshStale(name);
      if (st.indexing) { watchIndexing(name); return; }
      if (vecs(st) > 0) {
        note(st.documents + " documents · " + vecs(st) + " vectors indexed.", "ok");
      } else if (st.documents) {
        note(st.documents + " documents ingested but not embedded yet — click Update index.");
      } else {
        note("“" + name + "” is not indexed yet — click Update index.");
      }
    });
  }

  // Include / leave out another workspace (the left sidebar's checkboxes).
  export function setIncluded(name, on) {
    if (!name || name === S.ws) return;
    S.wsScope[name] = !!on;
    refreshLeft();
    renderScope();
  }

  // The "Searching:" row: what the next Search / Ask / assistant turn covers —
  // the primary + the ticked workspaces (chosen in the left sidebar), and the
  // primary's linked code indexes + the mkdoc leg (toggled here).
  export function renderScope() {
    if (!els.scope) return;
    var html = '<span>Searching:</span><span class="wr-chip fixed">' + esc(S.ws) + '</span>';
    scopedWorkspaces().forEach(function (n) {
      html += '<span class="wr-chip fixed ws' + (S.linkedWs.indexOf(n) >= 0 ? " linked" : "") + '">'
        + (S.linkedWs.indexOf(n) >= 0 ? "🔗 " : "") + esc(n) + '</span>';
    });
    S.linked.forEach(function (ns) {
      html += '<label class="wr-chip" title="Symbol index of a code repo linked into this workspace">'
        + '<input type="checkbox" data-scope="' + esc(ns) + '"' + (S.scope[ns] ? " checked" : "") + '> '
        + esc(ns) + '</label>';
    });
    // PREBUILT code indexes (role=code + index.host, or a local <repo>.vec):
    // searched IN PLACE by the warm repo helper whenever a question routes to
    // the code leg — not a KB namespace, so not a tickable scope.
    (S.prebuilt || []).forEach(function (p) {
      var where = p.local ? "local index" : ("index on " + (p.host || "?"));
      var cold = p.loaded === false;
      html += '<span class="wr-chip fixed' + (cold ? ' wr-warm' : '') + '"' + (cold ? ' data-warm="1" style="cursor:pointer"' : '')
        + ' title="Prebuilt code index (' + esc(where)
        + ') — searched in place by the repo helper when the question is about code'
        + (cold ? "; NOT loaded — click to warm it (loads every prebuilt repo of this workspace)"
          : (p.symbols ? "; loaded, " + p.symbols + " symbols" : "; loaded")) + '">'
        + "code:" + esc(p.repo) + (cold ? " ○" : " ●") + '</span>';
    });
    // #13: an mkdoc chip when the last retrieval expanded cross-references — lets
    // the user SEE the mkdoc leg ran + TOGGLE it off for the next ask/search.
    if ((S.mkdocTargets || []).length) {
      var label = "mkdoc:" + S.mkdocTargets.slice(0, 3).join(",")
        + (S.mkdocTargets.length > 3 ? ("+" + (S.mkdocTargets.length - 3)) : "");
      html += '<label class="wr-chip" title="mkdoc cross-reference leg — the SFN/RAN ids expanded via the cross-reference provider; untick to skip it">'
        + '<input type="checkbox" data-mkdoc="1"' + (S.mkdocOff ? "" : " checked") + '> '
        + esc(label) + '</label>';
    }
    if (!scopedWorkspaces().length) {
      html += '<span class="wr-muted">— tick workspaces on the left to ask across them</span>';
    }
    els.scope.innerHTML = html;
    var warm = els.scope.querySelectorAll("[data-warm]");
    for (var wi = 0; wi < warm.length; wi++) warm[wi].onclick = warmCode;
  }

  // Load this workspace's prebuilt code repos into the remote helper now (instead of
  // on the first code search): status{links, warm_code} → code_nav.helper_stats{warm}.
  var _warming = false;
  export function warmCode() {
    if (_warming || !S.ws) return Promise.resolve();
    _warming = true;
    var ws = S.ws;
    note("Warming the code indexes of “" + ws + "” on the repo host…");
    return api("status", { workspace: ws, links: true, warm_code: true }).then(function (st) {
      _warming = false;
      if (S.ws !== ws || !st || !st.ok) return;
      S.prebuilt = st.prebuilt_code || [];
      renderScope();
      var cold = S.prebuilt.filter(function (p) { return p.loaded === false; });
      if (!cold.length) note("Code indexes loaded: " + S.prebuilt.map(function (p) {
        return p.repo + (p.symbols ? " (" + p.symbols + ")" : ""); }).join(", "), "ok");
      else note("Still not loaded: " + cold.map(function (p) { return p.repo + (p.error ? " — " + p.error : ""); }).join(", ")
        + " (a big repo can take longer than the 8 s budget — click again shortly)", "err");
    }, function () { _warming = false; });
  }
  export function scopedWorkspaces() {
    return (S.all || []).map(function (w) { return w.name; })
      .filter(function (n) { return n !== S.ws && S.wsScope[n]; });
  }
  // Extra scope for the ops' `workspaces` arg: the ticked workspaces, then the
  // ticked code:<repo> indexes of the primary.
  export function extraScope() {
    return scopedWorkspaces().concat(S.linked.filter(function (ns) { return S.scope[ns]; }));
  }
  export function scopeDiffersFromLinks() {
    var a = scopedWorkspaces().slice().sort().join("\u0001");
    var b = S.linkedWs.slice().sort().join("\u0001");
    return a !== b;
  }
  function linkedName(target) {          // "ws://<name>" → name (or "")
    var m = /^ws:\/\/([^/]+)\/?$/i.exec(String(target || "").trim());
    if (!m) return "";
    try { return decodeURIComponent(m[1]); } catch (_e) { return m[1]; }
  }
  // Persist the ticked workspaces as ws:// links of the selected workspace
  // (add the new ones, remove the unticked ones). Confirm-gated writes.
  export function saveLinks() {
    var want = scopedWorkspaces(), have = S.linkedWs.slice(), ws = S.ws;
    var add = want.filter(function (n) { return have.indexOf(n) < 0; });
    var del = have.filter(function (n) { return want.indexOf(n) < 0; });
    if (!add.length && !del.length) return Promise.resolve();
    var msg = "Update the workspace links of “" + ws + "”?\n"
      + (add.length ? "\nLink: " + add.join(", ") : "")
      + (del.length ? "\nUnlink: " + del.join(", ") : "")
      + "\n\nA linked workspace is searched in place (nothing is copied) on every ask about “" + ws + "”.";
    return ask(msg, { okText: "Save links" }).then(function (ok) {
      if (!ok) return;
      return api("links", { workspace: ws }).then(function (lr) {
        var byWs = {};
        ((lr && lr.links) || []).forEach(function (l) {
          var n = linkedName(l.target);
          if (n) byWs[n] = l.name;
        });
        var jobs = add.map(function (n) {
          return api("link_add", { workspace: ws, name: n, target: "ws://" + encodeURIComponent(n), confirm: true });
        }).concat(del.map(function (n) {
          return api("link_remove", { workspace: ws, name: byWs[n] || n, confirm: true });
        }));
        return Promise.all(jobs);
      }).then(function (rs) {
        if (!rs) return;
        var bad = rs.filter(function (r) { return !r || !r.ok; });
        if (bad.length) toast("error", "Link update failed: " + ((bad[0] || {})._error || "?"));
        else toast("success", "Workspace links saved.");
        if (S.ws === ws) return selectWorkspace(ws);
      });
    });
  }

  // #13: capture the mkdoc leg's targets from a retrieval summary + refresh the
  // scope chips so the mkdoc chip appears/updates after an ask or search.
  export function noteMkdoc(retrieval) {
    var t = (retrieval && retrieval.mkdoc_targets) || [];
    var changed = (t.join("\u0001") !== (S.mkdocTargets || []).join("\u0001"));
    S.mkdocTargets = t.slice();
    if (changed) renderScope();
  }
