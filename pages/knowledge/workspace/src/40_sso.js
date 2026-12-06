  // ---------- Interactive SSO enrollment viewer (remote browser, no VNC) -----
  // Services whose fetch needs a Microsoft/Entra SSO session that can't complete
  // headlessly. The user signs in ONCE through this live-screenshot viewer (the
  // real login page, streamed from a headless Chrome on the remote host via
  // CDP); the enrolled profile is then reused headlessly. {start_url, profile,
  // sentinel cookie}. No VNC, no pod browser, no stored password.
  // Built-in: the generic Microsoft 365 services. A site's own services (its SharePoint tenant, intranet tools,
  // trackers) come from the server's plugin manifest (`sources`, kind "sso").
  var _SSO_SEED = {
    outlook:    { label: "Outlook Web", start_url: "https://outlook.office.com/mail/", profile: "outlook-web", sentinel: "",
                  action: { label: "Recent mail", op: "outlook_messages", needsInput: false } },
    graph:      { label: "M365 Graph", start_url: "https://developer.microsoft.com/graph/graph-explorer", profile: "m365", sentinel: "",
                  action: { label: "Graph GET (/me, /me/messages…)", op: "fetch", placeholder: "me  — Graph v1.0 path", needsInput: true, defaultResource: "me" } }
  };
  // Remembered WORK EMAIL for Entra/Glean autofill (the netrc login is often a
  // short username, not the full email). Stored locally; prompt once if missing.
  function _workEmail(promptIfMissing) {
    var e = "";
    try { e = _ls.get("workEmail") || ""; } catch (x) {}
    if (!e && promptIfMissing) {
      try {
        e = (window.prompt("Your work email (for sign-in autofill, e.g. name@example.com):", "") || "").trim();
        if (e) _ls.set("workEmail", e);
      } catch (x) {}
    }
    return e;
  }

  // Optional remote sign-in viewer: source descriptors stay eager for menus.
  var _ssoDialogsFeature;
  function ssoLoginDialog(serviceId, onEnrolled) {
    if (!_ssoSvc(serviceId)) { status("unknown SSO service: " + serviceId); return; }
    if (!_workspaceReady()) { status("workspace not available"); return; }
    if (!window.AppUIDialog) { status("dialog unavailable"); return; }
    if (!_ssoDialogsFeature) _ssoDialogsFeature = AppUILazyFeature.create({
      src: "sso-dialogs.js?v=1",
      initialize: function (module) {
        return module.createSsoDialogs({
          _ssoSvc: _ssoSvc, _workspaceReady: _workspaceReady, status: status,
          _dlgOpen: _dlgOpen, jpost: jpost, jget: jget, BASE: BASE, _workEmail: _workEmail
        });
      }
    });
    return _ssoDialogsFeature.call("ssoLoginDialog", [serviceId, onEnrolled])
      .catch(function (error) { status("Sign-in UI failed to load: " + error.message); });
  }

  // Code & Trackers: query id/pw (or domain-SSO) services on the remote with the
  // CONNECTED AD login — no PAT/token, nothing stored. Reuses /v1/ws/code/fetch.
