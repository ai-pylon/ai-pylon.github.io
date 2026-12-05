import { state } from './state.js';
import { _refreshFiles } from "./files.js";
import { notify, setCurrentUser, status } from "./helpers.js";

// Fleet app base URLs, resolved via the SHARED FilesPanel.resolveBase discovery
  // (apps-manager registry on AppForge; the framework daemon on ai-pylon) — NOT
  // sibling-URL guessing, NOTHING hard-coded. Primed into a cache so the many
  // synchronous call sites keep working; the sibling-swap remains only as a
  // pre-prime / no-discovery fallback.
  var _fleetBaseCache = {};
  function _primeFleetBases() {
    // On-the-fly only: file-storage/fleet apps are out of scope for this page
    // (upload/management lives in remote-ws + file/vfs). No-op so the core
    // open/view path never probes a file-storage app. Kept as an exported
    // symbol so existing call sites (open.js/view.js) stay valid.
    return;
  }
  function _primeFleetBases_DISABLED() {
    if (typeof FilesPanel === 'undefined' || !FilesPanel.resolveBase) return;
    ['file-storage', 'issue-report'].forEach(function (slug) {
      try {
        FilesPanel.resolveBase({
          base: (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : state.base),
          appsManager: (window.APPS_MANAGER_URL || undefined),
        }, slug).then(function (b) { if (b) _fleetBaseCache[slug] = String(b).replace(/\/$/, ''); });
      } catch (e) { /* best-effort */ }
    });
  }
  function fleetBase(slug) {
    // Prefer the discovery-resolved base (populated by _primeFleetBases).
    if (_fleetBaseCache[slug]) return _fleetBaseCache[slug];
    // On the LOCAL ai-pylon platform, fleet apps are at /pages/documents/<name>/
    // (UNDERSCORES) and their /v1/* API is reached via the web gateway's page_api
    // proxy. Map the hyphenated fleet slug to that underscore page path (the
    // hyphenated form is not a valid local path). On AppForge they're siblings.
    if (/\/pages\//.test(window.location.pathname)) {
      return '/pages/documents/' + slug.replace(/-/g, '_');
    }
    var b = (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : state.base) || '';
    b = b.replace(/\/$/, '');
    var m = b.match(/^(.*)\/[^/]+$/);
    return (m ? m[1] : '') + '/' + slug;
  }

  // When a file is dragged into the viewer, offer to save the ORIGINAL file to
  // the fleet file_storage (keep/share a doc you just viewed, without OneDrive).
  // Non-blocking: the drop still converts+opens as usual; this dialog is extra.
  function offerSaveToStorage(file) {
    if (!file) return;
    var sizeKb = file.size ? (file.size < 1048576 ? Math.max(1, Math.round(file.size / 1024)) + ' KB'
                                                   : (file.size / 1048576).toFixed(1) + ' MB') : '';
    var nm = (file.name || 'document');

    function doSave(user, folder) {
      user = (user || state.currentUser).trim() || state.currentUser;
      folder = (folder || '').trim().replace(/^\/+|\/+$/g, '');
      if (user !== state.currentUser) setCurrentUser(user);
      var storedName = folder ? folder + '/' + file.name : file.name;
      status('Saving ' + file.name + ' to file storage…');
      fetch(fleetBase('file-storage') + '/v1/files?name=' + encodeURIComponent(storedName), {
        method: 'POST', headers: { 'X-User': user, 'Content-Type': file.type || 'application/octet-stream' }, body: file })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (res.ok && res.j.id) {
            notify('Saved to file storage: ' + (res.j.name || storedName), 'success');
            state.storageOrigin = { user: user, name: res.j.name || storedName, download_url: res.j.download_url || ('/v1/files/' + res.j.id) };
            _refreshFiles();   // reflect the new file in the Files tab
          } else {
            notify('Save to file storage failed (' + (res.j.error || '') + ')', 'error');
          }
        })
        .catch(function () { status('file storage unreachable (is file-storage deployed?).'); });
    }

    // Use AppUI's dialog component (themed, focus/Esc/overlay handled) rather
    // than a hand-rolled modal. form() gives us the user + folder fields.
    if (window.AppUIDialog && AppUIDialog.form) {
      AppUIDialog.form({
        title: 'Save to file storage?',
        width: '420px',
        submitLabel: 'Save to file storage',
        fields: [
          { name: 'user', type: 'text', label: 'Save as user id', default: state.currentUser },
          { name: 'folder', type: 'text', label: 'Folder (optional)', placeholder: 'e.g. shared-docs' }
        ],
        onSubmit: function (v) { doSave(v.user, v.folder); }
      });
      // Add a one-line context note at the top of the dialog content.
      try {
        var content = document.querySelector('.ui-dialog-overlay:last-child .ui-dialog-content');
        if (content) {
          var p = document.createElement('p');
          p.style.cssText = 'margin:0 0 10px;color:var(--text-muted);font-size:12px';
          p.innerHTML = 'Keep <b>' + nm.replace(/[<>&]/g, '') + '</b>' + (sizeKb ? ' (' + sizeKb + ')' : '') +
            ' in the fleet file storage — no OneDrive needed.';
          content.insertBefore(p, content.firstChild);
        }
      } catch (e) { /* note is cosmetic */ }
      return;
    }
    // Fallback: a plain prompt for the user id, default folder none.
    var u = window.prompt('Save "' + nm + '" to file storage as user id:', state.currentUser);
    if (u != null) doSave(u, '');
  }
export { _primeFleetBases, fleetBase, offerSaveToStorage };

