  // Backup / restore pod state ⇄ the remote host, with a PREVIEW first: fetch the list of
  // files that WOULD be affected (?preview=1, no transfer), show them in a
  // confirm dialog, and only run the real op on confirm. kind = "backup"|"restore".
  // Administrative maintenance UI is loaded only when explicitly opened.
  var _maintenanceFeature;
  function _callMaintenanceDialog(name, args) {
    if (!_maintenanceFeature) _maintenanceFeature = AppUILazyFeature.create({
      src: "maintenance-dialogs.js?v=1",
      initialize: function (module) {
        return module.createMaintenanceDialogs({ esc: esc, status: status,
          jget: jget, jpost: jpost, state: state, signInDialog: signInDialog });
      }
    });
    return _maintenanceFeature.call(name, args).catch(function (error) {
      status("Maintenance dialog failed: " + error.message);
    });
  }
  function backupRestoreDialog() { return _callMaintenanceDialog("backupRestoreDialog", arguments); }
  function amBackupDialog() { return _callMaintenanceDialog("amBackupDialog", arguments); }
  function syncDialog() {
    // Preserve the direct sign-in action and avoid loading UI while disconnected.
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    if (!(state.vfs && state.user && state.user !== "guest")) {
      status("Connect to your remote first — sync needs the SSH session.");
      signInDialog(); return;
    }
    return _callMaintenanceDialog("syncDialog", arguments);
  }
  // Settings ▸ Renderers — configure the previewer PLUGIN SYSTEM: see every
  // registered renderer and set the DEFAULT renderer per file type (persisted
  // in localStorage; _previewerFor honors it). "(plugin default)" clears the
  // override. A per-file dropdown in the content header still overrides for that
