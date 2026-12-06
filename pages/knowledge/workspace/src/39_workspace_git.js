  // Git UI is optional: keep its implementation outside the startup closure.
  var _gitDialogsFeature;
  function _loadGitDialogs() {
    if (!_gitDialogsFeature) _gitDialogsFeature = AppUILazyFeature.create({
      src: "git-dialogs.js?v=1",
      initialize: function (module) {
        return module.createGitDialogs({
          esc: esc, status: status, jpost: jpost,
          _dlgOpen: typeof _dlgOpen === "function" ? _dlgOpen : undefined,
          _ctxMenu: typeof _ctxMenu === "function" ? _ctxMenu : undefined,
          refreshTrees: function () {
            try { state._wsFeShape = null; if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
            try { if (typeof _wfHost !== "undefined" && _wfHost) { state._wfShape = null; renderWorkspaceFolder(_wfHost); } } catch (e) {}
          }
        });
      }
    });
    return _gitDialogsFeature.load();
  }
  function _callGitDialog(name, args) {
    return _loadGitDialogs().then(function (dialogs) {
      return dialogs[name].apply(null, args);
    }).catch(function (error) { status("Git UI failed to load: " + error.message); });
  }
  function gitBranchDialog() { return _callGitDialog("gitBranchDialog", arguments); }
  window.gitBranchDialog = gitBranchDialog;
  function gitHistoryDialog() { return _callGitDialog("gitHistoryDialog", arguments); }
  window.gitHistoryDialog = gitHistoryDialog;
  function _gitDoCheckout() { return _callGitDialog("_gitDoCheckout", arguments); }
  function _gitFetchPull() { return _callGitDialog("_gitFetchPull", arguments); }
  window._gitFetchPull = _gitFetchPull;
  function _gitDeleteBranch() { return _callGitDialog("_gitDeleteBranch", arguments); }
  window._gitDeleteBranch = _gitDeleteBranch;
  function _gitRenameBranch() { return _callGitDialog("_gitRenameBranch", arguments); }
  window._gitRenameBranch = _gitRenameBranch;
  function _gitDiffFile() { return _callGitDialog("_gitDiffFile", arguments); }
  window._gitDiffFile = _gitDiffFile;
