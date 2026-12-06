  // PROVIDERS_NEXT2 #1: a LINK STUB <name>.<layer>.pylon (framework/link_stubs.py: one line of JSON {target, title?,
  // ...}) opened as a FILE (a listing that does not fold it - search hits, Browse, another app) previews as the link it
  // names: its target, the layer, and an Open that goes to the target (a vis:// node is revealed in the tree, any other
  // address opens through the ?vfs= deep link) instead of the raw JSON.
  (function () {
    var LAYER = { vfs: ["📁", "files"], vis: ["🗂️", "information"], vrs: ["🔎", "retrieval"], ws: ["🧭", "workspace"] };
    function esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
    function render(ctx) {
      var box = ctx && ctx.box;
      if (!box) return;
      var name = String((ctx && (ctx.name || ctx.filename)) || "");
      var m = /^(.*)\.(vfs|vis|vrs|ws)\.pylon$/i.exec(name.split("/").pop() || "");
      var d = null;
      try { d = JSON.parse(String(ctx.src || "").trim().split("\n")[0]); } catch (e) { d = null; }
      if (!d || !d.target) {
        box.innerHTML = '<div style="padding:16px">⚠ Not a valid link stub (expected one line of JSON with a "target").</div>' +
          '<pre style="padding:0 16px">' + esc(ctx.src || "") + "</pre>";
        return;
      }
      var lay = LAYER[(m && m[2].toLowerCase()) || ""] || ["🔗", "link"];
      var tgt = String(d.target);
      box.innerHTML = '<div style="padding:16px;font:14px system-ui,sans-serif">' +
        '<div style="font-size:18px;margin-bottom:8px">' + lay[0] + " " + esc(d.title || (m && m[1]) || name) + "</div>" +
        '<div style="color:#666;margin-bottom:12px">a workspace link (' + esc(lay[1]) + " layer)" +
        (d.role ? " · role " + esc(d.role) : "") + "</div>" +
        '<div style="margin-bottom:12px"><code title="' + esc(tgt) + '">' + esc(tgt) + "</code></div>" +
        '<button type="button" data-a="open">Open the target</button></div>';
      var btn = box.querySelector('[data-a="open"]');
      if (btn) btn.addEventListener("click", function () {
        try {
          if (/^vis:\/\//i.test(tgt) && typeof _visRevealInTree === "function") { _visRevealInTree(tgt); return; }
        } catch (e) {}
        try { window.location.search = "?vfs=" + encodeURIComponent(tgt); } catch (e) {}
      });
    }
    try {
      window.RemoteWsPreviewers.register({ id: "link-stub", label: "🔗 Link stub",
        match: { re: "\\.(vfs|vis|vrs|ws)\\.pylon$", flags: "i" }, before: "data" }, render);
    } catch (e) {}
  })();
