/*
 * FilesPanel — a reusable "Files" sidebar panel for fleet apps.
 *
 * Extracted from the sysdoc_editor viewer's Files tab so ANY app (plantuml-python,
 * the markdown/live editors, future apps) can drop in a Files tab with one call.
 * Self-contained + dependency-free (no AppUI runtime import) so it works both on
 * the local ai-pylon platform AND when vendored into an AppForge container.
 *
 * Usage:
 *   var panel = FilesPanel.create({
 *     host: document.getElementById('my-files-host'),
 *     base: BASE,                 // this app's base URL (for fleet-sibling resolution)
 *     user: function(){ return currentUser; },  // current account (string or getter)
 *     accept: /\.(puml|txt)$/i,   // optional: filter stored files by name
 *     onOpen: function(file){ ... },             // called with a stored file {name, download_url, shared}
 *     onStatus: function(msg){ ... },            // optional status callback
 *   });
 *   panel.refresh();              // re-list (e.g. after the account changes)
 *   panel.addSessionFile(name, source);  // optional: track in-session opens
 *
 * The storage list comes from the fleet `file-storage` app's `/v1/files` endpoint,
 * which is only reachable on the AppForge fleet (sibling-app URLs). On the local
 * platform the storage section degrades gracefully to "unavailable".
 */
