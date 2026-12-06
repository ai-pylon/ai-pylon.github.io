/*
 * AppUIFileBackend.vfs — file-explorer backend over remote_ws's SFTP VFS.
 *
 * The remote filesystem is browsed one level at a time via POST /v1/vfs/list
 * {url: ssh://host/abs} → {ok, entries:[{name,kind:'dir'|'file',size}]}. This
 * adapter maps the explorer's list(path)/read(node) onto those endpoints so the
 * SHARED AppUIFileExplorer (styling, lazy-expand, icons, context menu) renders
 * the remote tree instead of a hand-rolled one.
 *
 * PATH MODEL — the fix for "folder won't expand".
 * The shared explorer/tree key + round-trip nodes by `node.path`: it calls
 * list(path) with the SAME path it got back as an entry's `path`, and persists
 * expansion state under it. The file_storage backend (the proven reference)
 * keeps those paths RELATIVE to the root ('' = root, 'a', 'a/b') and only
 * qualifies to the real storage location at the fetch boundary. We mirror that
 * EXACTLY: entry.path is RELATIVE to rootPath; we resolve it to the absolute
 * remote path (and ssh:// URL) only inside list()/read(). This removes the
 * root-edge quirk the absolute model had (root '/' → pfx '' → child '/x', while
 * the explorer also feeds back the synthetic rootBase) and makes a cold
 * `unavailable` listing re-fetchable instead of cached empty.
 *
 * opt: { base, host (string|getter), rootPath (default '/') }
 */
