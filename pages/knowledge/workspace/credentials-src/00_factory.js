// credentials-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split).
// The unified Accounts & Credentials dialog (accounts / shared-master / per-site
// / remote ~/.netrc) + the wiki-credential saver. Previously eager in
// src/67_credentials*.js (611 lines) — now loaded ON FIRST OPEN via
// AppUILazyFeature so it never parses at page load. The thin entry stubs stay in
// src/67_credentials.js. Built from credentials-src/*.js (page_assets, minified).
//
// All closure helpers the bodies need are INJECTED here (the single-IIFE scope
// doesn't cross the module boundary): status/jget/jpost/state/esc/_ls/_dlgOpen/
// _workspaceReady, the cross-group _renderSiteSection (src/53_), the accounts
// refresh _refreshAccountConsumers (src/09_), and the netrc-pref getters/setters
// (src/39_). AppUIDialog/AppUITabbedDialog/AppUITabs/AppUI/fetch/document are
// true runtime globals (not injected).
export function createCredentialsDialogs(deps) {
  var status = deps.status, jget = deps.jget, jpost = deps.jpost, state = deps.state,
      esc = deps.esc, _ls = deps._ls, _dlgOpen = deps._dlgOpen,
      _workspaceReady = deps._workspaceReady, _renderSiteSection = deps._renderSiteSection,
      _refreshAccountConsumers = deps._refreshAccountConsumers,
      _credAlwaysConfirm = deps._credAlwaysConfirm,
      _setCredAlwaysConfirm = deps._setCredAlwaysConfirm,
      _netrcIdentityPref = deps._netrcIdentityPref,
      _setNetrcIdentityPref = deps._setNetrcIdentityPref;
