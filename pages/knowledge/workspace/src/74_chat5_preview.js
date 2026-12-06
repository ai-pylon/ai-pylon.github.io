  // The Settings menu and preview header load their UI only when opened.
  var _previewSettingsFeature;
  function _callPreviewSettings(name, args) {
    if (!_previewSettingsFeature) _previewSettingsFeature = AppUILazyFeature.create({
      src: "preview-settings.js?v=1",
      initialize: function (module) {
        return module.createPreviewSettings({
          esc: esc,
          status: status,
          state: state,
          BASE: BASE,
          _rendererDefaults: _rendererDefaults,
          _rendererDefault: _rendererDefault,
          _applicablePreviewers: _applicablePreviewers,
          _defaultPreviewer: _defaultPreviewer,
          _previewerOpts: _previewerOpts,
          _urlBool: _urlBool,
          _urlTemplate: _urlTemplate,
          _credAlwaysConfirm: _credAlwaysConfirm,
          _netrcIdentityPref: _netrcIdentityPref,
          commonHidden: commonHidden,
          guestHidden: guestHidden,
          _setRendererDefault: _setRendererDefault,
          _setPreviewerOpt: _setPreviewerOpt,
          _rememberPreviewer: _rememberPreviewer,
          previewFile: previewFile,
          _setCredAlwaysConfirm: _setCredAlwaysConfirm,
          _setNetrcIdentityPref: _setNetrcIdentityPref,
          renderWorkspace: renderWorkspace,
          _ls: _ls,
          _dlgOpen: typeof _dlgOpen === "function" ? _dlgOpen : undefined,
          previewers: function () { return PREVIEWER_PLUGINS; },
          labels: function () { return _PREVIEWER_LABELS; }
        });
      }
    });
    return _previewSettingsFeature.call(name, args).catch(function (error) {
      status("Preview settings failed: " + error.message);
    });
  }
  function renderersDialog() { return _callPreviewSettings("renderersDialog", arguments); }