(function (global) {
  'use strict';

  // Normalize to a POSIX-ish relative key ('' = root): strip leading/trailing
  // slashes and any synthetic "__rootN" segment the tree uses for path-less
  // roots (so it never reaches the SFTP boundary as a real folder name).
  function norm(p) {
    return String(p == null ? '' : p)
      .replace(/^__root\d+(?:\/|$)/, '')
      .replace(/^\/+|\/+$/g, '');
  }

  function create(opt) {
    opt = opt || {};
    var base = opt.base || (global.WS_BASE || '');
    function host() { var h = opt.host; return (typeof h === 'function') ? (h() || '') : (h || ''); }
    // Absolute remote base (what the SSH side actually lists under). '' or '/'
    // both mean the remote root.
    function rootAbs() { return String(opt.rootPath || '/').replace(/\/+$/g, '') || ''; }

    // Resolve a RELATIVE tree path to the ABSOLUTE remote path. '' → root.
    function abs(relPath) {
      var rel = norm(relPath);
      var r = rootAbs();
      if (!rel) return r || '/';
      return (r ? r : '') + '/' + rel;
    }
    function sshUrl(absPath) {
      var ap = absPath && absPath.charAt(0) === '/' ? absPath : '/' + (absPath || '');
      return 'ssh://' + host() + ap;
    }
    var writable = !!opt.writable;
    function _post(ep, payload) {
      return fetch(base + ep, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
    }
    function _get(ep) {
      return fetch(base + ep, { credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
    }

    var api = {
      // Per-instance id so the explorer's backend-aware list cache (keyed by
      // __id + path) can't collide two vfs backends targeting different remotes.
      // Include writable so the Local (ro) and Workspace (rw) trees don't share
      // a cache entry for the same path.
      __id: 'vfs:' + host() + ':' + rootAbs() + (writable ? ':rw' : ':ro'),
      caps: { rename: writable, mkdir: writable, upload: writable, multiUser: false },

      roots: function () {
        return Promise.resolve([{ name: host() || 'remote', path: '', icon: writable ? '🗂' : '🖥', writable: writable }]);
      },

      // list(relPath) → {entries:[{name,type,path,size}]} with RELATIVE paths.
      // On a cold/failed listing (no cred yet, network blip) return
      // `unavailable:true` so the explorer does NOT cache an empty result and
      // re-fetches after connect (mirrors the file_storage backend).
      //
      // HUGE-DIR PAGINATION: the pod caps the returned entries + reports
      // {total, truncated}. We append a synthetic "… N more" DIR node whose path
      // is a sentinel ('<dir>\u0000ALL'); expanding it re-lists the SAME dir with
      // no cap and returns the FULL set (served from the pod's cache → no extra
      // SSH). This keeps the first paint light for folders with thousands of
      // entries while still letting the user reach everything in one click.
      list: function (relPath) {
        var raw = String(relPath == null ? '' : relPath);
        // Sentinel "load all" node → re-list the real dir uncapped.
        var loadAll = false, realRaw = raw;
        var sep = raw.indexOf('\u0000');
        if (sep >= 0) { loadAll = raw.slice(sep + 1) === 'ALL'; realRaw = raw.slice(0, sep); }
        // DEDUP: a single page load can ask to list the SAME path twice within a
        // few ms (auto-expand + a deep-link expandTo both walk the tree) — that
        // was the burst of duplicate /v1/vfs/list requests seen in the network
        // trace. Share the in-flight promise for an identical list, and briefly
        // (TTL) reuse a just-resolved one, so each path lists at most once per
        // short window. Keyed by the full raw path (incl. the load-all sentinel).
        api._inflight = api._inflight || {};
        api._recent = api._recent || {};
        var key = raw;
        var now = Date.now();
        if (api._inflight[key]) return api._inflight[key];
        var rec = api._recent[key];
        if (rec && (now - rec.t) < 500) return Promise.resolve(rec.v);
        var rel = norm(realRaw);
        var absPath = abs(rel);
        var payload = { url: sshUrl(absPath) };
        if (loadAll) payload.limit = 0;   // uncapped
        // One attempt → {status, j}. A 409 means need_cred — on a COLD page load
        // the tree can list a hair before the SSH credential is confirmed ready
        // (the status probe said has_cred, but the connection is a beat behind),
        // so we RETRY ONCE after a short delay instead of surfacing an empty
        // "unavailable" tree. A genuine no-cred state still falls through to
        // unavailable (which the explorer re-fetches after connect).
        function attempt() {
          return fetch(base + '/v1/vfs/list', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }).then(function (r) {
            return (r.ok ? r.json() : { ok: false }).then(function (j) { return { status: r.status, j: j }; },
                     function () { return { status: r.status, j: { ok: false } }; });
          });
        }
        var p = attempt().then(function (res) {
          if (res.status === 409) {
            return new Promise(function (resolve) { setTimeout(resolve, 400); }).then(attempt);
          }
          return res;
        }).then(function (res) {
          var j = res.j;
          if (!j || !j.ok) return { entries: [], unavailable: true };
            var entries = (j.entries || []).map(function (e) {
              return {
                name: e.name,
                type: e.kind === 'dir' ? 'dir' : 'file',
                // RELATIVE path the explorer feeds back verbatim on expand.
                path: rel ? rel + '/' + e.name : e.name,
                size: e.size,
                // SYMLINK = a reference "shortcut" kiro follows. Surface the flag
                // + target so the UI can badge it (🔗) and offer "remove shortcut".
                link: !!e.link,
                target: e.target || null,
              };
            });
            // Truncated (and not already the uncapped "load all" view) → append
            // the synthetic node that fetches the rest on expand.
            if (!loadAll && j.truncated && typeof j.total === 'number') {
              var more = j.total - entries.length;
              entries.push({
                name: '… ' + more + ' more (click to load all)',
                type: 'dir',
                path: (rel || '') + '\u0000ALL',
                size: 0,
                _loadMore: true,
              });
            }
            return { entries: entries };
          }).catch(function () { return { entries: [], unavailable: true }; });
        // Dedup bookkeeping: share this promise while in flight; cache the
        // resolved value briefly (don't cache an 'unavailable' result so a
        // cold-load retry still re-fetches after connect).
        api._inflight[key] = p;
        p.then(function (v) {
          delete api._inflight[key];
          if (v && !v.unavailable) api._recent[key] = { t: Date.now(), v: v };
        }, function () { delete api._inflight[key]; });
        return p;
      },

      read: function (node) {
        var absPath = abs((node && node.path) || node);
        return fetch(base + '/v1/vfs/read', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: sshUrl(absPath) }),
        }).then(function (r) { return r.ok ? r.json() : {}; })
          .then(function (j) {
            return { content: (j && j.text) || '', encoding: 'text',
                     truncated: !!(j && j.truncated) };
          });
      },

      // Resolve a tree node to its ABSOLUTE remote path (ssh://host/abs). Used by
      // the page to turn a selected node into a mount / preview target without
      // re-deriving the path model.
      absPath: function (node) { return abs((node && node.path) || node); },
      sshUrl: function (node) { return sshUrl(abs((node && node.path) || node)); },

      fileMeta: function (node) {
        // Fetch the REAL size + modified time from the server (the list-time
        // node.size is only the file size at list; dirs are 0 and there's no
        // mtime), PLUS any user-defined custom metadata (source/owner/notes/…)
        // which the Properties dialog shows + lets the user edit.
        var url = sshUrl(abs((node && node.path) || node));
        var statP = _get('/v1/vfs/stat?url=' + encodeURIComponent(url)).then(function (r) {
          var j = (r && r.j) || {};
          return j.ok ? { size: j.size, modified: j.mtime, is_dir: j.is_dir } : { size: node && node.size };
        }).catch(function () { return { size: node && node.size }; });
        var metaP = _get('/v1/vfs/meta?url=' + encodeURIComponent(url)).then(function (r) {
          return (r && r.j && r.j.meta) || {};
        }).catch(function () { return {}; });
        return Promise.all([statP, metaP]).then(function (a) {
          var base = a[0] || {}, custom = a[1] || {};
          base.custom = custom;            // {k:v,…} for the Properties "custom" section
          base._metaUrl = url;             // so an editor can POST back
          return base;
        });
      },
      // Save user-defined metadata (merge; '' / null value deletes the key).
      setFileMeta: function (node, meta) {
        var url = sshUrl(abs((node && node.path) || node));
        return _post('/v1/vfs/meta', { url: url, meta: meta }).then(function (r) {
          if (!r.ok || !(r.j && r.j.ok)) throw new Error((r.j && r.j.error) || 'save failed');
          return r.j.meta;
        });
      },
    };

    // WRITABLE ops (Workspace tree) — only exposed when opt.writable, so the
    // explorer shows New folder / New file / Rename / Delete there but keeps the
    // Local tree read-only. The explorer calls these with RELATIVE paths; we
    // resolve to the absolute ssh:// URL at the boundary (same as list/read).
    if (writable) {
      api.mkdir = function (relPath) {
        return _post('/v1/vfs/mkdir', { url: sshUrl(abs(relPath)) }).then(function (r) {
          if (!r.ok || !r.j.ok) throw new Error((r.j && r.j.error) || 'mkdir failed');
        });
      };
      api.write = function (relPath, content, writeOpts) {
        // Binary upload (writeOpts.b64): send content_b64 so the server decodes
        // to real bytes (write_bytes). A base64 string must NOT be written as
        // text (corrupts the file) — this was uploading PDFs as base64 text.
        var payload = { url: sshUrl(abs(relPath)) };
        if (writeOpts && writeOpts.b64) payload.content_b64 = content;
        else payload.content = content;
        return _post('/v1/vfs/write', payload).then(function (r) {
          if (!r.ok || !r.j.ok) throw new Error((r.j && r.j.error) || 'write failed');
        });
      };
      api.delete = function (node) {
        return _post('/v1/vfs/delete', { url: sshUrl(abs((node && node.path) || node)) }).then(function (r) {
          if (!r.ok || !r.j.ok) throw new Error((r.j && r.j.error) || 'delete failed');
        });
      };
      api.rename = function (fromPath, toPath) {
        return _post('/v1/vfs/rename', { url: sshUrl(abs(fromPath)), to: sshUrl(abs(toPath)) }).then(function (r) {
          if (!r.ok || !r.j.ok) throw new Error((r.j && r.j.error) || 'rename failed');
        });
      };
    }
    return api;
  }

  global.AppUIFileBackend = global.AppUIFileBackend || {};
  global.AppUIFileBackend.vfs = create;
})(typeof window !== 'undefined' ? window : this);
