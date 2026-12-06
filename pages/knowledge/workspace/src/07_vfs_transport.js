  // --- FPT UI link (single source of truth) --------------------------------
  // The "Open in FPT" link used to hardcode the UI host+route in 4 places, so a
  // host/route change (or a different FPT instance) silently broke the link.
  // Derive the base ONCE here, preferring (in order): an explicit override on
  // window.__FPT_BASE (config), the item's own self/host field if the API
  // provided one, else the known default. The modal-detail route is built from
  // that base. Returns "" when there's no id (caller decides whether to render).
  var _FPT_BASE_DEFAULT = "";   // this site's FPT UI base (the server's plugin manifest: site.fpt_base)
  function _fptBase(it) {
    try {
      if (typeof window !== "undefined" && window.__FPT_BASE) return String(window.__FPT_BASE).replace(/\/+$/, "");
      // Derive from a host/self-link the item itself carries, if any.
      var h = it && (it._host || it.host);
      if (h) return (/^https?:\/\//.test(h) ? h : "https://" + h).replace(/\/+$/, "");
      var self = it && (it.self || it._self || it.url);
      if (self && /^https?:\/\//.test(self)) {
        var m = /^(https?:\/\/[^/]+)/.exec(self);
        if (m) return m[1];
      }
    } catch (e) {}
    return _FPT_BASE_DEFAULT;
  }
  function _fptItemUrl(it) {
    if (!it) return "";
    var base = _fptBase(it);
    return it.id
      ? (base + "/backlog_item_list(modal:detail_dialog/" + encodeURIComponent(it.id) + ")")
      : (base + "/");
  }
  // Shared VFS write-ops for the file-explorer backends — ONE implementation of
  // mkdir/write/delete/rename over /v1/vfs/*, parameterized by:
  //   urlBuilder(rel) -> the absolute vfs:// url for a workspace-relative path
  //   afterWrite()    -> optional post-op hook (e.g. clear a listing cache)
  // Returns {mkdir, write, "delete", rename}. De-duplicates the three vfs
  // backends (wsSelf / localScope / remoteScope) that previously copy-pasted
  // these; each just passes its own url-builder + (optional) cache-clear.
  function _vfsWriteOps(urlBuilder, afterWrite) {
    function _rel(node) { return String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, ""); }
    function _done(r, what) { if (!r.ok) throw new Error(what + " failed"); if (typeof afterWrite === "function") afterWrite(); }
    function _post(p, body) {
      _clearVfsRequests();
      return fetch(BASE + p, { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }
    return {
      mkdir: function (rel) { return _post("/v1/vfs/mkdir", { url: urlBuilder(String(rel).replace(/^\/+/, "")) }).then(function (r) { _done(r, "mkdir"); }); },
      write: function (rel, content, wo) {
        var b = { url: urlBuilder(String(rel).replace(/^\/+/, "")) };
        if (wo && wo.b64) b.content_b64 = content; else b.content = content;
        return _post("/v1/vfs/write", b).then(function (r) { _done(r, "write"); });
      },
      // BINARY-SAFE transfer pair for cross-store copy/move (so a non-text file
      // survives a drag between workspaces). writeBytes takes base64; readBytes
      // (below, attached per-backend) returns base64 from /v1/vfs/read_b64.
      writeBytes: function (rel, b64) {
        return _post("/v1/vfs/write", { url: urlBuilder(String(rel).replace(/^\/+/, "")), content_b64: b64 })
          .then(function (r) { _done(r, "write"); });
      },
      "delete": function (node) { return _post("/v1/vfs/delete", { url: urlBuilder(_rel(node)) }).then(function (r) { _done(r, "delete"); }); },
      rename: function (frm, to) { return _post("/v1/vfs/rename", { url: urlBuilder(String(frm).replace(/^\/+/, "")), to: urlBuilder(String(to).replace(/^\/+/, "")) }).then(function (r) { _done(r, "rename"); }); }
    };
  }
  // IN-FLIGHT DEDUPE for idempotent READ posts (list/stat/read). On load, the
  // same (op,url) is often requested 2-3x concurrently (tree restore + onSelect
  // + last-visited), each a full round-trip. This collapses concurrent identical
  // requests to ONE underlying fetch — all callers share the same promise. The
  // entry is cleared on settle, so it is a COALESCER (concurrent only), NOT a
  // result cache (the SWR/list caches own caching). OPT-IN: only idempotent read
  // endpoints call this; writes keep using jpost so they are NEVER coalesced.
  var _postInflight = {};
  function jpostDedup(p, b) {
    var key;
    try { key = p + "\n" + JSON.stringify(b || {}); } catch (e) { return jpost(p, b); }
    var cur = _postInflight[key];
    if (cur) return cur;
    var pr = jpost(p, b);
    _postInflight[key] = pr;
    function _clear() { if (_postInflight[key] === pr) delete _postInflight[key]; }
    pr.then(_clear, _clear);
    return pr;
  }
  function jmethod(method, p, b) {
    var o = { method: method, credentials: "same-origin" };
    if (b !== undefined) { o.headers = { "Content-Type": "application/json" }; o.body = JSON.stringify(b || {}); }
    return fetch(api(p), o).then(r => r.json().then(j => ({ ok: r.ok, status: r.status, j })).catch(function () { return { ok: r.ok, status: r.status, j: {} }; }));
  }

