import { vecs } from "./utils.js";
import { doSearch } from "./search.js";
import { scopedWorkspaces, extraScope } from "./workspaces.js";
import { APP, S, els } from "./state.js";

  export function mountAssistant(rightHost) {
    if (window.AppUIHostHooks && window.AppUIHostHooks.register) {
      window.AppUIHostHooks.register("workspace_rag.assistant", {
        context: function () {
          var st = S.status || {};
          var lines = ["Selected workspace: " + (S.ws || "(none)")];
          if (S.ws) {
            lines.push("Indexed: " + (st.documents || 0) + " documents, " + vecs(st) + " vectors"
              + (vecs(st) ? "" : " (NOT indexed — searches fall back to a plain KEYWORD text search of its text files (mode=text); use specific terms)"));
          }
          // The chat scope = exactly what the "Searching" chips show. Stated as
          // literal tool arguments so the model passes them through unchanged.
          var others = scopedWorkspaces(), extra = extraScope();
          if (S.ws) {
            lines.push("CHAT SCOPE — pass these arguments on EVERY workspace.rag.* tool call (workspace.rag.search / .context / …): workspace="
              + JSON.stringify(S.ws) + ", workspaces=" + JSON.stringify(extra) + ", scope=\"workspace\"");
            lines.push(others.length
              ? "This is an INTER-WORKSPACE chat across: " + [S.ws].concat(others).join(", ")
                + ". Each hit/passage names its `workspace`; say which workspace a statement comes from."
              : "Single-workspace chat (the user can tick more workspaces in the page's Searching row).");
            if (S.linkedWs.length) lines.push("Workspaces linked from " + S.ws + ": " + S.linkedWs.join(", "));
          }
          if (S.linked.length) lines.push("Linked code indexes (search each with workspace=\"code:<repo>\"): " + S.linked.join(", "));
          if ((S.prebuilt || []).length) lines.push("Prebuilt code repos (searched in place by ask when the question is about code): " + S.prebuilt.map(function (p) { return p.repo; }).join(", "));
          if (S.lastQuery) lines.push("Last search on the page: " + S.lastQuery);
          return lines.join("\n");
        },
        onAction: function (type, payload) {
          if (type === "workspace_rag.search" && payload && payload.query && els.q) {
            els.q.value = String(payload.query);
            doSearch();
          }
        },
      });
    }
    if (window.AppUIAssets && window.AppUIAssets.load) {
      window.AppUIAssets.load("feedback", "aiSidebar").then(function () {
        if (window.AppUIPanelApp && window.AppUIPanelApp.mountDeclaredSidebars) {
          return window.AppUIPanelApp.mountDeclaredSidebars({ appId: APP, hosts: { right: rightHost } });
        }
      }).catch(function () {});
    }
  }

  // ------------------------------------------------------------------ init --
