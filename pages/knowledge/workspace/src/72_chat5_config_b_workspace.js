  function changeWorkspaceDialog() {
    if (!(window.AppUIDialog && AppUIDialog.prompt)) { status("dialog unavailable"); return; }
    AppUIDialog.prompt("Workspace path (where kiro saves; blank = default ~/remote-ws)",
      state.workspacePath || "", function (p) {
        if (p == null) return;
        state.workspacePath = p.trim();
        jpost("/v1/ws/set-workspace", { path: state.workspacePath }).then(function () {
          status("workspace set to " + (state.workspacePath || "(default ~/remote-ws)"));
          // Re-render the Workspace tree so its root reflects the new path
          // immediately (the Workspace root backend is anchored on this path).
          state._wsFeShape = null;
          if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          // The kiro agent's cwd only changes on its next (re)start — offer it.
          if (window.AppUIDialog && AppUIDialog.confirm) {
            AppUIDialog.confirm("Restart the kiro agent now so it uses the new workspace as its save directory?",
              function () { jpost("/v1/ws/restart", {}).then(function () { status("agent restarted — new workspace active"); }); },
              { okLabel: "Restart", cancelLabel: "Later" });
          }
        });
      });
  }
