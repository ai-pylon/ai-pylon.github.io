// source-pickers-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split, slice 3).
// The "pick a source to download / mount" dialogs: downloadFilePicker (choose a
// fetch source), outlookMessagePicker (search+copy a local Outlook message), and
// mountLocationPicker (+ its _mountSshAccountDialog helper — mount a live source
// as a virtual folder). Previously eager in src/51_source_pickers.js (~300 lines)
// — now loaded ON FIRST OPEN via AppUILazyFeature. Thin entry stubs stay in
// src/51_source_pickers.js. Built from source-pickers-src/*.js (page_assets, minified).
//
// All closure deps are injected (the single-IIFE scope doesn't cross the module
// boundary): core state/status/jget/jpost/esc + _dlgOpen/_workspaceReady; the
// cross-group dialog openers it chains to (_choicePicker[50_], codeServicePicker/
// ssoServicePicker[43_], addSourceDialog[54_], mountDialog[50_], the slice-2 lazy
// stubs addGitlabLinkDialog/addGerritLinkDialog/addInstanceDialog[52_],
// wsFolderOptions/refreshSources[39_], _folderPicker/_remotePathPicker[44_],
// _accounts[09_], _refreshTreesAfterMount[02_]). The write-shared workspace state
// it touches (state._wfCwd / state._lastAddFolder / state._wsFe / state.shell) is
// on the shared `state` obj (the #12 _wf*->state promotion). AppUIDialog/window/
// document/setTimeout/Promise are globals.
export function createSourcePickersDialogs(deps) {
  var state = deps.state, status = deps.status, jget = deps.jget, jpost = deps.jpost, esc = deps.esc,
      _dlgOpen = deps._dlgOpen, _workspaceReady = deps._workspaceReady,
      _choicePicker = deps._choicePicker, codeServicePicker = deps.codeServicePicker,
      ssoServicePicker = deps.ssoServicePicker, addSourceDialog = deps.addSourceDialog,
      mountDialog = deps.mountDialog, addGitlabLinkDialog = deps.addGitlabLinkDialog,
      addGerritLinkDialog = deps.addGerritLinkDialog, addInstanceDialog = deps.addInstanceDialog,
      wsFolderOptions = deps.wsFolderOptions, refreshSources = deps.refreshSources,
      _folderPicker = deps._folderPicker, _remotePathPicker = deps._remotePathPicker,
      _accounts = deps._accounts, _refreshTreesAfterMount = deps._refreshTreesAfterMount;
