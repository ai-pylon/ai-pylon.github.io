// source-links-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split, slice 2).
// The "add a linked source" dialogs: addInstanceDialog (another remote-ws pod),
// addGerritLinkDialog (pin a Gerrit project as a virtual folder), and
// addGitlabLinkDialog (pin a GitLab repo). Previously eager in
// src/52_source_links.js (267 lines) — now loaded ON FIRST OPEN via
// AppUILazyFeature so it never parses at page load. Thin entry stubs stay in
// src/52_source_links.js. Built from source-links-src/*.js (page_assets, minified).
//
// Deps injected here (the single-IIFE scope doesn't cross the module boundary):
//   state/status/jget/esc/_ls (core) + the link-store singletons
//   _browseLinks/_gitlabLinks/_glProjects/_accounts (09_, stable var X=(function(){})())
//   + _folderPicker (44_) + _refreshTreesAfterMount (02_) + the render fns
//   renderWorkspace (37_) / renderWorkspaceFolder (15_) + credentialsDialog (67_,
//   itself a lazy stub). _wfHost is READ-only here so it comes via a getter
//   wfHost() over the eager closure var; the WRITE-shared workspace state it
//   touches (state._wfShape / state._wsFeShape / state._wsHost / state.instances
//   / state._cwd) is on the shared `state` object (the #12 _wf*->state promotion
//   is what made this group extractable). AppUIDialog/window/document are globals.
export function createSourceLinksDialogs(deps) {
  var state = deps.state, status = deps.status, jget = deps.jget, jpost = deps.jpost, esc = deps.esc,
      _ls = deps._ls, _folderPicker = deps._folderPicker,
      _refreshTreesAfterMount = deps._refreshTreesAfterMount,
      _browseLinks = deps._browseLinks, _gitlabLinks = deps._gitlabLinks,
      _glProjects = deps._glProjects, _accounts = deps._accounts,
      renderWorkspace = deps.renderWorkspace, renderWorkspaceFolder = deps.renderWorkspaceFolder,
      credentialsDialog = deps.credentialsDialog,
      wfHost = deps.wfHost;   // getter: returns the live _wfHost
