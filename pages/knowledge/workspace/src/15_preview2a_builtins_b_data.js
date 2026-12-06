    {
      // JSON / YAML pretty-print + lightweight syntax highlight. id "data" is the
      // target of the FPT plugin's ctx.switchTo("data") fallback.
      id: "data", label: "JSON / YAML",
      match: /\.(json|ya?ml|jsonc|json5)$/i,
      render: function (ctx) {
        var src = ctx.src || "";
        var isJson = /\.(json|jsonc|json5)$/i.test(ctx.name || "");
        // PERF cap: beautify (JSON.parse+stringify) + the regex highlighter build
        // one large innerHTML and run many global-regex passes. For big payloads
        // that janks the main thread, so above a threshold we skip both and show
        // escaped raw text (still readable, instant). Tunable via the data var.
        var MAX_BEAUTIFY = 512 * 1024;  // ~512 KB of source
        // PIN the horizontal scrollbar to the pane bottom (like the tables): make
        // the box a flex column and the <pre> fill it + scroll internally, so a
        // WIDE json's h-bar stays at the viewport bottom (not content bottom) and
        // only shows when needed. _mountTable (16_preview3) is hoisted in the
        // shared IIFE; guard in case it's absent.
        function _mountPre(preHtml, note) {
          var inner = (note ? note : "") +
            '<pre class="fs-data" style="flex:1 1 auto;min-height:0;margin:0;padding:14px;overflow:auto;' +
            'font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre;' +
            'color:var(--text-primary,#e3e5e8);background:var(--bg-elevated,#1e1f22)">' + preHtml + '</pre>';
          // Make the preview box a bounded flex column so the <pre> fills it and
          // scrolls INTERNALLY → the horizontal scrollbar pins to the pane bottom
          // (not the content bottom) and only shows when the JSON is wider than
          // the pane. #ws-prevbox is rebuilt per-open so this never leaks.
          try { var b = ctx.box; if (b && b.style) { b.style.display = "flex"; b.style.flexDirection = "column"; b.style.overflow = "hidden"; } } catch (e) {}
          ctx.box.innerHTML = inner;
          // #19: a RAG/code deep link (&line=N) asks the text previewer to scroll
          // to + briefly flash line N. Best-effort: compute the line's offset from
          // the monospace line-height (no per-line DOM needed), scroll it into
          // view, draw a short-lived highlight band, then clear the one-shot flag.
          try {
            var _ln = state && state._deepLinkLine;
            if (_ln && _ln > 0) {
              state._deepLinkLine = 0;              // one-shot: consume it
              var _pre = ctx.box.querySelector("pre.fs-data");
              if (_pre) _scrollPreToLine(_pre, _ln);
            }
          } catch (e) { /* best-effort */ }
        }
        if (src.length > MAX_BEAUTIFY) {
          _mountPre(esc(src),
            '<div style="flex:0 0 auto;padding:6px 14px;font-size:11px;color:var(--text-muted,#949ba4)">large file (' +
            Math.round(src.length / 1024) + ' KB) — showing raw, highlighting skipped</div>');
          return;
        }
        var text = src;
        if (isJson) {
          try { text = JSON.stringify(JSON.parse(src), null, 2); } catch (e) { /* keep raw */ }
        }
        var hl = _highlightData(text, isJson);
        _mountPre(hl, "");
      }
    },
