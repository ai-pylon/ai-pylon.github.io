  // MCP servers, skills, workflows, the marketplace: the shared AppUI 🔌 tool wiring dialog
  // (platform/tool_kiro + tool_cask + tool_runner; TOOL_PLATFORM #5). The chat itself is the shared surface,
  // whose own 🔌 button wires them into a conversation; this entry is the manage-only view (menu / health).
  function _openToolWiring(tab) {
    var go = function () {
      if (!window.AppUIToolWiring) { status("Tool wiring is unavailable"); return; }
      return window.AppUIToolWiring.open({ tab: tab, setStatus: status });
    };
    if (window.AppUIToolWiring) return go();
    if (window.AppUIAssets && window.AppUIAssets.load) return window.AppUIAssets.load("chatSurface").then(go).catch(function (e) { status("Tool wiring failed: " + e.message); });
    return go();
  }
  function mcpSkillsDialog(tab) { return _openToolWiring(typeof tab === "string" ? tab : "mcp"); }
  // per-server env values / mcp.json / a skill's details live on the Tool Kiro page
  function mcpEnvDialog(name) { window.open("/apps/platform/tool_kiro/?path=" + encodeURIComponent("mcp/" + (name || "")), "_blank", "noopener"); }
  function mcpConfigDialog(name) { return mcpEnvDialog(name); }
  function skillConfigDialog(name) { window.open("/apps/platform/tool_kiro/?path=" + encodeURIComponent("skills/" + (name || "")), "_blank", "noopener"); }
  function mcpDialog() { return mcpSkillsDialog(); }
