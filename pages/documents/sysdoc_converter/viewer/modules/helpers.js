import { state } from './state.js';
import { _refreshFiles } from "./files.js";
import { updateStatusBar } from "./navigation.js";
import { updateUserIndicator } from "./shell-controls.js";

const el = id => document.getElementById(id);
  

  // Shared fleet account control: load account.js for the shared store + rich
  // dialog (change + fleet links). The viewer renders its OWN account button
  // (#user-indicator) in the menubar, so opt out of account.js's auto-mounted
  // button to avoid a duplicate; its dialog + store are still used.
  // The shared account control is loaded by shell.js and auto-mounts its button
  // into the menubar for every surface (live/markdown/viewer) — this surface no
  // longer renders its own, for a consistent fleet-wide control.
  // Converge when the account changes elsewhere (another app / tab).
  window.addEventListener('appui:account-change', function (e) {
    try {
      var u = e && e.detail && e.detail.user;
      if (u && typeof setCurrentUser === 'function' && u !== state.currentUser) setCurrentUser(u);
    } catch (_e) { /* ignore */ }
  });

  // Fleet user identity (default 'alice'): ?user= query, else localStorage,
  // else 'alice'. Drives the file_storage Files listing + save-to-storage.
  // Shared across the fleet via the canonical 'appui.account.user' key (same
  // origin → shared localStorage), with the legacy 'sysdoc_fs_user' as a mirror.
  
  function setCurrentUser(u) {
    state.currentUser = (u || '').trim() || 'alice';
    try {
      if (window.localStorage) {
        localStorage.setItem('appui.account.user', state.currentUser);  // shared canonical
        localStorage.setItem('sysdoc_fs_user', state.currentUser);       // legacy mirror
      }
    } catch (e) {}
    if (window.AppUIAccount && AppUIAccount.user() !== state.currentUser) { try { AppUIAccount.setUser(state.currentUser); } catch (e) {} }
    updateUserIndicator();
    _refreshFiles();   // re-list file_storage files for the new user
  }

     // last transient status message (for the status bar)
     // 'scroll' | 'single' | 'split' — reading layout
          // slides shown per page in split view (2/3/4)
  
  // Assign the current download object-URL, REVOKING the previous one first so
  // blob URLs don't accumulate (leak) across a long session of opens/converts.
  // Accepts a Blob (creates the URL) or a string URL. Returns the url.
  function _setDownloadUrl(blobOrUrl) {
    if (state.downloadUrl && state.downloadUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(state.downloadUrl); } catch (e) { /* best-effort */ }
    }
    state.downloadUrl = (typeof blobOrUrl === 'string') ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    return state.downloadUrl;
  }
  // Provenance for reporting: where the open doc REALLY came from.
  // storageOrigin: set when the doc was opened FROM / saved TO file_storage —
  //   { user, name, download_url }. Null when the doc is only an ephemeral
  //   converter upload (/tmp). lastOpenedFile: the raw File (if opened by
  //   upload/drag) so we can save it to file_storage on consent when reporting.
  
  // Consent-gated debug upload: remember the last converted artifact so the
  // user can (opt-in) forward exactly that one file to Power Automate.
  
  
  
  
     // most recent /v1/conversion/capabilities response
  // The most recent successful conversion's artifact, so a saved ZIP bundle can
  // capture the ACTUAL chosen format (pdf/pptx/md/md-marp/png/txt/html), not just
  // the HTML preview. {view, format, ext, url, text|null}. text is set for the
  // text formats we already fetched (html/md/txt); binary artifacts (pdf/pptx/png)
  // are fetched from `url` on demand when the bundle is built.
  
  const message = value => typeof value === 'string' ? value : value?.message || JSON.stringify(value);

  function status(text) { state.statusText = text; const s = el('status-inline'); if (s) s.textContent = text; updateStatusBar(); }
  // Status bar + a toast, for meaningful one-off outcomes (open/convert/save/
  // error) — consistent with the live + markdown surfaces. Routine progress
  // messages stay on status() only, to avoid toast spam.
  function notify(text, type) { status(text); if (window.AppUINotifications) AppUINotifications.show(text, type || 'info'); }

  // Switch the left sidebar to the "Files" tab. Portable across the AppForge
  // appui-shim (shell.activateLeftTab) and the ai-pylon AppUI shell (click the
  // rendered tab button by its label) — either mechanism, whichever exists.
  function activateLeftTab(id, label) {
    if (state.shell && typeof state.shell.activateLeftTab === 'function' && state.shell.activateLeftTab(id)) return true;
    const left = document.getElementById('app-left');
    const btn = left && [...left.querySelectorAll('.ai-app-sidebar-tab, .ai-tab, [role="tab"], button')]
      .find(b => (b.dataset && b.dataset.tabId === id) || (b.textContent || '').trim() === label);
    if (btn) { btn.click(); return true; }
    return false;
  }
  function activateFilesTab() { activateLeftTab('files', 'Files'); }
  function activateSlidesTab() { activateLeftTab('slides', 'Slides'); }
  function activateOutlineTab() { activateLeftTab('outline', 'Outline'); }
  // Switch the right sidebar to a tab (Details / Notes / Comments).
  function activateRightTab(id, label) {
    if (state.shell && typeof state.shell.activateRightTab === 'function' && state.shell.activateRightTab(id)) return true;
    const right = document.getElementById('app-right');
    const btn = right && [...right.querySelectorAll('.ai-app-sidebar-tab, .ai-tab, [role="tab"], button')]
      .find(b => (b.dataset && b.dataset.tabId === id) || (b.textContent || '').trim() === label);
    if (btn) { btn.click(); return true; }
    return false;
  }
  // Announce a short message to the visually-hidden live region for screen
  // readers (used by navigation + annotation-jump commands).
  function announce(msg) {
    const live = el('sr-live');
    if (live) live.textContent = msg || '';
  }
  function showProgress(current, total) {
    const bar = el('progress');
    if (!bar) return;
    if (!total) { bar.hidden = true; bar.removeAttribute('value'); return; }
    bar.hidden = false; bar.max = total; bar.value = current;
  }
  function hideProgress() { const bar = el('progress'); if (bar) { bar.hidden = true; bar.value = 0; } }
  // Track conversion state for menu item enable/disable (no toolbar buttons now).
  
  
  function busy(value) { state.converting = !!value; }
  async function json(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(message(data.error || `HTTP ${response.status}`));
    return data;
  }
  function artifact(name) { return `${state.base}${state.job.artifacts_url}${name.split('/').map(encodeURIComponent).join('/')}`; }

  // --- Consent-gated file share (Power Automate -> OneDrive), via Help menu -
  // The converted artifact can be shared to the user's OneDrive for debugging.
  // It is opt-in per action through a modal dialog (unchecked consent box +
  // destination disclosure); nothing is sent unless the user confirms. The
  // flow URL is a server-side secret (env), never in the page.
  function refreshDebugUpload() {
    // No inline panel any more; availability is reflected by the Help menu item
    // (see shareFileAvailable()). Kept as a hook called after each conversion.
  }
  function shareFileAvailable() { return !!state.lastUploadArtifact; }
export { el, setCurrentUser, _setDownloadUrl, message, status, notify, activateSlidesTab, activateOutlineTab, activateRightTab, announce, showProgress, hideProgress, busy, json, artifact, refreshDebugUpload };

