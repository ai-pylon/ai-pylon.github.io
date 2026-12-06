  // ===== Add-a-linked-source dialogs (LAZY) ================================
  // addInstanceDialog / addGerritLinkDialog / addGitlabLinkDialog (267 lines)
  // were moved to source-links-src/*.js and load ON FIRST OPEN via
  // AppUILazyFeature (WORKSPACE_APP_TODO #12 code-split, slice 2) so they never
  // parse at page load. These thin stubs stay eager so the menu/picker call
  // sites (all guarded with `typeof … === "function"`) keep working. All closure
  // deps are injected into createSourceLinksDialogs — see
  // source-links-src/00_factory.js. _wfHost is passed as a live getter (read-only
  // in these dialogs); the write-shared workspace state is on `state` (the #12
  // _wf*->state promotion made this group extractable). Bump the feature URL
  // (source-links-dialogs.js?v=N) when the output changes.
  var _sourceLinksFeature;
  function _sourceLinksFeat() {
    if (!_sourceLinksFeature) _sourceLinksFeature = AppUILazyFeature.create({
      src: "source-links-dialogs.js?v=1",
      initialize: function (module) {
        return module.createSourceLinksDialogs({
          state: state, status: status, jget: jget, jpost: jpost, esc: esc, _ls: _ls,
          _folderPicker: (typeof _folderPicker === "function" ? _folderPicker : null),
          _refreshTreesAfterMount: _refreshTreesAfterMount,
          _browseLinks: _browseLinks, _gitlabLinks: _gitlabLinks,
          _glProjects: _glProjects, _accounts: _accounts,
          renderWorkspace: renderWorkspace, renderWorkspaceFolder: renderWorkspaceFolder,
          credentialsDialog: (typeof credentialsDialog === "function" ? credentialsDialog : function () {}),
          wfHost: function () { return (typeof _wfHost !== "undefined") ? _wfHost : null; }
        });
      }
    });
    return _sourceLinksFeature;
  }

  function addInstanceDialog() {
    return _sourceLinksFeat().call("addInstanceDialog", [])
      .catch(function (e) { status("Add-source UI failed to load: " + (e && e.message)); });
  }
  function addGerritLinkDialog(presetDest, presetHost) {
    return _sourceLinksFeat().call("addGerritLinkDialog", [presetDest, presetHost])
      .catch(function (e) { status("Add-source UI failed to load: " + (e && e.message)); });
  }
  function addGitlabLinkDialog(dlgOpts) {
    return _sourceLinksFeat().call("addGitlabLinkDialog", [dlgOpts])
      .catch(function (e) { status("Add-source UI failed to load: " + (e && e.message)); });
  }
