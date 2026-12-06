  // ===== Source pickers (download / outlook / mount) (LAZY) ===============
  // downloadFilePicker / outlookMessagePicker / mountLocationPicker (+ the
  // _mountSshAccountDialog helper, ~300 lines) were moved to
  // source-pickers-src/*.js and load ON FIRST OPEN via AppUILazyFeature
  // (WORKSPACE_APP_TODO #12 code-split, slice 3) so they never parse at page
  // load. These thin stubs stay eager so the menu/health call sites (all guarded
  // with `typeof … === "function"`) keep working. All closure deps are injected
  // into createSourcePickersDialogs — see source-pickers-src/00_factory.js. The
  // chained dialog openers (codeServicePicker/addSourceDialog/mountDialog/the
  // slice-2 add*LinkDialog stubs/etc.) are injected by reference; write-shared
  // workspace state is on `state` (the #12 _wf*->state promotion). Bump the
  // feature URL (source-pickers-dialogs.js?v=N) when the output changes.
  var _sourcePickersFeature;
  function _sourcePickersFeat() {
    if (!_sourcePickersFeature) _sourcePickersFeature = AppUILazyFeature.create({
      src: "source-pickers-dialogs.js?v=1",
      initialize: function (module) {
        var _ref = function (f) { return (typeof f === "function") ? f : function () {}; };
        return module.createSourcePickersDialogs({
          state: state, status: status, jget: jget, jpost: jpost, esc: esc,
          _dlgOpen: _dlgOpen, _workspaceReady: _workspaceReady,
          _choicePicker: _ref(typeof _choicePicker !== "undefined" ? _choicePicker : undefined),
          codeServicePicker: _ref(typeof codeServicePicker !== "undefined" ? codeServicePicker : undefined),
          ssoServicePicker: _ref(typeof ssoServicePicker !== "undefined" ? ssoServicePicker : undefined),
          addSourceDialog: _ref(typeof addSourceDialog !== "undefined" ? addSourceDialog : undefined),
          mountDialog: _ref(typeof mountDialog !== "undefined" ? mountDialog : undefined),
          addGitlabLinkDialog: _ref(typeof addGitlabLinkDialog !== "undefined" ? addGitlabLinkDialog : undefined),
          addGerritLinkDialog: _ref(typeof addGerritLinkDialog !== "undefined" ? addGerritLinkDialog : undefined),
          addInstanceDialog: _ref(typeof addInstanceDialog !== "undefined" ? addInstanceDialog : undefined),
          wsFolderOptions: (typeof wsFolderOptions !== "undefined" ? wsFolderOptions : null),
          refreshSources: (typeof refreshSources !== "undefined" ? refreshSources : null),
          _folderPicker: (typeof _folderPicker === "function" ? _folderPicker : null),
          _remotePathPicker: (typeof _remotePathPicker === "function" ? _remotePathPicker : null),
          _accounts: _accounts,
          _refreshTreesAfterMount: _refreshTreesAfterMount
        });
      }
    });
    return _sourcePickersFeature;
  }

  function downloadFilePicker() {
    return _sourcePickersFeat().call("downloadFilePicker", [])
      .catch(function (e) { status("Source picker failed to load: " + (e && e.message)); });
  }
  function outlookMessagePicker() {
    return _sourcePickersFeat().call("outlookMessagePicker", [])
      .catch(function (e) { status("Source picker failed to load: " + (e && e.message)); });
  }
  function mountLocationPicker() {
    return _sourcePickersFeat().call("mountLocationPicker", [])
      .catch(function (e) { status("Source picker failed to load: " + (e && e.message)); });
  }
