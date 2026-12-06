  // --- Shared mount/overlay decoration (#12: ONE source for both trees) ------
  // The Browse tree (35_workspace2 onExpandChildren) and the Workspace-folder
  // tree (15_preview2) each used to carry their OWN kindIcon map + link/source
  // badge logic. These shared helpers are the single source of truth so a badge
  // change is made ONCE and both trees agree. (The backend _merge_ref_nodes
  // already feeds both the unified mount fields; this unifies the FE render.)
  var _MOUNT_KIND_ICON = (function () {
    var o = {};
    MountRegistry.list().forEach(function (m) { o[m.id] = m.icon; });
    return o;
  })();
  function _mountKindIcon(kind) { var m = MountRegistry.get(kind); return (m && m.icon) || _MOUNT_KIND_ICON[kind] || "🔗"; }
  // Decorate a tree child that matched a LINK/mount entry (from the listing's
  // raw entries, keyed by path). Mutates ch in place; safe on a missing entry.
  function _decorateLinkChild(ch, entry) {
    if (!ch || !entry) return;
    ch.icon = entry.badge || _mountKindIcon(entry.refKind || entry.kind) || "🔗";
    // PROVIDERS_NEXT2 #1: a link with no kind icon of its own shows the LAYER it wires in (its <name>.<layer>.pylon stub)
    if (ch.icon === "🔗" && entry.target) {
      var _lay = /^(vis|vrs|ws):\/\//i.exec(String(entry.target));
      ch.icon = _lay ? ({ vis: "🗂️", vrs: "🔎", ws: "🧭" })[_lay[1].toLowerCase()] : ch.icon;
    }
    if (entry.target) ch.title = (ch.title ? ch.title + " " : "") + "→ " + entry.target;
    if (ch.data) { ch.data.link = true; if (entry.mount) ch.data.mount = true; }
    // PROVIDERS_NEXT2 #3: a link whose target failed the router's last link check gets a warning badge + the reason
    try {
      var _bad = ((typeof window !== "undefined" && window.__wsBrokenLinks) || {})[entry.name || (ch && ch.name) || ""] || [];
      var _canon = function (t) { return String(t || "").replace(/^vfs:\/\/(?=[a-z]:)/i, "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
      var _hitB = _bad.filter(function (x) { return !entry.target || _canon(x.target) === _canon(entry.target); })[0];
      if (_hitB) {
        ch.iconBadge = "⚠";
        ch.iconBadgeClass = "link-broken";
        ch.title = (ch.title ? ch.title + "  " : "") + (_hitB.state === "broken" ? "BROKEN link: " : "unreachable: ")
                   + (_hitB.error || "the target did not answer");
        if (ch.data) ch.data.linkBroken = _hitB.state;
        return;
      }
    } catch (e) {}
    // #13: per-link INDEX-STATE badge for a CODE link. The workspace build
    // fetches workspace_rag.link_index_state once into state._wfLinkState (a
    // {name: stateEntry} map); if this link is a code link we know the state of,
    // stamp a small corner glyph (● embedded / ◐ symbols-only / ○ never indexed)
    // + carry role/state on ch.data so the context menu + a hover can read it.
    // Best-effort — no state map yet (not a code link / pre-fetch) → no badge.
    try {
      var _lname = entry.name || (ch && ch.name) || "";
      var _map = (typeof window !== "undefined" && window.__wsLinkState) || null;
      var _st = (_map && _lname) ? _map[_lname] : null;
      if (_st && _st.code) {
        var _glyph = (_st.state === "embedded") ? "●"
                   : (_st.state === "symbols") ? "◐" : "○";
        ch.iconBadge = _glyph;
        ch.iconBadgeClass = "link-idx-" + (_st.state || "none");
        var _hint = "code index: " + (_st.state || "none")
                  + (_st.vectors != null ? (" (" + _st.vectors + "/" + (_st.nodes || 0) + " embedded)") : "");
        ch.title = (ch.title ? ch.title + "  " : "") + _hint;
        if (ch.data) { ch.data.role = _st.role || ch.data.role; ch.data.linkState = _st.state; }
      }
    } catch (e) { /* best-effort badge */ }
  }
  // Decorate a tree child that matched a materialized SOURCE (manifest kind).
  function _decorateSourceChild(ch, src) {
    if (!ch || !src) return;
    ch.icon = _mountKindIcon(src.kind) || "📦";
    ch.title = (src.kind + ": " + (src.origin || "")) + (src.ref ? " @" + src.ref : "");
    if (ch.data) ch.data.source = src;
  }

  // DEFENSIVE: sanitize a persisted TREE-EXPANSION map (the explorer's
  // storageKey localStorage) BEFORE the explorer restores it. A stale/poisoned
  // map can freeze the page: the explorer re-expands every true key on load, so
  // a map with thousands of entries — or compounded absolute paths like
  // '__root0/Users/…/workspace/Users/…/workspace/…' left by an earlier bad build
  // — fires a synchronous flood of expands. We DROP obviously-bad keys (doubled
  // workspace segments, absurd depth/length, removed endpoint prefixes) and CAP
  // the surviving set, writing the cleaned map back. Best-effort; a parse/quota
  // failure clears the key entirely (the tree just starts collapsed).
  // #9: PURE per-key keep/drop decision for the tree-state sanitizer — factored
  // out so the live sanitizer AND an in-process unit test exercise the EXACT same
  // rules (no drift). Returns true to KEEP, false to DROP. `key` is the
  // storageKey (policy: the multi-root Browse tree requires a __rootN/ prefix);
  // `p` is a candidate expansion-map key.
  function _treeStateKeepKey(key, p) {
    if (typeof p !== "string") return false;
    if (p.length > 600) return false;                        // absurdly long key
    if ((p.split("/").length) > 40) return false;            // absurd depth
    if (/workspace\/.*workspace\//i.test(p)) return false;   // compounded self-path (freeze bug)
    if (/__glsrv|__ep\//.test(p)) return false;              // stale endpoint-prefix keys
    // The multi-root Browse tree (remote-ws-wsfolder-tree) keys EVERY node
    // '__rootN/<rel>' (ALWAYS ≥2 roots: local + endpoints). A key without that
    // prefix is stale (old single-root/virtual layout) → resolves against the
    // wrong backend → a bogus url → /v1/vfs/list-tree 404. (The Workspace tab is
    // NOT forced — it can run with a SINGLE root, where the explorer adds no
    // prefix, so requiring it would wrongly wipe valid keys.)
    if (key === "remote-ws-wsfolder-tree") {
      if (!/^__root\d+(\/|$)/.test(p)) return false;
      // A dotted-FQDN first segment under a root = an SSH host saved as a local
      // child by an older layout → doesn't exist on the drive.
      var _seg = p.replace(/^__root\d+\//, "").split("/")[0] || "";
      if (/^[a-z0-9-]+(\.[a-z0-9-]+){2,}$/i.test(_seg)) return false;
    }
    return true;
  }
  try { if (typeof window !== "undefined") window._treeStateKeepKey = _treeStateKeepKey; } catch (e) {}
  // #13: expose the link-child decorator for the browser-QA harness (mirrors the
  // _treeStateKeepKey/_collapsibleFilterBar test-export convention) so the
  // per-link index-state badge can be asserted deterministically.
  try { if (typeof window !== "undefined") window._decorateLinkChild = _decorateLinkChild; } catch (e) {}
  function _sanitizeTreeState(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return;
      // Hard size cap first — a multi-hundred-KB expansion map is never legit.
      if (raw.length > 120000) { try { localStorage.removeItem(key); } catch (e) {} return; }
      var m = JSON.parse(raw);
      if (!m || typeof m !== "object") { localStorage.removeItem(key); return; }
      var out = {}, kept = 0, CAP = 400;
      var keys = Object.keys(m);
      for (var i = 0; i < keys.length && kept < CAP; i++) {
        var p = keys[i];
        if (!m[p]) continue;                                  // only true (expanded) entries
        // #9: the per-key keep/drop rules live in ONE pure predicate shared with
        // the in-process unit test (so they can't silently regress).
        if (!_treeStateKeepKey(key, p)) continue;
        out[p] = true; kept++;
      }
      // Only rewrite when we actually pruned something (avoid churn).
      if (kept !== keys.length) {
        try { localStorage.setItem(key, JSON.stringify(out)); } catch (e) { try { localStorage.removeItem(key); } catch (e2) {} }
      }
    } catch (e) { try { localStorage.removeItem(key); } catch (e2) {} }
  }

