  var _healthFeature;
  function renderHealth(host) {
    if (!_healthFeature) _healthFeature = AppUILazyFeature.create({
      src: "health.js?v=1",
      initialize: function (module) {
        return module.createHealth({state, esc, status, jget, workspaceRoot, workspaceSwitcherDialog, downloadFilePicker, mountLocationPicker, credentialsDialog, netrcDialog, renderersDialog, _previewerManagerDialog, manageSourcesDialog, mcpDialog});
      }
    });
    host.textContent = "Loading configuration?";
    return _healthFeature.load().then(function (feature) {
      if (host.isConnected) feature.renderHealth(host);
    }).catch(function (error) { if (host.isConnected) host.textContent = "Configuration failed: " + error.message; });
  }
