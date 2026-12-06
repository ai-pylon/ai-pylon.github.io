// 3GPP page entry. Shared state and feature declarations load first; see messages/README.md.
// ================================================================== mount ==
window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "knowledge-3gpp-message",
    title: "3GPP Messages & IEs",
    leftSidebar: { width: 380, tabs: [
      { id: "tree", label: "Protocol specs", active: true, render: renderTree },
      { id: "nrm", label: "NRM (28-series)", render: renderNrmTree },
    ]},
    content: { top: topShell, body: contentShell },
    rightSidebar: { width: 360, tabs: [
      { id: "m3-fed", label: "🔎 Federated IEs", closable: true,
        render: function (host) { renderFedSearch(host); } },
      { id: "m3-ai", label: "🤖 Assistant", closable: true,
        render: function (host) {
          host.textContent = "Loading assistant…";
          if (!(window.AppUIAssets && window.AppUIAssets.load)) return;
          window.AppUIAssets.load("feedback", "aiSidebar").then(function () {
            if (!(window.AppUIChatPanel && window.AppUIChatPanel.mountProfile)) {
              host.textContent = "Assistant unavailable."; return;
            }
            host.textContent = "";
            // Context-aware starter chips: when an NRM IOC is open (e.g.
            // RRMPolicyRatio via ?nrm=), offer one-tap questions ABOUT it, so the
            // user doesn't have to phrase "what is this". Falls back to the
            // profile's generic example_prompts when nothing is open.
            var starters;
            if (_curNrm && _curNrm.name) {
              var n = _curNrm.name;
              starters = [
                "Explain the " + n + " IOC: what is it for?",
                "List " + n + "'s attributes with their types and which are mandatory/key.",
                "What contains " + n + " and what does it contain (containment)?",
                "How does " + n + " relate to RRM policy / slicing?",
              ];
            }
            window.AppUIChatPanel.mountProfile(host, "knowledge/3gpp_message.assistant", {
              examplePrompts: starters,
              context: function () {
                var lines = [];
                // the NRM IOC the user is viewing (the ?nrm= deep link / tree
                // selection) — so "explain this" / "what are its attributes?"
                // resolves to the right managed object class.
                if (_curNrm && _curNrm.name) {
                  lines.push("Viewing NRM managed object class (IOC): " + _curNrm.name
                    + " (spec TS " + _curNrm.spec + ")"
                    + (_curNrm.iocpath ? "\ncontainment path: " + _curNrm.iocpath : "")
                    + (_curNrm.section ? "\nspec clause: " + _curNrm.section : ""));
                }
                // the active protocol-interface spec for the IE tables
                var sel = _els.content && _els.content.querySelector("#ie-spec");
                lines.push("Active interface spec: " + (sel ? sel.value : "38.413"));
                return lines.join("\n");
              },
            });
          }).catch(function () { host.textContent = "Assistant failed to load."; });
        } },
    ]},
    statusbar: {},
  });
  if (_app && _app.setStatus) {
    _app.setStatus("Browse NGAP/XnAP/F1AP/RRC messages & IEs → structured fields, clickable references.");
  }
  // Deeplink: open the view named in the URL query param on initial load. The
  // dedicated AppUIRouter (?nrm= / ?ie=) wires its own popstate/hashchange
  // listeners → applyRoute for subsequent navigation.
  applyRoute();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