(function (global) {
  'use strict';

  function _user(opt) {
    var u = opt.user;
    return (typeof u === 'function') ? (u() || '') : (u || 'default');
  }

  // Resolve the apps-manager (fleet service registry) URL WITHOUT hard-coding.
  // Priority: an explicit override (opt.appsManager / window.APPS_MANAGER_URL),
  // else DERIVE it as a sibling of this app's own base — apps-manager has a fixed
  // slug and is always a fleet sibling on AppForge (same derivation the other
  // fleet pages use, e.g. file_storage's FLEET.appsManager = root + '/apps-manager').
  // Returns null when it can't be derived (e.g. the local ai-pylon /pages/ layout),
  // so the caller falls back to the framework path.
  function _appsManagerUrl(opt) {
    var u = opt.appsManager;
    if (typeof u === 'function') u = u();
    if (u == null && typeof global !== 'undefined') u = global.APPS_MANAGER_URL;
    if (u != null && String(u).trim()) return String(u).replace(/\/$/, '');
    // Derive from this app's base by swapping the slug for 'apps-manager'.
    if (/\/pages\//.test(global.location.pathname)) return null;  // ai-pylon: use framework
    var b = (opt.base != null ? String(opt.base) : '') || '';
    b = b.replace(/\/$/, '');
    var m = b.match(/^(.*)\/[^/]+$/);
    return m ? (m[1] + '/apps-manager') : null;
  }

  // Cache the apps-manager /services registry (name -> {public_url,...}) so we
  // resolve every fleet sibling with ONE request. Shared across panel instances.
  var _servicesCache = null;      // { at, map } ; map: slug -> public_url
  var _servicesPending = null;    // in-flight promise (dedupe concurrent calls)
  var _SERVICES_TTL = 60000;      // 60s

  function _loadServices(opt) {
    var now = Date.now();
    if (_servicesCache && (now - _servicesCache.at) < _SERVICES_TTL) {
      return Promise.resolve(_servicesCache.map);
    }
    if (_servicesPending) return _servicesPending;
    var am = _appsManagerUrl(opt);
    if (!am) return Promise.resolve(null);   // no registry here (ai-pylon) → framework path
    _servicesPending = fetch(am + '/services')
      .then(function (r) { return r.ok ? r.json() : { services: {} }; })
      .then(function (j) {
        var map = {};
        var svcs = (j && j.services) || {};
        Object.keys(svcs).forEach(function (name) {
          var url = svcs[name] && svcs[name].public_url;
          if (url) map[name] = String(url).replace(/\/$/, '');
        });
        _servicesCache = { at: Date.now(), map: map };
        _servicesPending = null;
        return map;
      })
      .catch(function () { _servicesPending = null; return null; });  // null = registry unreachable
    return _servicesPending;
  }

  // ai-pylon framework resolution: the platform runs the SAME file_storage app
  // (manifest: "mounted both by this native ai-pylon ASGI app AND the AppForge
  // target"). Resolve its base via the framework daemon-port API (the same way
  // the viewer resolves the converter: AppUIDaemonPorts.urlAsync('apps/<name>')).
  // Returns a Promise<string|null>. Only the slugs the framework actually hosts
  // are mapped (currently file-storage → apps/file_storage).
  function _frameworkBase(slug) {
    var dp = global.AppUIDaemonPorts;
    if (!dp || typeof dp.urlAsync !== 'function') return Promise.resolve(null);
    var appName = ({ 'file-storage': 'apps/file_storage' })[slug];
    if (!appName) return Promise.resolve(null);
    try {
      return Promise.resolve(dp.urlAsync(appName)).then(function (u) {
        return u ? String(u).replace(/\/$/, '') : null;
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  // Last-resort sibling-swap (AppForge /{owner}/{slug}/) — used only if the
  // apps-manager registry is unreachable AND this app is itself served under a
  // fleet-style path (not /pages/). Returns null when it can't be derived.
  function _siblingBase(opt, slug) {
    if (/\/pages\//.test(global.location.pathname)) return null;
    var b = (opt.base != null ? String(opt.base) : '') || '';
    b = b.replace(/\/$/, '');
    var m = b.match(/^(.*)\/[^/]+$/);
    return m ? (m[1] + '/' + slug) : null;
  }

  // Resolve a fleet app's base URL — platform-neutral, NOTHING hard-coded:
  //   1. AppForge: ask the apps-manager registry for the app's public_url
  //      (apps-manager URL is derived as a sibling, or an explicit override).
  //   2. ai-pylon: resolve via the framework daemon-port API (the same app runs
  //      natively there — file_storage's core is shared by both platforms).
  //   3. last resort: sibling-swap of this app's own base.
  // Async; resolves to null when the app can't be located so callers degrade.
  function resolveBase(opt, slug) {
    return _loadServices(opt).then(function (map) {
      if (map && map[slug]) return map[slug];          // AppForge registry hit
      return _frameworkBase(slug).then(function (fw) {  // ai-pylon framework
        if (fw) return fw;
        return _siblingBase(opt, slug);                 // last-resort derivation
      });
    });
  }

  function loadStorageFiles(opt) {
    var user = _user(opt);
    return resolveBase(opt, 'file-storage').then(function (fb) {
      if (!fb) return null;   // can't locate file-storage → caller shows "unavailable"
      return fetch(fb + '/v1/files', { headers: { 'X-User': user } })
        .then(function (r) { return r.ok ? r.json() : { files: [] }; })
        .then(function (j) { return (j.files || []).concat(j.shared || []); })
        .catch(function () { return null; });   // null = unreachable
    });
  }

  function _accepts(opt, name) {
    if (!opt.accept) return true;
    try { return opt.accept.test(name || ''); } catch (e) { return true; }
  }

  function _mkItem(label, sub, title, onClick, isCurrent) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'file-item' + (isCurrent ? ' is-current' : '');
    btn.title = title || label;
    var nm = document.createElement('span'); nm.className = 'file-name'; nm.textContent = label;
    var pt = document.createElement('span'); pt.className = 'file-path'; pt.textContent = sub || '';
    btn.append(nm, pt);
    btn.addEventListener('click', onClick);
    return btn;
  }

  function create(opt) {
    opt = opt || {};
    var host = opt.host;
    var sessionFiles = [];
    var currentSource = null;
    function status(m) { if (typeof opt.onStatus === 'function') opt.onStatus(m); }

    function openStorageFile(f) {
      var user = _user(opt);
      status('Loading ' + f.name + ' from file storage…');
      resolveBase(opt, 'file-storage').then(function (fb) {
        if (!fb) throw new Error('file storage unavailable');
        var url = fb + f.download_url + '?user=' + encodeURIComponent(user);
        return fetch(url, { headers: { 'X-User': user } });
      })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
        .then(function (b) {
          if (typeof opt.onOpen === 'function') opt.onOpen(f, b);
        })
        .catch(function (e) { status('Could not load from file storage: ' + (e.message || e)); });
    }

    function refresh() {
      if (!host) return;
      host.replaceChildren();

      // Section 1: files opened this session (optional — only if any tracked).
      if (sessionFiles.length) {
        var sh = document.createElement('div');
        sh.className = 'files-section-hdr'; sh.textContent = 'This session';
        host.appendChild(sh);
        sessionFiles.forEach(function (f) {
          host.appendChild(_mkItem(f.name, f.source, f.source, function () {
            if (typeof opt.onOpenSession === 'function') opt.onOpenSession(f);
          }, f.source === currentSource));
        });
      }

      // Section 2: the current user's files in file_storage.
      var user = _user(opt);
      var stHdr = document.createElement('div');
      stHdr.className = 'files-section-hdr';
      stHdr.textContent = 'File storage · ' + user;
      host.appendChild(stHdr);
      // Search box (filters the loaded list client-side).
      var search = document.createElement('input');
      search.type = 'search'; search.className = 'files-search';
      search.placeholder = 'Search files…';
      search.setAttribute('aria-label', 'Search files');
      host.appendChild(search);
      var stHost = document.createElement('div');
      stHost.className = 'files-storage'; host.appendChild(stHost);
      stHost.innerHTML = '<p class="doc-hint" style="padding:4px 8px">loading…</p>';

      var PAGE = (opt.pageSize || 50);
      // Render the (accept-filtered) list, applying the search query + paginating.
      function renderList(all, query, limit) {
        stHost.replaceChildren();
        var q = (query || '').trim().toLowerCase();
        var filtered = q ? all.filter(function (f) { return (f.name || '').toLowerCase().indexOf(q) >= 0; }) : all;
        if (!filtered.length) {
          stHost.innerHTML = '<p class="doc-hint" style="padding:4px 8px">' +
            (q ? 'No files match “' + q + '”.' : 'No files for ' + user + '.') + '</p>';
          return;
        }
        filtered.slice(0, limit).forEach(function (f) {
          var nm = (f.name || '').split('/').pop();
          stHost.appendChild(_mkItem(nm, f.name + (f.shared ? '  · shared' : ''),
            f.name + (f.shared ? ' (shared)' : ''), function () { openStorageFile(f); }, false));
        });
        if (filtered.length > limit) {
          var more = document.createElement('button');
          more.type = 'button'; more.className = 'files-more';
          more.textContent = 'Show ' + Math.min(PAGE, filtered.length - limit) + ' more (' +
            (filtered.length - limit) + ' hidden)';
          more.addEventListener('click', function () { renderList(all, query, limit + PAGE); });
          stHost.appendChild(more);
        }
      }

      loadStorageFiles(opt).then(function (files) {
        if (files === null) {
          stHost.innerHTML = '<p class="doc-hint" style="padding:4px 8px">file storage unavailable (not registered with apps-manager, or unreachable).</p>';
          search.style.display = 'none';
          return;
        }
        var all = files.filter(function (f) { return _accepts(opt, f.name); });
        if (!all.length) search.style.display = 'none';
        renderList(all, '', PAGE);
        search.addEventListener('input', function () { renderList(all, search.value, PAGE); });
      });
    }

    function addSessionFile(name, source) {
      if (!source) return;
      var i = sessionFiles.findIndex(function (f) { return f.source === source; });
      if (i >= 0) sessionFiles.splice(i, 1);
      sessionFiles.unshift({ name: name || source.split(/[\\/]/).pop(), source: source });
      refresh();
    }
    function setCurrent(src) { currentSource = src; }

    // Save content to the account's file-storage as `name`, then re-list.
    // Returns a Promise resolving to the stored-file descriptor (or rejecting).
    function save(name, content, contentType) {
      var user = _user(opt);
      status('Saving ' + name + ' to file storage…');
      return resolveBase(opt, 'file-storage').then(function (fb) {
        if (!fb) throw new Error('file storage unavailable');
        return fetch(fb + '/v1/files?name=' + encodeURIComponent(name), {
          method: 'POST',
          headers: { 'X-User': user, 'Content-Type': contentType || 'text/plain' },
          body: content
        });
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        status('Saved ' + name);
        refresh();   // reflect the new file in the list
        return j;
      }).catch(function (e) {
        status('Could not save: ' + (e.message || e));
        throw e;
      });
    }

    if (host) refresh();
    return { refresh: refresh, addSessionFile: addSessionFile, setCurrent: setCurrent,
             save: save, loadStorageFiles: function () { return loadStorageFiles(opt); } };
  }

  global.FilesPanel = { create: create, resolveBase: resolveBase };
})(window);
