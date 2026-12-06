  // Wrap BARE @startuml…@enduml (not already fenced) into ```plantuml so the
  // block post-processor picks them up (RANUC/UCRD .md embed raw @startuml).
  function _wrapBareUml(src) {
    src = String(src || "");
    if (!/@startuml/i.test(src)) return src;
    var parts = src.split(/(```[\s\S]*?```)/g);
    for (var i = 0; i < parts.length; i++) {
      if (i % 2 === 1) continue;
      parts[i] = parts[i].replace(/(^|\n)([ \t]*)(@startuml[\s\S]*?@enduml)(?=\n|$)/gi,
        function (_m, lead, _ind, block) { return lead + "```plantuml\n" + block + "\n```"; });
    }
    return parts.join("");
  }
  // YAML frontmatter helpers. A leading `---\n…\n---` block (marp/template
  // decks, NDS docs) is METADATA, not body — strip it before plain-markdown
  // rendering, and detect whether the doc declares a `template:`/`marp:` (→ it's
  // a convertible deck/document, default to the sysdoc previewer).
  function _frontmatter(src) {
    var s = String(src || "");
    var m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(s);
    return m ? { yaml: m[1], body: s.slice(m[0].length) } : { yaml: null, body: s };
  }
  function _hasDeckFrontmatter(src) {
    var fm = _frontmatter(src);
    return !!(fm.yaml && /^\s*(template|marp)\s*:/im.test(fm.yaml));
  }
  // Parse a file's leading YAML frontmatter into a flat {key: value} object,
  // keeping only the requested `keys` (allow-list). Simple SCALAR parse only —
  // top-level `key: value` lines (no nesting/arrays), quotes stripped, and bool/
  // number coercion (true/false → bool, pure numbers → Number). Used to FORWARD
  // a doc's own frontmatter args (e.g. template/theme/marp) to the converter.
  // Returns {} when there's no frontmatter or no matching keys.
  function _frontmatterArgs(src, keys) {
    var fm = _frontmatter(src);
    if (!fm.yaml) return {};
    var allow = keys ? {} : null;
    if (keys) keys.forEach(function (k) { allow[String(k).toLowerCase()] = 1; });
    var out = {};
    fm.yaml.split(/\r?\n/).forEach(function (ln) {
      // Only TOP-LEVEL keys (no leading indent → not a nested mapping/list item),
      // skip comments + list items.
      if (/^\s/.test(ln) || /^\s*#/.test(ln) || /^\s*-/.test(ln)) return;
      var m = /^([A-Za-z0-9_.\-]+)\s*:\s*(.*)$/.exec(ln);
      if (!m) return;
      var key = m[1], val = m[2];
      if (allow && !allow[key.toLowerCase()]) return;
      // strip a trailing inline comment on an UNQUOTED scalar, then trim.
      if (!/^["']/.test(val)) val = val.replace(/\s+#.*$/, "");
      val = val.trim();
      if (val === "") { out[key] = ""; return; }
      // strip matching surrounding quotes
      var q = /^"(.*)"$/.exec(val) || /^'(.*)'$/.exec(val);
      if (q) { out[key] = q[1]; return; }
      if (/^(true|false)$/i.test(val)) { out[key] = /^true$/i.test(val); return; }
      if (/^-?\d+(\.\d+)?$/.test(val)) { out[key] = Number(val); return; }
      out[key] = val;
    });
    return out;
  }
  // #22 Surface the converter args that were forwarded (template/theme/…) in a
  // small banner above the rendered doc + a toggle to re-render WITHOUT the
  // file's frontmatter (debugging a bad template). `used` = the args that went
  // to the converter; `ignoring` = whether frontmatter is currently ignored.
  function _sysdocArgsBanner(ctx, used, ignoring) {
    try {
      var box = ctx && ctx.box; if (!box) return;
      var keys = used ? Object.keys(used) : [];
      if (!keys.length && !ignoring) return;   // nothing forwarded → no banner
      var bar = document.createElement("div");
      bar.className = "ws-sysdoc-args";
      bar.style.cssText = "display:flex;gap:8px;align-items:center;padding:3px 10px;font-size:11px;" +
        "background:var(--bg-elevated,#2b2d31);border-bottom:1px solid var(--border,#3f4147);color:var(--text-muted,#949ba4)";
      var desc = ignoring ? "frontmatter ignored" :
        ("rendered with " + keys.map(function (k) { return k + "=" + esc(String(used[k])); }).join(", "));
      bar.innerHTML = '<span>' + desc + '</span><span style="flex:1"></span>' +
        '<a href="#" class="ws-sysdoc-toggle" style="color:var(--accent,#5865f2)">' +
        (ignoring ? "use frontmatter" : "ignore frontmatter") + '</a>';
      box.insertBefore(bar, box.firstChild);
      var tg = bar.querySelector(".ws-sysdoc-toggle");
      if (tg) tg.onclick = function (e) {
        e.preventDefault();
        ctx._ignoreFm = !ignoring;    // flip + re-render through the same ctx
        try { var p = _plugin("sysdoc"); if (p && p.render) p.render(ctx); } catch (x) {}
      };
    } catch (e) { /* best-effort */ }
  }
  function _mdToHtmlUml(src) {
    // Strip YAML frontmatter so the plain-markdown view doesn't render the raw
    // `--- … ---` metadata block as body text / an <hr>.
    var body = _frontmatter(src).body;
    var s = _wrapBareUml(String(body || ""));
    if (window.marked && marked.parse) { try { return marked.parse(s, { breaks: true, gfm: true }); } catch (e) {} }
    return esc(s);
  }

  // ===== DIAGRAM-RENDERER REGISTRY ==========================================
  // Fenced-code diagrams in markdown are DATA-DRIVEN: each renderer is a manifest
  // {id, label, langs:[fenced-code languages], render(src, macro)->Promise<{svg}|
  // {png_base64}>}. The markdown block dispatcher (_renderPlantumlBlocks) walks
  // the registry's languages, so adding Mermaid/Graphviz/etc. is ONE register()
  // call — no edits to the dispatcher. Public: window.RemoteWsDiagrams.register.
  // The built-in `plantuml` wraps the existing _renderUml (plantuml-python /
  // platform tool). `langs` are matched against a code block's language-* class.
  var DiagramRegistry = makeRegistry({ fnFields: ["render"], required: ["id", "langs"] });
  DiagramRegistry.register({
    id: "plantuml", label: "PlantUML", langs: ["plantuml", "puml", "uml"],
    render: function (src, macro) { return _renderUml(src, macro); }
  });
  try { window.RemoteWsDiagrams = DiagramRegistry; } catch (e) {}
  // Which diagram renderer handles a given fenced language ("" if none)?
  function _diagramFor(lang) {
    lang = String(lang || "").toLowerCase();
    var hit = DiagramRegistry.find(function (d) { return (d.langs || []).indexOf(lang) >= 0; });
    return hit || null;
  }
  // Build the CSS selector that matches every registered diagram language's code
  // block (code.language-<lang>), so the dispatcher finds all of them.
  function _diagramCodeSelector() {
    var langs = {};
    DiagramRegistry.list().forEach(function (d) { (d.langs || []).forEach(function (l) { langs[l] = 1; }); });
    return Object.keys(langs).map(function (l) { return 'code[class*="language-' + l + '"]'; }).join(", ")
      || 'code[class*="language-plantuml"]';
  }
  function _diagramLangOfCode(code) {
    var cls = (code && code.className) || "";
    var m = /language-([A-Za-z0-9_+-]+)/.exec(cls);
    return m ? m[1].toLowerCase() : "";
  }

  // Replace embedded diagram code blocks with rendered SVG (via the registered
  // renderer for the block's language; plantuml uses the plantuml_python convert
  // tool with the MKDOC macro flag so RANUC macro-includes resolve). Each is
  // fetched+swapped async; a newer render bumps _umlGen to bail stale writes.
  function _renderPlantumlBlocks(container) {
    if (!container) return;
    var codes = [].slice.call(container.querySelectorAll(_diagramCodeSelector()));
    var gen = _umlGen, macro = "-DMKDOC_MACRO_FILE=$ENV";
    // LAZY render (#38): a cache HIT renders immediately (cheap, no network). A
    // MISS is deferred until the diagram scrolls into view via IntersectionObserver
    // so a long doc with many diagrams doesn't fire all the converter round-trips
    // up front. Falls back to eager render if IntersectionObserver is unavailable.
    var _io = (typeof IntersectionObserver === "function")
      ? new IntersectionObserver(function (ents, obs) {
          ents.forEach(function (en) {
            if (en.isIntersecting) { obs.unobserve(en.target); try { en.target.__renderDiagram && en.target.__renderDiagram(); } catch (e) {} }
          });
        }, { rootMargin: "300px" })
      : null;
    codes.forEach(function (code) {
      var pre = code.closest ? code.closest("pre") : code.parentNode;
      if (!pre) return;
      var src = code.textContent || "";
      if (!/@start/i.test(src) && src.indexOf("\n") < 0) return;
      var renderer = _diagramFor(_diagramLangOfCode(code)) || _diagramFor("plantuml");
      if (!renderer || typeof renderer.render !== "function") return;
      var holder = document.createElement("div"); holder.className = "fs-md-uml";
      pre.parentNode.replaceChild(holder, pre);
      var key = renderer.id + "\u0000" + _umlKey(src, macro);
      var hit = _umlCacheGet(key);
      if (hit != null) { holder.innerHTML = hit; var cs = holder.querySelector("svg"); if (cs) { cs.style.maxWidth = "100%"; cs.style.height = "auto"; } return; }
      holder.innerHTML = '<span class="ws-hint">Rendering diagram…</span>';
      // The deferred network render for THIS block. Idempotent — both the
      // IntersectionObserver AND the fallback timer (below) may call it; a guard
      // ensures the render fires exactly once.
      holder.__renderDiagram = function () {
        if (holder.__rendered) return;
        holder.__rendered = true;
        Promise.resolve(renderer.render(src, macro)).then(function (j) {
          var html;
          if (j && j.svg) html = j.svg;
          else if (j && j.png_base64) html = '<img style="max-width:100%" alt="' + esc(renderer.label || renderer.id) + '" src="data:image/png;base64,' + j.png_base64 + '">';
          else { if (gen === _umlGen && holder.isConnected) holder.innerHTML = '<pre style="white-space:pre-wrap"><code>' + esc(src) + '</code></pre>'; return; }
          // Do NOT cache an ENGINE ERROR SVG (a "Render Error" box, e.g. a
          // transient needs-macros/converter failure) — caching it would make a
          // temporary failure stick across reloads even after the cause is fixed.
          if (!/>Render Error<|requires MKDOC macros/.test(html)) _umlCacheSet(key, html);
          if (gen !== _umlGen || !holder.isConnected) return;
          holder.innerHTML = html; var svg = holder.querySelector("svg"); if (svg) { svg.style.maxWidth = "100%"; svg.style.height = "auto"; }
        }).catch(function (e) {
          if (gen !== _umlGen || !holder.isConnected) return;
          holder.innerHTML = '<pre style="white-space:pre-wrap"><code>' + esc(src) + '</code></pre><div class="ws-hint" style="color:var(--color-danger,#ed4245)">diagram render failed: ' + esc(String(e.message || e)) + '</div>';
        });
      };
      if (_io) _io.observe(holder); else holder.__renderDiagram();
      // FALLBACK (#io-stuck): the IntersectionObserver only fires when a holder
      // scrolls into view. A diagram in a preview pane that never intersects the
      // viewport root (nested scroll container / below the fold / an observer
      // that never ticks) stayed stuck on "Rendering diagram…" forever — the
      // reported "preview misses the macro/diagram". After a short grace period,
      // force-render any holder still pending so a diagram ALWAYS renders (the
      // __rendered guard makes this a no-op once the IO already triggered).
      if (_io) {
        try {
          setTimeout(function () {
            try { if (holder.isConnected && !holder.__rendered) { _io.unobserve(holder); holder.__renderDiagram(); } } catch (e) {}
          }, 1200);
        } catch (e) {}
      }
    });
  }
  // Render a WHOLE file as a single PlantUML diagram into pv.
  function _renderPlantumlWhole(src, pv) {
    // Make the preview box a flex column with an inner scroller (same proven
    // pattern as the text/_pre previewer) so a tall diagram scrolls reliably —
    // overflow:auto on the box alone did not produce a scrollbar.
    try { if (pv && pv.style) { pv.style.display = "flex"; pv.style.flexDirection = "column"; pv.style.minHeight = "0"; pv.style.overflow = "hidden"; } } catch (e) {}
    var _scroll = null;
    try {
      pv.innerHTML = '<div class="ws-uml-scroll" style="flex:1 1 auto;min-height:0;overflow:auto"></div>';
      _scroll = pv.querySelector(".ws-uml-scroll");
    } catch (e) {}
    pv = _scroll || pv;
    src = String(src || "").replace(/^\s*```(?:plantuml|puml|uml)?\s*\n([\s\S]*?)\n```\s*$/i, "$1");
    var macro = "-DMKDOC_MACRO_FILE=$ENV", key = _umlKey(src, macro);
    var hit = _umlCacheGet(key);
    if (hit != null) { pv.innerHTML = '<div class="fs-md-uml">' + hit + "</div>"; return; }
    pv.innerHTML = '<div class="ws-hint" style="padding:10px">Rendering diagram…</div>';
    _renderUml(src, macro).then(function (j) {
      var html;
      if (j && j.svg) html = '<div class="fs-md-uml">' + j.svg + "</div>";
      else if (j && j.png_base64) html = '<div class="fs-md-uml"><img style="max-width:100%" alt="PlantUML" src="data:image/png;base64,' + j.png_base64 + '"></div>';
      else html = '<pre style="white-space:pre-wrap;padding:10px"><code>' + esc(src) + "</code></pre>";
      // Don't cache an engine ERROR SVG (see _renderPlantumlBlocks) so a transient
      // failure doesn't persist across reloads.
      if (j && j.svg && !/>Render Error<|requires MKDOC macros/.test(j.svg)) _umlCacheSet(key, j.svg);
      pv.innerHTML = html;
      var svg = pv.querySelector("svg"); if (svg) { svg.style.maxWidth = "100%"; svg.style.height = "auto"; }
    }).catch(function (e) {
      pv.innerHTML = '<div class="ws-hint" style="color:var(--color-danger,#ed4245);padding:10px">diagram render failed: ' + esc(String(e.message || e)) + '</div><pre style="white-space:pre-wrap;padding:10px"><code>' + esc(src) + "</code></pre>";
    });
  }
