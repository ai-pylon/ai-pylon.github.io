  // Built-in previewer declarations. Authored as a literal for readability, then
  // handed to the registry (which owns the live ordered list). `PREVIEWER_PLUGINS`
  // stays a reference to that list so all existing readers keep working.
  var _renderChatTranscript = _createChatTranscriptPreview({esc: esc,
    loadLive: function (session) {
      if (typeof api !== "function") throw new Error("Live chat unavailable");
      return fetch(api("/v1/ws/chat/load?session=" + encodeURIComponent(session)),
        {credentials: "same-origin"}).then(function (response) {
          return response.json().catch(function () { return null; });
        });
    }
  });
  // #19: scroll a monospace <pre> to (and briefly flash) 1-based line ``ln`` for
  // a RAG/code deep-link that knows file:line. No per-line DOM: derive the line
  // offset from the computed line-height, scroll it toward the middle of the
  // pane, and overlay a short-lived highlight band. Best-effort + bounded.
  function _scrollPreToLine(pre, ln) {
    try {
      var cs = window.getComputedStyle(pre);
      var lh = parseFloat(cs.lineHeight);
      if (!isFinite(lh) || lh <= 0) lh = (parseFloat(cs.fontSize) || 12) * 1.55;
      var padTop = parseFloat(cs.paddingTop) || 0;
      var y = padTop + (Math.max(1, ln) - 1) * lh;
      // center the target line in the pane when possible
      var top = Math.max(0, y - (pre.clientHeight / 2) + lh);
      pre.scrollTop = top;
      // transient highlight band at the line's position inside the pre
      var band = document.createElement("div");
      band.style.cssText = "position:absolute;left:0;right:0;height:" + Math.ceil(lh) +
        "px;background:rgba(216,182,90,.28);pointer-events:none;transition:opacity .9s ease;z-index:2";
      band.style.top = y + "px";
      if (window.getComputedStyle(pre).position === "static") pre.style.position = "relative";
      pre.appendChild(band);
      setTimeout(function () { band.style.opacity = "0"; }, 700);
      setTimeout(function () { try { band.remove(); } catch (e) {} }, 1700);
    } catch (e) { /* best-effort */ }
  }

  var _BUILTIN_PREVIEWERS = [
    {
      // MediaWiki `.wiki` pages (fetched wikitext) → rendered HTML. First in the
      // list so a .wiki file DEFAULTS to this (not raw text). Client-side subset
      // render (offline, no re-fetch); complex templates show as placeholders.
      id: "wiki", label: "Wiki",
      match: /\.wiki$/i,
      render: function (ctx) {
        try {
          ctx.box.innerHTML = '<div class="wiki-view" style="padding:16px 22px;max-width:860px;margin:0 auto;' +
            'color:var(--text-primary,#e3e5e8);line-height:1.6">' + _wikitextToHtml(ctx.src) + '</div>';
          // [[File:X]] -> the page's images saved next to it in <stem>_files/ (the wiki fetcher's layout)
          try {
            var _wp = String(ctx.path || "");
            var _wdir = _wp.indexOf("/") >= 0 ? _wp.slice(0, _wp.lastIndexOf("/")) : "";
            var _wstem = (_wp.slice(_wp.lastIndexOf("/") + 1) || String(ctx.name || "")).replace(/\.wiki$/i, "");
            [].forEach.call(ctx.box.querySelectorAll("img[data-wiki-file]"), function (im) {
              var rel = _wstem + "_files/" + im.getAttribute("data-wiki-file");
              var abs = _wdir ? (_wdir + "/" + rel) : rel;
              im.addEventListener("error", function () {
                var ph = document.createElement("span");
                ph.className = "wiki-img-missing";
                ph.style.cssText = "display:inline-block;padding:6px 10px;border:1px dashed var(--border,#c8ccd1);color:var(--text-muted,#949ba4);font-size:12px";
                ph.textContent = "🖼 " + im.getAttribute("data-wiki-file") + " (not downloaded)";
                try { im.replaceWith(ph); } catch (e3) {}
              }, { once: true });
              try { im.setAttribute("src", ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(abs))); } catch (e2) {}
            });
          } catch (e) {}
          // collapsible sections written as <div class="mw-collapsible"> / {| class="mw-collapsible"
          try { if (window.AppUIDocumentLayout && AppUIDocumentLayout.wireCollapsibles) AppUIDocumentLayout.wireCollapsibles(ctx.box.querySelector(".wiki-view")); } catch (e) {}
        } catch (e) {
          ctx.box.innerHTML = "";
          var p = document.createElement("pre");
          p.style.cssText = "white-space:pre-wrap;padding:10px;font-size:12px";
          p.textContent = ctx.src;
          ctx.box.appendChild(p);
        }
      }
    },
    {
      id: "markdown", label: "Markdown",
      // Plain markdown — but NOT *.marp.md (those are slide decks → default to
      // the sysdoc converter for SLIDE rendering; see the sysdoc plugin). Marp
      // is still OFFERED in the dropdown (it's a text file) so you can force the
      // plain-md view, it's just not the DEFAULT.
      match: function (n) { return /\.(md|markdown)$/i.test(n) && !/\.marp\.md$/i.test(n); },
      // #23 DATA-DRIVEN frontmatter for markdown too: a doc can declare `toc: true`
      // (prepend a table of contents) and `theme: <name>` (apply a theme class).
      // Proves frontmatterArgs generalizes beyond sysdoc.
      frontmatterArgs: ["toc", "theme"],
      render: function (ctx) {
        ctx.loadMarked().then(function () {
          var fm = (ctx.fmArgs || {});
          var themeCls = fm.theme ? (" fs-md-theme-" + String(fm.theme).replace(/[^\w-]/g, "")) : "";
          // Make #ws-prevbox a flex COLUMN with overflow:hidden and mount the
          // markdown view as a flex:1;min-height:0;overflow:auto INNER scroller —
          // the SAME proven pattern as the text/_pre previewer (which scrolls
          // reliably). Setting overflow:auto on the box directly did NOT produce a
          // scrollbar (reported), because the inner block grew the box; an inner
          // flex-item scroller with min-height:0 scrolls regardless of how the
          // ancestor flex heights resolve.
          try {
            var b = ctx.box;
            if (b && b.style) {
              b.style.display = "flex"; b.style.flexDirection = "column";
              b.style.minHeight = "0"; b.style.overflow = "hidden";
            }
          } catch (e) {}
          ctx.box.innerHTML = '<div class="fs-mdview' + themeCls + '" style="flex:1 1 auto;min-height:0;overflow:auto;padding:14px;color:var(--text-primary,#e3e5e8);line-height:1.6"></div>';
          var view = ctx.box.querySelector(".fs-mdview");
          // MORE_IMPROVEMENTS #17: untrusted files (downloads / mail / web fetches) use the hardened
          // AppUICore.renderMarkdown instance (no raw HTML, safe href/src allowlist).
          var _untrusted = !!(ctx.untrusted || /(?:^|\/)(?:downloads|mail|web|fetched|attachments)\//i.test(String(ctx.path || "")));
          try {
            view.innerHTML = (_untrusted && window.AppUICore && typeof AppUICore.renderMarkdown === "function")
              ? AppUICore.renderMarkdown(ctx.src) : ctx.mdToHtmlUml(ctx.src);
          } catch (e) { view.textContent = ctx.src; }
          // RELATIVE IMAGES: a markdown doc may reference sibling images by a
          // RELATIVE path (e.g. ![](conversation_X_files/img03.png)). Those 404
          // against the app root — the files live in the user's workspace (a VFS
          // path), not the web root. Rewrite each relative <img src> to a VFS raw
          // URL resolved against the DOCUMENT's directory so the browser streams
          // the bytes through the backend. (data:/http(s):/root-absolute left alone.)
          try {
            var _mp = String(ctx.path || "");
            var _mdir = _mp.indexOf("/") >= 0 ? _mp.slice(0, _mp.lastIndexOf("/")) : "";
            [].forEach.call(view.querySelectorAll("img"), function (im) {
              var s = im.getAttribute("src") || "";
              if (!s || /^(data:|https?:|blob:|\/\/|\/)/i.test(s)) return;
              var rel = s.replace(/^\.\//, "");
              var abs = _mdir ? (_mdir + "/" + rel) : rel;
              try { im.setAttribute("src", ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(abs))); } catch (e2) {}
              im.style.maxWidth = "100%";
            });
          } catch (e) {}
          // #23 toc:true → build a table of contents from the rendered headings.
          if (fm.toc === true || fm.toc === "true") {
            try {
              var hs = view.querySelectorAll("h1,h2,h3");
              if (hs.length) {
                var toc = '<nav class="fs-md-toc" style="margin:0 0 14px;padding:8px 12px;border:1px solid var(--border,#3f4147);border-radius:6px;background:var(--bg-elevated,#2b2d31)"><div style="font-size:11px;color:var(--text-muted,#949ba4);margin-bottom:4px">Contents</div>';
                for (var i = 0; i < hs.length; i++) {
                  var lvl = parseInt(hs[i].tagName.slice(1), 10);
                  var id = "toc-" + i; hs[i].id = id;
                  toc += '<div style="margin-left:' + ((lvl - 1) * 12) + 'px"><a href="#' + id + '" style="color:var(--accent,#5865f2);font-size:12px;text-decoration:none">' + esc(hs[i].textContent || "") + '</a></div>';
                }
                toc += '</nav>';
                view.insertAdjacentHTML("afterbegin", toc);
              }
            } catch (e) {}
          }
          ctx.renderPlantumlBlocks(view);
        }).catch(function () { ctx.box.innerHTML = ""; var p = document.createElement("pre"); p.style.cssText = "white-space:pre-wrap;padding:10px;font-size:12px"; p.textContent = ctx.src; ctx.box.appendChild(p); });
      }
    },
    {
      id: "plantuml", label: "PlantUML",
      match: /\.(puml|plantuml|wsd|iuml|mmd)$/i,
      render: function (ctx) { ctx.renderPlantumlWhole(ctx.src, ctx.box); }
    },
