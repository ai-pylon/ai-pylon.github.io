  // ===== UNIFIED Credentials dialog (LAZY) =================================
  // The full dialog bodies (accounts / shared-master / per-site / remote ~/.netrc
  // + the wiki-cred saver, ~611 lines) were moved to credentials-src/*.js and are
  // loaded ON FIRST OPEN via AppUILazyFeature (WORKSPACE_APP_TODO #12 code-split)
  // so they never parse at page load. These thin entry stubs stay eager so the
  // menu/health/shell call sites (all guarded with `typeof … === "function"`)
  // keep working. All closure helpers the bodies need are injected into the
  // feature factory (createCredentialsDialogs) — see credentials-src/00_factory.js.
  // Bump the feature URL version (credentials-dialogs.js?v=N) when the output
  // changes (per page/AGENTS.md).
  var _credentialsFeature;
  function _credsFeature() {
    if (!_credentialsFeature) _credentialsFeature = AppUILazyFeature.create({
      src: "credentials-dialogs.js?v=2",
      initialize: function (module) {
        return module.createCredentialsDialogs({
          status: status, jget: jget, jpost: jpost, state: state, esc: esc,
          _ls: _ls, _dlgOpen: _dlgOpen, _workspaceReady: _workspaceReady,
          _renderSiteSection: _renderSiteSection,
          _refreshAccountConsumers: (typeof _refreshAccountConsumers === "function" ? _refreshAccountConsumers : function () {}),
          _credAlwaysConfirm: _credAlwaysConfirm,
          _setCredAlwaysConfirm: _setCredAlwaysConfirm,
          _netrcIdentityPref: _netrcIdentityPref,
          _setNetrcIdentityPref: _setNetrcIdentityPref
        });
      }
    });
    return _credentialsFeature;
  }

  function credentialsDialog(section, presetName) {
    return _credsFeature().call("credentialsDialog", [section, presetName])
      .catch(function (e) { status("Credentials UI failed to load: " + (e && e.message)); });
  }
  function netrcDialog() {
    return _credsFeature().call("netrcDialog", [])
      .catch(function (e) { status("Credentials UI failed to load: " + (e && e.message)); });
  }
  function saveWikiCredDialog(wikiHost, onSaved) {
    return _credsFeature().call("saveWikiCredDialog", [wikiHost, onSaved])
      .catch(function (e) { status("Credentials UI failed to load: " + (e && e.message)); });
  }
