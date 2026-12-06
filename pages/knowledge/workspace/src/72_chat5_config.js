  // 🔧 Agent dialog (the chat bar's host action): the Workspace kiro session + vendor LLM sign-in.
  function infoDialog() {
    if (!(window.AppUIDialog && AppUIDialog.show)) return;
    var box = document.createElement("div");
    box.innerHTML = '<div class="ws-hint">Loading…</div>';
    AppUIDialog.show({ title: "Agent", width: "520px", body: box,
      buttons: [{ text: "Refresh", action: function () { fillInfo(box); } }, { text: "Close" }] });
    fillInfo(box);
  }
  // The user's backend preference (persisted): kiro ("kiro-acp", the default) or the ALTERNATE chat backend an
  // app pack's page module registers (WorkspaceExt.chatBackend: {id, label, hint, status(), login(cb), logout()}).
  function currentModel() {
    try { return _ls.get("model") || "kiro-acp"; } catch (e) { return "kiro-acp"; }
  }
  // The chat's INITIAL backend: a guest (not connected) gets the alternate backend (when one is registered) UNLESS
  // the kiro executor runs LOCALLY (local_acp / in-process kiro-cli) - in local mode there's no remote to sign in
  // to. A connected user gets what they picked. "kiro" maps to the ai/llm_server 'ws-kiro' backend (this user's
  // Workspace kiro session).
  function _altBackend() { try { return (window.WorkspaceExt && window.WorkspaceExt.chatBackend) || null; } catch (e) { return null; } }
  function localKiroReady() { return !!state.localKiro; }
  function activeBackend() {
    var signedIn = !!(state.user && state.user !== "guest" && state.vfs);
    var alt = _altBackend();
    if (alt && currentModel() === alt.id) return alt.id;
    if (signedIn || !alt) return "kiro";
    return localKiroReady() ? "kiro" : alt.id;
  }
  function backendLabel() { var alt = _altBackend(); return (alt && activeBackend() === alt.id) ? (alt.label || alt.id) : "kiro"; }
  // Visibility of the pod-local scope roots in the Workspace tree (View menu
  // toggles). Page-scoped so BOTH renderWorkspace and the menu callbacks see them.
  function commonHidden() { try { return _ls.get("hideCommon") === "1"; } catch (e) { return false; } }
  function guestHidden() { try { return _ls.get("hideGuest") === "1"; } catch (e) { return false; } }
  function fillInfo(box) {
    // Ensure we KNOW whether a local kiro executor is available before deciding the "kiro needs a remote
    // connection" message - the dialog can open before the chat-render probe populated state.localKiro.
    if (state.localKiro === undefined) {
      box.innerHTML = '<div class="ws-hint">Loading…</div>';
      _vfsStatusCached().then(function (r) {
        var d = (r && r.j) || {};
        state.localKiro = (typeof d.local_kiro === "boolean") ? d.local_kiro : false;
        if (d.self_fs) state.selfFs = d.self_fs;
        if (d.self_endpoint && !state.selfEndpoint) { state.selfEndpoint = String(d.self_endpoint); state.selfHost = String(d.self_endpoint).replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase(); }
      }).catch(function () { state.localKiro = false; })
        .then(function () { _fillInfoRender(box); });
      return;
    }
    _fillInfoRender(box);
  }
