  // Reference metadata and refresh controls, isolated from content navigation.
  function _createReferenceBadges({ state, _vfsurl, status, jpost, previewFile, jget, esc }) {
  // ---- indirect VFS reference nodes (Phase-3 cache) --------------------------
  // A reference node (kind http|gerrit|fpt|gitlab|docstore|wiki) is a workspace
  // entry whose content lives at a remote ORIGIN, cached under
  // WORKSPACE/.pylon-ws/cache/<sha>. These helpers surface its source + cache
  // age in the preview header and let the user force a re-fetch. Purely additive:
  // the normal read pipeline is unchanged; the badge is populated async so it
  // never delays the preview.
  function _wsRelOf(path) {
    // Map a qualified ssh:// workspace url (or bare abs path) to the path the
    // node DB / read-ref route expects. The routes key on the workspace-relative
    // path; we send the absolute path tail and let the backend resolve (it uses
    // ws_sources._ws_abs). Strip the scheme/host; keep the absolute path.
    var p = String(path || "");
    var pu = _vfsurl.parse(p);
    if (pu.host) {
      if (_vfsurl.isScope(pu.host)) return null;   // common/guest scopes aren't ref nodes
      return pu.path;                               // remote host → its absolute path
    }
    return p.charAt(0) === "/" ? p : null;
  }
  function _fmtCacheAge(fetchedEpochSec) {
    if (!fetchedEpochSec) return "";
    var s = Math.max(0, Math.floor(Date.now() / 1000 - fetchedEpochSec));
    if (s < 60) return s + "s ago";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }
  function refreshSource(path, name) {
    var rel = _wsRelOf(path);
    if (!rel) return;
    status("↻ refreshing source…");
    jpost("/v1/ws/vfs/refresh", { path: rel }).then(function (r) {
      if (r && r.ok && r.j && r.j.ok) {
        status("source refreshed");
        state._lastPreviewPath = null;            // bypass the dup-open coalesce
        try { previewFile(name, path); } catch (e) {}   // re-render from fresh cache
      } else {
        status("refresh failed: " + ((r.j && r.j.error) || (r.status)), true);
      }
    }).catch(function (e) { status("refresh failed: " + e.message, true); });
  }
  // The indirect kinds we show a source badge for (local 'real'/'path' nodes get
  // no badge — they're plain files/symlinks).
  // Reference-kind labels DERIVED from the shared MountRegistry (00_head) so a
  // new kind registers in one place. Falls back to the literal if the registry
  // isn't present (defensive).
  var _REF_KINDS = (function () {
    try {
      var o = {}; (window.RemoteWsMounts && window.RemoteWsMounts.list() || []).forEach(function (m) { o[m.id] = m.label; });
      if (o.http) return o;
    } catch (e) {}
    return { http: "HTTP", gerrit: "Gerrit", fpt: "FPT", gitlab: "GitLab", [_docKind()]: _docKindLabel(), wiki: "Wiki" };
  })();
  function _injectRefBadge(name, path) {
    var rel = _wsRelOf(path);
    if (!rel) return;   // not a remote workspace path → can't be a ref node
    if (!state.vfs) return;   // not connected → the node probe would just 401 (console noise); skip
    // Non-blocking: ask the node DB whether this path is an indirect node; if so
    // add a source badge + ↻ Refresh into the header. A 401/guest/miss is silent.
    var requestedHeader = document.getElementById("ws-header");
    jget("/v1/ws/vfs/node?path=" + encodeURIComponent(rel)).then(function (r) {
      var node = r && r.ok && r.j && r.j.node;
      if (!node) return;
      var kindLabel = _REF_KINDS[node.kind];
      if (!kindLabel) return;   // 'real'/'path' or unknown → no badge
      var hdr = document.getElementById("ws-header");
      if (hdr !== requestedHeader) return;   // a late probe belongs to the previous file
      if (!hdr || hdr.querySelector(".ws-src-badge")) return;   // header gone / already added
      var age = _fmtCacheAge(node.cache_fetched);
      var badge = document.createElement("span");
      badge.className = "ws-src-badge";
      badge.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:11px;" +
        "padding:2px 8px;border-radius:10px;background:var(--bg-elevated,#2b2d31);" +
        "border:1px solid var(--border,#3f4147);color:var(--text-dim,#9aa0a6)";
      var origin = node.origin ? (' title="' + esc(node.origin) + '"') : "";
      badge.innerHTML = '<span' + origin + '>⛓ ' + esc(kindLabel) +
        (age ? ' · cached ' + esc(age) : ' · not cached') + '</span>' +
        '<a href="#" class="ws-src-refresh" title="Re-fetch from source" ' +
        'style="text-decoration:none;color:var(--accent,#5865f2)">↻</a>';
      // Insert the badge right after the filename (first child span).
      var nameSpan = hdr.querySelector("span");
      if (nameSpan && nameSpan.nextSibling) hdr.insertBefore(badge, nameSpan.nextSibling);
      else hdr.appendChild(badge);
      var rbtn = badge.querySelector(".ws-src-refresh");
      if (rbtn) rbtn.onclick = function (e) { e.preventDefault(); refreshSource(path, name); };
    }).catch(function () { /* silent — badge is best-effort */ });
  }

    return { refreshSource, _injectRefBadge };
  }
