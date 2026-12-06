  // Is the workspace USABLE for an action? It is usable when ANY of:
  //   - running LOCAL with a local workspace (state.localWorkspace), OR
  //   - the SELF-FS workspace is enabled (the standalone browsing this machine's
  //     own filesystem — local_workspace may be false but self_fs.enabled is
  //     true; there is no remote to "Connect" to, the workspace is live), OR
  //   - connected to a remote with a signed-in (non-guest) credential.
  // In the local/self-FS cases there is no remote gate to satisfy.
  function _workspaceReady() {
    if (state.localWorkspace) return true;
    if (state.selfFs && state.selfFs.enabled) return true;
    return !!(state.user && state.user !== "guest" && state.vfs);
  }

  // ---------- left sidebar: remote file tree + mount ---------- //
  // absPath for a node that MIGHT be an archive member: a member carries its
  // archive's already-resolved abs url + in-archive path in structured data
  // (zipPath/zipEntry), so build the clean {archive}!{member} url from THOSE —
  // NOT from node.path (which is the tree-internal "__rootN/archive<SEP>member"
  // form whose scope/root the raw backend pfx can't reconstruct). `rawAbs` is
  // the backend's normal absPath(node) for a non-member node.
  function _nodeArchiveUrl(node) {
    var d = node && node.data;
    if (d && d.zipMember && d.zipPath && d.zipEntry) {
      try { return sshUrl(d.zipPath) + "!" + String(d.zipEntry).replace(/^\/+/, ""); } catch (e) {}
    }
    return null;
  }
  function sshUrl(path) {
    path = String(path || "");
    // CLEAN single-form: emit ONLY vfs://{host}/{path}. This is the ONE emit
    // chokepoint, so it also SANITIZES two tree-internal artifacts that must
    // never reach a URL:
    //   • the explorer's synthetic "__rootN" root key (strip anywhere), and
    //   • an archive-member NUL separator (treeKey "\u0000" member) → the clean
    //     "!" archive-member boundary (…/demo.zip!d/f.txt), never a dropped-NUL
    //     "demo.zipd/f.txt".
    path = path.replace(/\/__root\d+(?=\/|$)/g, "").replace(/^__root\d+\//, "");
    if (/[\uF8FF\u0000]/.test(path)) {
      // archive-member separator → clean "!" boundary; drop folder/error sentinels
      path = path.replace(/[\uF8FF\u0000](err|empty)$/, "").replace(/[\uF8FF\u0000]/, "!");
    }
    // REPAIR a GLUED url at the chokepoint: a hostname joined DIRECTLY to a
    // Windows drive letter ("{host}C:/…", with or without a vfs:// prefix, and
    // NOT a transport scheme like ssh://host/…) is the legacy glue bug — a drive
    // path is always LOCAL, so strip the host back to the bare drive form. This
    // is belt-and-suspenders with _addVfs's read-side repair: it catches a glued
    // value no matter WHERE `path` came from (deep-link, _lastPreviewPath, a
    // tree node), so every consumer of sshUrl() (preview, stat, raw, …) is safe.
    (function () {
      var _vb = path.replace(/^vfs:\/\//i, "");
      if (/^[a-z]+:\/\//i.test(_vb)) return;                 // ssh://…/http://… — leave transport URLs
      if (/^[A-Za-z]:[\\/]/.test(_vb)) return;               // already a bare drive path — fine
      var _g = /^[A-Za-z0-9][A-Za-z0-9.\-]*[A-Za-z]:[\\/]/.exec(_vb);
      if (_g && _g.index === 0) {                            // {host} glued to a drive → de-glue
        path = (/^vfs:\/\//i.test(path) ? "vfs://" : "") + _vb.slice(_vb.search(/[A-Za-z]:[\\/]/));
      }
    })();
    // An already-vfs:// url is canonicalized via _vfsurl (self-scope stays the
    // instance-qualified form); a bare path → this connection's host. No legacy
    // ssh:// / local:// conversion.
    if (/^vfs:\/\//.test(path)) {
      // __rootN can sit right after the endpoint too — strip it.
      path = path.replace(/(vfs:\/\/(?:ssh|https?):\/\/[^/]+(?:\/[^/]*)*?)\/__root\d+(?=\/|$)/i, "$1");
      try { return _vfsurl.toVfs(path); } catch (e) { return path; }
    }
    // Bare path → an ENDPOINT-qualified url. When connected to a REMOTE SSH host
    // (state.vfs + a non-self state.host), it's that host over ssh; otherwise it
    // is THIS instance's own endpoint (local FS / pod scope).
    var _p = (path.charAt(0) === "/" ? path : "/" + path);
    // A WINDOWS DRIVE path (C:/… or C:\…) or a UNC (//server/share) is ALWAYS a
    // LOCAL/self-FS path — it must emit the BARE vfs://C:/… form and NEVER be
    // prefixed with a remote SSH host. Prefixing it produced the glued
    // "vfs://{host}C:/…" (host joined to the drive with no separator) that 502'd
    // on the server ("WinError 123 … C:\{host}C:\…"). Guard it before the
    // remote-host branch below.
    if (/^[A-Za-z]:[\\/]/.test(path) || /^\/\//.test(path)) {
      return "vfs://" + path.replace(/^\/+/, "");
    }
    var _h = String((typeof state !== "undefined" && state.host) || "");
    var _se = _vfsurl.selfEp();
    if (state && state.vfs && _h && !_vfsurl.isSelfHost(_h) && !_vfsurl.isSelfHost("ssh://" + _h)) {
      return "vfs://ssh://" + _h + _p;
    }
    var _bare = !_se || /^(https?):\/\/[^/]+$/i.test(_se);   // local-FS self (no base path)
    if (_bare) return "vfs://" + String(_p).replace(/^\/+/, "");   // bare vfs://C:/… (no file://, not vfs:///)
    return "vfs://" + _se + _p;
  }
  function openLocalFile(localUrl, options) {
    var name = String(localUrl).split("/").pop() || localUrl;
    // PREVIEW ONLY — no implicit state.attached (attach is the explicit 📎 menu).
    previewFile(name, localUrl, options);   // sshUrl() passes the local:// url through
  }

  // Auto-hydrate a cloud placeholder (OneDrive Files-On-Demand): when a file
  // node is known to be a cloud-not-downloaded file (cloudState 'online'), POST
  // /v1/vfs/hydrate to trigger OneDrive to pull it, then open it. Non-cloud
  // files pass through immediately.
  function _openOrHydrate(be, file, options) {
    options = options || (file && file.openOriginal ? { noTwinRedirect: true } : undefined);
    var cs = file && file.data && file.data.cloudState;
    var url;
    try { url = be && be.sshUrl ? be.sshUrl(file) : (be ? sshUrl(be.absPath(file)) : null); } catch (e) { url = null; }
    if (cs === "online" && url) {
      status("☁ downloading " + file.name + "…");
      jpost("/v1/vfs/hydrate", { url: url }).then(function (r) {
        var j = r.j || {};
        if (j.state === "done" || j.already_local) {
          status("✓ " + file.name + " downloaded"); _doOpen(be, file, options); return;
        }
        if (j.state === "no_provider" || !j.ok) {
          status("⚠ " + (j.error || "can't download — open it in File Explorer"));
          return;
        }
        // state === running → poll until done
        var _poll = function () {
          jpost("/v1/vfs/hydrate-status", { url: url }).then(function (r2) {
            var s = (r2.j || {}).state;
            var pct = (r2.j && r2.j.total) ? Math.round((r2.j.bytes || 0) * 100 / r2.j.total) : "?";
            if (s === "done") { status("✓ " + file.name + " downloaded"); _doOpen(be, file, options); }
            else if (s === "running") { status("☁ downloading " + file.name + " (" + pct + "%)…"); setTimeout(_poll, 1500); }
            else { status("⚠ download " + (s || "failed")); }
          }).catch(function () { status("⚠ download status error"); });
        };
        setTimeout(_poll, 1500);
      }).catch(function (e) { status("⚠ hydrate failed: " + (e && e.message)); });
      return;
    }
    _doOpen(be, file, options);
  }
  function _doOpen(be, file, options) {
    try { openLocalFile(be && be.absPath ? be.absPath(file) : (file.path || file.name), options); }
    catch (e) { status("open error: " + (e && e.message)); }
  }

