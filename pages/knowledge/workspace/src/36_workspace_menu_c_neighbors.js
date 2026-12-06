  // ---------- NEXT TO THIS LINK (PROVIDERS_NEXT #16) ------------------------
  // "The other needed file is next to the linked repo": workspace.neighbors finds every workspace folder that links
  // the address (framework.link_registry) and answers the files / folders beside the link, its other links and the
  // groups that name it (belongs_with). Shown from the tree's context menu on a link; a row opens in the preview.
  function _wsShowLinkNeighbors(name, target) {
    var body = document.createElement("div");
    body.style.cssText = "min-width:420px;max-width:720px;max-height:60vh;overflow:auto;font-size:12px";
    body.textContent = "Looking up what sits next to " + (name || target) + "…";
    var dlg = AppUIDialog.show({ title: "Next to " + (name || "this link"), body: body,
                                 buttons: [{ label: "Close", action: function () { try { AppUIDialog.close(dlg); } catch (e) {} } }] });
    fetch("/v1/apps/knowledge/workspace/workspace.neighbors", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uri: target }) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        body.textContent = "";
        if (!r || !r.ok) { body.textContent = "Could not look it up: " + ((r && (r.error || r._error)) || "no answer"); return; }
        if (!r.matches || !r.matches.length) { body.textContent = "No workspace folder links " + target + "."; return; }
        r.matches.forEach(function (m) {
          var h = document.createElement("div");
          h.style.cssText = "font-weight:600;margin:6px 0 2px";
          h.textContent = (m.workspace || "?") + " / " + (m.folder || "(root)") + "  -  link " + m.link;
          body.appendChild(h);
          function list(label, rows, fmt) {
            if (!rows || !rows.length) return;
            var t = document.createElement("div");
            t.style.cssText = "color:var(--text-muted);margin:4px 0 1px";
            t.textContent = label;
            body.appendChild(t);
            var ul = document.createElement("ul");
            ul.style.cssText = "margin:0 0 4px 16px;padding:0";
            rows.slice(0, 200).forEach(function (x) {
              var li = document.createElement("li");
              var f = fmt(x);
              if (f.url && typeof previewFile === "function") {
                var a = document.createElement("a");
                a.href = "#"; a.textContent = f.text;
                a.onclick = function (ev) { ev.preventDefault(); try { AppUIDialog.close(dlg); } catch (e) {} previewFile(f.text, f.url); };
                li.appendChild(a);
              } else li.textContent = f.text;
              ul.appendChild(li);
            });
            body.appendChild(ul);
          }
          var base = String(m.root || "").replace(/\\/g, "/").replace(/\/+$/, "") + (m.folder ? "/" + m.folder : "");
          var vbase = /^vfs:\/\//i.test(base) ? base : (/^ssh:\/\//i.test(base) ? "vfs://" + base : "vfs://" + base);
          list("belongs with", m.belongs_with, function (x) { return { text: String(x) }; });
          list("next to it", m.siblings, function (x) {
            return typeof x === "string" ? { text: x } : { text: (x.name || "") + (x.kind === "dir" ? "/" : ""),
                                                          url: base && x.name ? vbase + "/" + x.name : null };
          });
          list("other links here", m.links, function (x) { return { text: (x.name || "") + "  ->  " + (x.target || ""), url: x.target }; });
          list("groups", m.groups, function (x) { return { text: (x.original || x.name || "group") + ": " + (x.members || []).join(", ") }; });
        });
      }, function (e) { body.textContent = "Could not look it up: " + e; });
  }
