  // Extra previewer registration: 17_preview_text.js
  function _registerWorkspaceTextPreviewers({ RWP, _rawFallback, _tableHtml, _mountTable, _wireTable }) {
    // ---------- CSV / TSV → sortable table ----------------------------------
    function _parseDelimited(text, delim) {
      // Quote-aware (RFC-4180-ish) parser: handles quoted fields with embedded
      // delimiters, quotes ("") and newlines.
      var rows = [], row = [], field = "", i = 0, inQ = false, n = text.length;
      while (i < n) {
        var ch = text[i];
        if (inQ) {
          if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } inQ = false; i++; continue; }
          field += ch; i++; continue;
        }
        if (ch === '"') { inQ = true; i++; continue; }
        if (ch === delim) { row.push(field); field = ""; i++; continue; }
        if (ch === "\r") { i++; continue; }
        if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
        field += ch; i++;
      }
      if (field.length || row.length) { row.push(field); rows.push(row); }
      return rows;
    }
    RWP.register({
      id: "csv", label: "CSV table", match: { ext: ["csv", "tsv"] }, applies: { ext: ["csv", "tsv"] }
    }, function (ctx) {
      try {
        var delim = /\.tsv$/i.test(ctx.name || "") ? "\t" : (((ctx.src || "").split("\n")[0] || "").indexOf("\t") >= 0 && (ctx.src || "").indexOf(",") < 0 ? "\t" : ",");
        var rows = _parseDelimited(ctx.src || "", delim);
        if (!rows.length) { _rawFallback(ctx); return; }
        var header = rows[0], data = rows.slice(1);
        _mountTable(ctx, _tableHtml(header, data, (ctx.name || "CSV") + " · " + data.length + " row" + (data.length === 1 ? "" : "s") + " × " + header.length + " col" + (header.length === 1 ? "" : "s")));
        _wireTable(ctx.box, header, data);
      } catch (e) { _rawFallback(ctx); }
    });

    // ---------- Jupyter notebook (.ipynb) -----------------------------------
    RWP.register({
      id: "ipynb", label: "Notebook", match: { ext: ["ipynb"] }, applies: { ext: ["ipynb"] },
      sniff: function (text, n) { return /\.ipynb$/i.test(n) || /"nbformat"\s*:/.test(String(text || "")); }
    }, function (ctx) {
      var nb; try { nb = JSON.parse(ctx.src); } catch (e) { return _rawFallback(ctx); }
      if (!nb || !Array.isArray(nb.cells)) { try { return ctx.switchTo("data"); } catch (e) {} return _rawFallback(ctx); }
      var out = ['<div style="padding:14px 18px;max-width:960px;margin:0 auto;color:var(--text-primary,#e3e5e8);line-height:1.5">'];
      nb.cells.forEach(function (c, idx) {
        var srcTxt = Array.isArray(c.source) ? c.source.join("") : (c.source || "");
        if (c.cell_type === "markdown") {
          var md = srcTxt;
          try { if (ctx.loadMarked) { /* best-effort async md */ } } catch (e) {}
          out.push('<div class="nb-md" style="margin:10px 0">' + (window.marked && marked.parse ? marked.parse(md) : ('<pre style="white-space:pre-wrap">' + esc(md) + '</pre>')) + '</div>');
        } else if (c.cell_type === "code") {
          out.push('<div style="margin:10px 0">' +
            '<div style="font-size:10px;color:var(--text-muted,#949ba4)">In [' + esc(c.execution_count == null ? " " : c.execution_count) + ']:</div>' +
            '<pre style="margin:2px 0;padding:8px 10px;background:var(--bg-elevated,#2b2d31);border-radius:4px;overflow:auto;white-space:pre"><code>' + esc(srcTxt) + '</code></pre>');
          (c.outputs || []).forEach(function (o) {
            var d = o.data || {};
            if (d["image/png"]) { out.push('<img style="max-width:100%;margin:4px 0" src="data:image/png;base64,' + String(d["image/png"]).replace(/\s+/g, "") + '">'); }
            else if (d["text/html"]) { out.push('<div style="margin:4px 0">' + (Array.isArray(d["text/html"]) ? d["text/html"].join("") : d["text/html"]) + '</div>'); }
            else if (d["text/plain"] || o.text) { var t = d["text/plain"] || o.text; out.push('<pre style="margin:2px 0;padding:6px 10px;white-space:pre-wrap;color:var(--text-muted,#949ba4)">' + esc(Array.isArray(t) ? t.join("") : t) + '</pre>'); }
            else if (o.ename) { out.push('<pre style="margin:2px 0;padding:6px 10px;white-space:pre-wrap;color:var(--color-danger,#ed4245)">' + esc(o.ename + ": " + (o.evalue || "")) + '</pre>'); }
          });
          out.push('</div>');
        }
      });
      out.push('</div>');
      ctx.box.innerHTML = out.join("");
      try { if (!window.marked && ctx.loadMarked) ctx.loadMarked().then(function () { /* re-render md on next open */ }); } catch (e) {}
    });

    // ---------- ini / toml / env / properties → key-value table -------------
    RWP.register({
      id: "kv", label: "Key–Value", match: { ext: ["ini", "toml", "env", "properties", "cfg", "conf"] }, applies: { ext: ["ini", "toml", "env", "properties", "cfg", "conf"] }
    }, function (ctx) {
      var lines = String(ctx.src || "").split(/\r?\n/);
      var section = "", rows = [];
      lines.forEach(function (ln) {
        var t = ln.trim();
        if (!t || /^[#;]/.test(t)) return;                       // blank / comment
        var m = /^\[(.+?)\]$/.exec(t);
        if (m) { section = m[1]; return; }                        // [section]
        var kv = /^([^=:]+)[=:](.*)$/.exec(t);
        if (kv) rows.push([section, kv[1].trim(), kv[2].trim()]);
      });
      if (!rows.length) { _rawFallback(ctx); return; }
      var hasSection = rows.some(function (r) { return r[0]; });
      var header = hasSection ? ["Section", "Key", "Value"] : ["Key", "Value"];
      var data = hasSection ? rows : rows.map(function (r) { return [r[1], r[2]]; });
      _mountTable(ctx, _tableHtml(header, data, (ctx.name || "config") + " · " + rows.length + " setting" + (rows.length === 1 ? "" : "s")));
    });

    // ---------- diff / patch → red/green unified diff -----------------------
    RWP.register({
      id: "diff", label: "Diff", match: { ext: ["diff", "patch"] }, applies: { ext: ["diff", "patch"] },
      sniff: function (text, n) { return /\.(diff|patch)$/i.test(n) || /^@@ .+ @@/m.test(String(text || "")); }
    }, function (ctx) {
      var html = String(ctx.src || "").split(/\r?\n/).map(function (ln) {
        var color = "", bg = "";
        if (/^\+\+\+|^---/.test(ln)) { color = "var(--text-muted,#949ba4)"; }
        else if (/^@@/.test(ln)) { color = "var(--accent,#5865f2)"; }
        else if (/^\+/.test(ln)) { color = "#2e7d32"; bg = "rgba(46,125,50,.10)"; }
        else if (/^-/.test(ln)) { color = "#c0392b"; bg = "rgba(192,57,43,.10)"; }
        return '<div style="padding:0 10px;white-space:pre-wrap;word-break:break-word;color:' + (color || "var(--text-primary,#e3e5e8)") + ';background:' + (bg || "transparent") + '">' + esc(ln || " ") + '</div>';
      }).join("");
      ctx.box.innerHTML = '<div style="overflow:auto;height:100%;background:var(--bg-primary,#1e1f22);font:12px/1.45 ui-monospace,monospace;padding:8px 0">' + html + '</div>';
    });

    // ---------- log → level-colored lines + filter --------------------------
    RWP.register({
      id: "log", label: "Log", match: { ext: ["log"] }, applies: { ext: ["log"] },
      sniff: function (text, n) {
        if (/\.log$/i.test(n)) return true;
        var s = String(text || "").slice(0, 4000);
        return (s.match(/\b(ERROR|WARN(ING)?|INFO|DEBUG|TRACE)\b/g) || []).length >= 4;
      }
    }, function (ctx) {
      var lines = String(ctx.src || "").split(/\r?\n/);
      function lineHtml(ln) {
        var c = "var(--text-primary,#e3e5e8)";
        if (/\bERROR|\bFATAL|\bSEVERE/.test(ln)) c = "#ed4245";
        else if (/\bWARN/.test(ln)) c = "#faa61a";
        else if (/\bINFO/.test(ln)) c = "#43b581";
        else if (/\bDEBUG|\bTRACE/.test(ln)) c = "var(--text-muted,#949ba4)";
        return '<div class="lv-line" style="padding:0 10px;white-space:pre-wrap;word-break:break-word;color:' + c + '">' + esc(ln || " ") + '</div>';
      }
      ctx.box.innerHTML =
        '<div style="display:flex;flex-direction:column;height:100%">' +
          '<div style="padding:6px 10px;border-bottom:1px solid var(--border,#3f4147)"><input class="lv-filter" placeholder="filter lines…" style="width:100%;box-sizing:border-box;background:var(--bg-elevated,#2b2d31);border:1px solid var(--border,#3f4147);border-radius:4px;color:var(--text-primary,#e3e5e8);font-size:12px;padding:4px 8px"></div>' +
          '<div class="lv-body" style="flex:1;min-height:0;overflow:auto;background:var(--bg-primary,#1e1f22);font:12px/1.45 ui-monospace,monospace;padding:6px 0">' + lines.map(lineHtml).join("") + '</div>' +
        '</div>';
      var inp = ctx.box.querySelector(".lv-filter"), bodyEl = ctx.box.querySelector(".lv-body");
      if (inp) inp.oninput = function () {
        var q = inp.value.toLowerCase();
        bodyEl.innerHTML = lines.filter(function (l) { return !q || l.toLowerCase().indexOf(q) >= 0; }).map(lineHtml).join("");
      };
    });

    // ---------- SRT / VTT → cue table ---------------------------------------
    RWP.register({
      id: "subtitles", label: "Subtitles", match: { ext: ["srt", "vtt"] }, applies: { ext: ["srt", "vtt"] }
    }, function (ctx) {
      var blocks = String(ctx.src || "").replace(/^WEBVTT.*\n/, "").split(/\r?\n\r?\n/);
      var rows = [];
      blocks.forEach(function (b) {
        var ls = b.split(/\r?\n/).filter(function (x) { return x.trim() !== ""; });
        if (!ls.length) return;
        var idx = "", timeLine = "", textStart = 0;
        if (/^\d+$/.test(ls[0].trim())) { idx = ls[0].trim(); timeLine = ls[1] || ""; textStart = 2; }
        else { timeLine = ls[0] || ""; textStart = 1; }
        var tm = /(\d{1,2}:\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})/.exec(timeLine);
        if (!tm) return;
        rows.push([idx || String(rows.length + 1), tm[1], tm[2], ls.slice(textStart).join(" ")]);
      });
      if (!rows.length) { _rawFallback(ctx); return; }
      _mountTable(ctx, _tableHtml(["#", "Start", "End", "Text"], rows, (ctx.name || "subtitles") + " · " + rows.length + " cue" + (rows.length === 1 ? "" : "s")));
    });

    // ---------- GeoJSON → feature tree --------------------------------------
    RWP.register({
      id: "geojson", label: "GeoJSON",
      match: function (n) { return /\.geojson$/i.test(n); },
      applies: { ext: ["geojson", "json"] },
      sniff: function (text, n) {
        if (!/\.(geo)?json$/i.test(n)) return false;
        var s = String(text || "");
        if (s.indexOf("FeatureCollection") < 0 && s.indexOf('"geometry"') < 0) return false;
        try { var j = JSON.parse(s); return !!(j && (j.type === "FeatureCollection" || j.type === "Feature" || (j.features && j.features.length))); } catch (e) { return false; }
      }
    }, function (ctx) {
      var j; try { j = JSON.parse(ctx.src); } catch (e) { return _rawFallback(ctx); }
      var feats = (j && j.features) || (j && j.type === "Feature" ? [j] : []);
      var rows = feats.map(function (f, i) {
        var g = f.geometry || {}, p = f.properties || {};
        var name = p.name || p.title || p.id || ("#" + (i + 1));
        var np = (g.type === "Point") ? ((g.coordinates || []).join(", ")) : (g.coordinates ? "(" + (JSON.stringify(g.coordinates).length) + " coord bytes)" : "");
        return [String(i + 1), name, g.type || "", np, Object.keys(p).length + " prop(s)"];
      });
      _mountTable(ctx, _tableHtml(["#", "Name", "Geometry", "Coords", "Props"], rows,
        (ctx.name || "GeoJSON") + " · " + feats.length + " feature" + (feats.length === 1 ? "" : "s")));
    });

    // ---------- OpenAPI / Swagger (sniff) → endpoint list -------------------
    function _tryParseYamlJson(text) {
      var s = String(text || "");
      try { return JSON.parse(s); } catch (e) {}
      // Minimal top-level YAML key probe is enough for sniff; full parse not done
      // client-side. Return null → caller uses sniff regex only.
      return null;
    }
    RWP.register({
      id: "openapi", label: "OpenAPI",
      applies: { ext: ["yaml", "yml", "json"] },
      sniff: function (text, n) {
        if (!/\.(ya?ml|json)$/i.test(n)) return false;
        return /(^|\n)\s*(openapi|swagger)\s*:/.test(String(text || "")) || /"(openapi|swagger)"\s*:/.test(String(text || ""));
      }
    }, function (ctx) {
      var j = _tryParseYamlJson(ctx.src);
      if (j && j.paths) {
        var rows = [];
        Object.keys(j.paths).forEach(function (p) {
          var ops = j.paths[p] || {};
          Object.keys(ops).forEach(function (m) {
            if (["get", "post", "put", "delete", "patch", "head", "options"].indexOf(m) < 0) return;
            var op = ops[m] || {};
            rows.push([m.toUpperCase(), p, op.summary || op.operationId || ""]);
          });
        });
        var title = (j.info && j.info.title) || "API";
        var ver = (j.info && j.info.version) || "";
        _mountTable(ctx, _tableHtml(["Method", "Path", "Summary"], rows, title + (ver ? (" v" + ver) : "") + " · " + rows.length + " operation" + (rows.length === 1 ? "" : "s")));
      } else {
        // YAML spec (not parsed client-side) → show raw with a hint banner.
        ctx.box.innerHTML = '<div style="padding:6px 12px;font-size:11px;color:var(--text-muted,#949ba4)">OpenAPI/Swagger spec (YAML) — showing source; JSON specs render as an endpoint table.</div>';
        var pre = document.createElement("pre"); pre.style.cssText = "margin:0;padding:0 12px 12px;white-space:pre;overflow:auto;color:var(--text-primary,#e3e5e8);font:12px/1.5 ui-monospace,monospace";
        pre.textContent = ctx.src || ""; ctx.box.appendChild(pre);
      }
    });

    // ---------- JSON Schema (sniff) → field tree ----------------------------
    RWP.register({
      id: "jsonschema", label: "JSON Schema",
      applies: { ext: ["json"] },
      sniff: function (text, n) { return /\.json$/i.test(n) && /"\$schema"\s*:/.test(String(text || "")); }
    }, function (ctx) {
      var j; try { j = JSON.parse(ctx.src); } catch (e) { return _rawFallback(ctx); }
      var rows = [];
      (function walk(node, prefix, requiredSet) {
        if (!node || typeof node !== "object") return;
        var props = node.properties || {};
        Object.keys(props).forEach(function (k) {
          var pdef = props[k] || {};
          var req = requiredSet && requiredSet.indexOf(k) >= 0;
          rows.push([(prefix ? prefix + "." : "") + k, pdef.type || (pdef.$ref ? "ref" : (pdef.enum ? "enum" : "")), req ? "yes" : "", pdef.description || ""]);
          if (pdef.type === "object" && pdef.properties) walk(pdef, (prefix ? prefix + "." : "") + k, pdef.required || []);
        });
      })(j, "", j.required || []);
      if (!rows.length) { try { return ctx.switchTo("data"); } catch (e) {} return _rawFallback(ctx); }
      _mountTable(ctx, _tableHtml(["Field", "Type", "Required", "Description"], rows, (j.title || ctx.name || "JSON Schema")));
    });

    // ---------- Dependency manifests ----------------------------------------
    // package.json / pyproject.toml / Cargo.toml / pom.xml / requirements.txt →
    // a dependency table (+ scripts for package.json). match by filename; sniff
    // re-confirms content so a misc file isn't hijacked.
    RWP.register({
      id: "deps", label: "Dependencies",
      match: function (n) {
        var b = String(n || "").split("/").pop().toLowerCase();
        return b === "package.json" || b === "pyproject.toml" || b === "cargo.toml" ||
               b === "pom.xml" || b === "requirements.txt";
      },
      applies: function (n) {
        var b = String(n || "").split("/").pop().toLowerCase();
        return b === "package.json" || b === "pyproject.toml" || b === "cargo.toml" ||
               b === "pom.xml" || b === "requirements.txt";
      }
    }, function (ctx) {
      var b = String(ctx.name || "").split("/").pop().toLowerCase();
      var rows = [], scripts = [];
      try {
        if (b === "package.json") {
          var pj = JSON.parse(ctx.src);
          ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].forEach(function (g) {
            Object.keys(pj[g] || {}).forEach(function (k) { rows.push([k, pj[g][k], g.replace("Dependencies", "")]); });
          });
          Object.keys(pj.scripts || {}).forEach(function (s) { scripts.push([s, pj.scripts[s]]); });
        } else if (b === "requirements.txt") {
          String(ctx.src || "").split(/\r?\n/).forEach(function (ln) {
            var t = ln.trim(); if (!t || /^#/.test(t)) return;
            var m = /^([A-Za-z0-9_.\-]+)\s*([<>=!~]=?.*)?$/.exec(t);
            if (m) rows.push([m[1], (m[2] || "").trim(), "pip"]);
          });
        } else if (b === "cargo.toml" || b === "pyproject.toml") {
          // Minimal TOML dep scrape: lines under a [*dependencies*] table.
          var sect = "", lines = String(ctx.src || "").split(/\r?\n/);
          lines.forEach(function (ln) {
            var t = ln.trim(); if (!t || /^#/.test(t)) return;
            var sm = /^\[(.+?)\]$/.exec(t); if (sm) { sect = sm[1]; return; }
            if (/dependencies/i.test(sect)) {
              var kv = /^([A-Za-z0-9_.\-]+)\s*=\s*(.+)$/.exec(t);
              if (kv) rows.push([kv[1], kv[2].replace(/^["']|["']$/g, ""), sect]);
            }
          });
        } else if (b === "pom.xml") {
          var re = /<dependency>([\s\S]*?)<\/dependency>/g, m2;
          while ((m2 = re.exec(ctx.src || ""))) {
            var blk = m2[1];
            var gid = (/<groupId>(.*?)<\/groupId>/.exec(blk) || [])[1] || "";
            var aid = (/<artifactId>(.*?)<\/artifactId>/.exec(blk) || [])[1] || "";
            var ver = (/<version>(.*?)<\/version>/.exec(blk) || [])[1] || "";
            rows.push([(gid ? gid + ":" : "") + aid, ver, "maven"]);
          }
        }
      } catch (e) { return _rawFallback(ctx); }
      if (!rows.length && !scripts.length) { try { return ctx.switchTo("data"); } catch (e) {} return _rawFallback(ctx); }
      var html = _tableHtml(["Package", "Version", "Group"], rows, (ctx.name || "manifest") + " · " + rows.length + " dependenc" + (rows.length === 1 ? "y" : "ies"));
      if (scripts.length) {
        html = _tableHtml(["Script", "Command"], scripts, "scripts") +
          '<div style="height:10px"></div>' + html;
      }
      ctx.box.innerHTML = '<div style="display:flex;flex-direction:column;height:100%;gap:0">' + html + '</div>';
    });
  }
