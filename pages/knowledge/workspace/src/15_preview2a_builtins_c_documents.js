    {
      id: "sysdoc", label: "sysdoc-converter",
      match: function (n) { return /\.marp\.md$/i.test(n) || /\.(doc[xm]?|ppt[xmsb]?|xls[xmb]?|xlt[xm]|pdf|msg|rtf)$/i.test(n); },
      office: false,   // offered for text too (converts office; text falls back to md)
      // DATA-DRIVEN frontmatter forwarding: the dispatcher parses THESE keys from
      // the file's YAML frontmatter and hands them to render() as ctx.fmArgs, so
      // a doc's OWN `template:`/`theme:`/`marp:`/`size:`/`paginate:` reach the
      // converter. Explicit ⚙ Options / ?template_file= still override (merged
      // after fmArgs below).
      frontmatterArgs: ["template", "theme", "marp", "size", "paginate", "class"],
      // Per-previewer rendering OPTIONS (shown in the ⚙ dialog's Options tab).
      options: [
        { key: "show_hidden", type: "checkbox", default: false,
          label: "Show hidden text / slides",
          hint: "Reveal content hidden in the source doc" },
        { key: "scroll_sync", type: "checkbox", default: false,
          label: "Sync editor ↔ slide scroll",
          hint: "Scrolling / moving the cursor in the source jumps the preview to the matching slide, and the active slide is tracked in the URL (?slide=N) so you can resume" },
        { key: "template_file", type: "select", default: "",
          label: "Template file",
          hint: "render the current doc against a Common template (overrides frontmatter); blank = none",
          choices: function (cb) { _listCommonTemplates(cb); } }
      ],
      render: function (ctx) {
        ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Converting…</div>';
        var _body = { url: ctx.sshUrl(ctx.path) };
        // PRECEDENCE (#21), highest wins — the FE-forwarded value is AUTHORITATIVE
        // (the backend honors body.template over any frontmatter it re-detects):
        //   1. EXPLICIT ⚙ Options / ?template_file=   (user intent)
        //   2. the doc's OWN frontmatter (ctx.fmArgs)   (declared in the file)
        //   3. backend-detected frontmatter             (fallback, only if FE sent none)
        // We merge fmArgs first, then overlay explicit so (1) beats (2); and we
        // ALWAYS forward what we parsed so (2) beats (3) deterministically.
        // #22: an "ignore frontmatter" toggle (ctx._ignoreFm, set by the header
        // affordance) skips step 2 for a debugging render.
        var _fmUsed = {};
        try {
          if (ctx.fmArgs && !ctx._ignoreFm) {
            for (var _k in ctx.fmArgs) if (ctx.fmArgs.hasOwnProperty(_k)) { _body[_k] = ctx.fmArgs[_k]; _fmUsed[_k] = ctx.fmArgs[_k]; }
          }
        } catch (e) {}
        if (ctx._ignoreFm) _body.ignore_frontmatter = true;   // hint the backend too
        _body.show_hidden = !!_rendererOpts().show_hidden;
        var _tpl = null; try { _tpl = _urlTemplate(); } catch (e) {}
        if (_tpl) { _body.template = _tpl; _fmUsed.template = _tpl; }
        fetch(ctx.api("/v1/vfs/preview"), { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(_body) })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (j && j.ok && j.html) {
              ctx.showDocHtml(j.html);
              // #22: surface WHICH args the converter was given + a one-click
              // "ignore frontmatter" toggle for debugging a bad template/theme.
              try { _sysdocArgsBanner(ctx, _fmUsed, !!ctx._ignoreFm); } catch (e) {}
              return;
            }
            if (j && j.ok && !j.html) { ctx.switchTo("markdown"); return; }   // text → md
            ctx.fail("Converter: " + ((j && j.error) || "unavailable — is the sysdoc_editor daemon running?"));
          })
          .catch(function (e) { ctx.fail("Converter error: " + e.message); });
      }
    },
    {
      id: "html", label: "HTML",
      match: /\.(html?|svg)$/i,
      render: function (ctx) { ctx.showDocHtml(ctx.src); }
    },
