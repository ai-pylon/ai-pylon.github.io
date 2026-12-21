    {
      // ZIP-family archive → a read-only TREE VIEW of the contents (names +
      // sizes), listed by the BACKEND (opens the archive server-side, no full
      // download). Binary file → preview-only (no source editor). This manifest's
      // `match` is the SINGLE source of truth for "what is an archive" — the
      // content area + the file-tree augmentor both derive it via the registry
      // (_archivePreviewerFor / _isArchiveName), so there's no duplicated list.
      id: "zip", label: "Zip (table)",
      archive: true,   // binary archive: preview-only, not offered for text files
      expandable: true,   // ZIP-FAMILY only: the tree can expand it into members
                          // (zip_list). sqlite/pylondb are archive:true (binary,
                          // preview-only) but NOT expandable → must not get a
                          // ▸ expand twisty. The tree augmentor keys off this flag.
      match: { ext: ["zip", "whl", "jar", "war", "ear", "apk", "vsix", "odt", "ods", "odp", "epub", "nupkg"] },
      // #6 magic-number: a ZIP-family file starts with "PK\x03\x04" (or the empty-
      // archive "PK\x05\x06") → base64 begins "UEsD" / "UEsF". So an extension-less
      // zip is still recognized by CONTENT.
      sniffBytes: function (b64) { var h = String(b64 || "").slice(0, 4); return h === "UEsD" || h === "UEsF"; },
      render: function (ctx) {
        ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading archive…</div>';
        fetch(ctx.api("/v1/vfs/list_archive"), { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: ctx.sshUrl(ctx.path) }) })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (!j || !j.ok || !Array.isArray(j.entries)) { ctx.fail("Couldn't list archive: " + ((j && j.error) || "unreadable") + " — use Download."); return; }
            var _archiveAbs = ctx.path;
            // The whole member list is in memory, but we DON'T show it fully
            // expanded — build a SINGLE-LEVEL view and compute the immediate
            // children of a prefix on demand (no extra fetch), so nested folders
            // stay collapsed until their twisty is clicked.
            var all = j.entries.filter(function (e) { return !e.dir; });   // flat file members
            function _childrenOf(prefix) {
              prefix = String(prefix || "").replace(/^\/+|\/+$/g, "");
              var children = AppUI.utils.files.flatChildren(all, prefix, {
                normalize: function (name) { return String(name).replace(/\\/g, "/").replace(/^\/+/, ""); }
              });
              return children.directories.map(function (name) {
                return {name: name, dir: true, size: 0, modified: ""};
              }).concat(children.files.map(function (child) {
                return {name: child.name, size: child.entry.size || 0, dir: false, modified: child.entry.modified || ""};
              }));
            }
            var onOpen = function (e) {
              try {
                var member = String(e.name || e.rel || "").replace(/^\/+/, "");
                previewFile(member.split("/").pop() || member, sshUrl(_archiveAbs) + "!" + member);
              } catch (ex) {}
            };
            // Prefer a caller override, else the shared single-level renderer.
            if (ctx._renderZipTable) {
              ctx._renderZipTable(ctx.box, j.entries, ctx.name, j.truncated, onOpen);
            } else {
              _renderLevelTable(ctx.box, _childrenOf(""), ctx.name,
                { kind: "archive", icon: "🗜",
                  onOpen: onOpen,
                  onExpand: function (rel) { return _childrenOf(rel); },   // sync (in-memory)
                  onDrill: function (rel) { /* archives: drilling === expanding; open the member list root stays */ } });
            }
          })
          .catch(function (e) { ctx.fail("Archive list failed: " + e.message); });
      }
    },
    {
      id: "raw", label: "Raw text",
      match: /.*/,
      render: function (ctx) {
        // Render the source text itself (scrollable) so Raw works in the
        // rendered/preview layout too — not only via the (possibly hidden)
        // source editor. #ws-prevbox is overflow:auto with a bounded height, so
        // a tall <pre> gets a vertical scrollbar.
        var src = ctx.src;
        if (src == null || src === "") {
          // empty, or binary (no text came back): the shared preview answers instead of a dead end - a binary file opens in an
          // app viewer registered for it when there is one, else says what it is; an empty file shows 0 B
          var url = "";
          try { url = ctx.sshUrl && ctx.path ? ctx.sshUrl(ctx.path) : ""; } catch (e) { url = ""; }
          if (url && !/^vfs:\/\//i.test(url)) url = "vfs://" + url;
          if (url && window.AppUIAssets && AppUIAssets.load) {
            ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading ' + String(ctx.path || "") + '…</div>';
            AppUIAssets.load("addressPreview").then(function () {
              var host = document.createElement("div");
              host.style.cssText = "padding:10px";
              ctx.box.innerHTML = "";
              ctx.box.appendChild(host);
              AppUIAddressPreview.create({ container: host, workspaceUrl: function () { return null; } }).show(url);
            }).catch(function () {
              ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Raw view — (empty, or binary; use the source editor / Open with).</div>';
            });
            return;
          }
          ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Raw view — (empty, or binary; use the source editor / Open with).</div>';
          return;
        }
        ctx.box.innerHTML = "";
        var pre = document.createElement("pre");
        pre.className = "ws-raw-pre";
        pre.style.cssText = "margin:0;padding:12px 14px;white-space:pre-wrap;word-break:break-word;" +
          "font:12px/1.5 ui-monospace,Consolas,monospace;color:var(--text-primary,#e3e5e8);" +
          "min-height:100%;box-sizing:border-box";
        pre.textContent = String(src);
        ctx.box.appendChild(pre);
      }
    }
  ];
  // Register the built-ins (order preserved) and expose the live list as
  // PREVIEWER_PLUGINS so every existing reader (dispatch, dropdown, defaults)
  // keeps working unchanged.
  PreviewerRegistry.registerAll(_BUILTIN_PREVIEWERS);
  var PREVIEWER_PLUGINS = PreviewerRegistry.list();

