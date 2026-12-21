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
      var leaf = name.split("/").pop() || "";
      // the shared parser (AppUI foundation: AppUILinkStub - the same link object file/vfs puts on listing entries);
      // the local one below only where the portable shim runs without AppUI
      var LS = window.AppUILinkStub;
      var lk = LS && LS.parse ? LS.parse(ctx.src, leaf) : (function () {
        var m = /^(.*)\.(vfs|vis|vrs|ws)\.pylon$/i.exec(leaf), d = null;
        try { d = JSON.parse(String(ctx.src || "").trim().split("\n")[0]); } catch (e) { d = null; }
        if (!m || !d || !d.target) return null;
        return { name: m[1], layer: m[2].toLowerCase(), target: String(d.target), title: d.title, role: d.role };
      })();
      if (!lk) {
        box.innerHTML = '<div style="padding:16px">⚠ Not a valid link stub (expected one line of JSON with a "target").</div>' +
          '<pre style="padding:0 16px">' + esc(ctx.src || "") + "</pre>";
        return;
      }
      var lay = LAYER[lk.layer || ""] || ["🔗", "link"];
      var tgt = String(lk.target);
      box.innerHTML = '<div style="padding:16px;font:14px system-ui,sans-serif">' +
        '<div style="font-size:18px;margin-bottom:8px">' + lay[0] + " " + esc(lk.title || lk.name || name) + "</div>" +
        '<div style="color:#666;margin-bottom:12px">a workspace link (' + esc(lay[1]) + " layer)" +
        (lk.role ? " · role " + esc(lk.role) : "") + "</div>" +
        '<div data-a="fallback" style="margin-bottom:12px"><code title="' + esc(tgt) + '">' + esc(tgt) + "</code></div>" +
        '<button type="button" data-a="open">Open the target</button>' +
        '<div data-a="target" style="margin-top:14px"></div></div>';
      // the target itself, below the card: the SAME preview the pylon hosts page shows (AppUIAddressPreview: a vis node in the
      // VIS browser - with its provider's own page, e.g. the video player -, a file by its previewer / text in ranges)
      var tbox = box.querySelector('[data-a="target"]'), url = "";
      try { url = ctx.sshUrl && ctx.path ? ctx.sshUrl(ctx.path) : ""; } catch (e) { url = ""; }
      if (url && !/^vfs:\/\//i.test(url)) url = "vfs://" + url;
      if (tbox && url && window.AppUIAssets && AppUIAssets.load && (lk.layer === "vis" || lk.layer === "vfs")) {
        AppUIAssets.load("addressPreview").then(function () {
          var fb = box.querySelector('[data-a="fallback"]');
          if (fb) fb.style.display = "none";                 // the preview prints the target itself
          // workspaceUrl null: this page IS the workspace - no "Open target in workspace" that opens a second copy of it
          // (the card's "Open the target" reveals it in this tree instead)
          AppUIAddressPreview.create({ container: tbox, workspaceUrl: function () { return null; } }).show(url);
        }).catch(function () { /* the card above already names the target */ });
      }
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
