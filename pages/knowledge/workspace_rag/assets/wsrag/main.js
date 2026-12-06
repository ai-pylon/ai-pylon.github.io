import { esc } from "./utils.js";
import { mount } from "./view.js";
import { loadWorkspaces } from "./workspaces.js";
import { refreshAutoindex } from "./monitor.js";
import { mountAssistant } from "./assistant.js";
import { mountLeft } from "./sidebar.js";
import { page } from "./state.js";

  window.AppUIReady.then(function () {
    var root = null, rightHost = null;
    page.app = AppUI.createApp({
      id: "knowledge-workspace_rag",
      title: "Workspace RAG",
      // Left: which workspaces to ask (shared AppUITree). Right: the shared AI
      // chat panel, mounted into this shell region by mountDeclaredSidebars.
      leftSidebar: { width: 260, render: function (el) { mountLeft(el); } },
      rightSidebar: { width: 420, render: function (el) { rightHost = el; } },
      content: { render: function (el) { root = el; mount(el); } },
      statusbar: {},
    });
    (function wire() {
      if (!root || !rightHost) { setTimeout(wire, 20); return; }
      // Chat panel FIRST: its few requests (app manifest, sidebar gallery,
      // profile) must not queue behind the workspace/index reads.
      mountAssistant(rightHost);
      loadWorkspaces();
      refreshAutoindex();
    })();
  }).catch(function (e) {
    document.getElementById("app-content-body").innerHTML =
      '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
  });
