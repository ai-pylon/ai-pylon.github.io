  // ---------- preview RIGHT-CLICK context menu ------------------------------
  // A single DELEGATED contextmenu listener (installed once in onReady) on the
  // document that only fires when the right-click lands inside the preview box
  // (#ws-prevbox). The preview renders in NORMAL DOM (renderSysdocHtml scopes by
  // CSS, not a real shadow root), so event delegation + window.getSelection()
  // both reach the rendered doc.
  //   • right-click ON A LINK  → "Import current link"  → add it as an http
  //     workspace source (addSourceDialog('http') pre-filled with the href);
  //     when NOT connected (http needs SSH) → fall back to writing the URL into
  //     the scrap .md and status a hint.
  //   • text SELECTED          → "Import current selection" → append the text to
  //     a scrap .md (connected: scrap.md at the workspace root; not connected:
  //     guest/scrap.md pod-local), as a markdown block.
  // The scrap file APPENDS: read the existing file, add a "\n\n---\n" separator +
  // a timestamp/source header + the text, write back. Absent file → start fresh.
  var _scrapInstalled = false;
  function _installPreviewContextMenu() {
    if (_scrapInstalled) return;
    _scrapInstalled = true;
    document.addEventListener("contextmenu", function (ev) {
      try {
        // Only within the rendered preview box.
        if (!(ev.target && ev.target.closest)) return;
        var box = ev.target.closest("#ws-prevbox");
        if (!box) return;
        var a = ev.target.closest("a[href]");
        var href = a ? (a.getAttribute("href") || a.href || "") : "";
        var sel = String(window.getSelection ? window.getSelection() : "");
        var hasSel = !!(sel && sel.trim());
        if (!href && !hasSel) return;   // nothing of ours → let the native menu show
        var items = [];
        if (href) {
          var shortHref = href.length > 48 ? (href.slice(0, 45) + "…") : href;
          var _k = detectLinkKind(href);
          if (_k === _docKind()) {
            var _e = parseLinkMeta(href);
            var _tag = _e.docno ? (_docKindLabel() + " " + _e.docno) : (_docKindLabel() + " document");
            items.push({ label: "📑 Import " + _tag,
              action: function () { importCurrentLink(href); } });
          } else if (_k === "wiki") {
            items.push({ label: "📖 Import wiki page",
              action: function () { importCurrentLink(href); } });
          } else {
            items.push({ label: "🌐 Import current link (" + shortHref + ")",
              action: function () { importCurrentLink(href); } });
          }
        }
        if (hasSel) {
          items.push({ label: "📝 Import current selection to scrap.md",
            action: function () { importSelectionToScrap(sel); } });
        }
        // We have at least one item → show OUR menu and suppress the native one.
        if (!items.length) return;
        if (window.AppUIContextMenu && (AppUIContextMenu.show || AppUIContextMenu.open)) {
          ev.preventDefault();
          if (AppUIContextMenu.show) AppUIContextMenu.show(ev, items);
          else AppUIContextMenu.open(ev, items);
        } else {
          // No context-menu component → run the single action directly (or the
          // link action if both are present) so the feature still works.
          ev.preventDefault();
          try { items[0].action(); } catch (e) {}
        }
      } catch (e) { /* never break the native menu on error */ }
    }, true);
  }

  // A single DELEGATED CLICK listener (installed once) that opens any IMAGE in
  // the preview box (#ws-prevbox) in an enlarged LIGHTBOX dialog. The preview
  // fits images to the pane (so wide Word/email images + diagrams render small);
  // a click shows them full size. Skips images that are inside an <a> link (let
  // the link navigate) and tiny/icon images. Click the backdrop or press Escape
  // to close; click the enlarged image to toggle fit-to-window ↔ 1:1 (native).
