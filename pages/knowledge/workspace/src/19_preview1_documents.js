  // Extra previewer registration: 19_preview1_documents.js
  function _registerWorkspaceDocumentPreviewers({ RWP, _rawFallback, _loadLib, _tableHtml, _mountTable, _wireTable }) {
    // ---------- Rich Text (.txt/.text/.nfo) with AUTO-LINK detection -------
    function _linkifyText(s) {
      var safe = (typeof esc === "function") ? esc(s) : String(s == null ? "" : s);
      safe = safe.replace(/\b((?:https?:\/\/|www\.)[^\s<]+[^\s<.,;:!?)\]}'"])/g, function (u) {
        var href = /^www\./i.test(u) ? ("http://" + u) : u;
        return '<a href="' + href + '" target="_blank" rel="noopener" style="color:var(--accent,#5865f2)">' + u + '</a>';
      });
      safe = safe.replace(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, function (e) {
        return '<a href="mailto:' + e + '" style="color:var(--accent,#5865f2)">' + e + '</a>';
      });
      return safe;
    }
    RWP.register({
      id: "text", label: "Rich Text", match: { ext: ["txt", "text", "nfo", "me", "readme"] }, scoped: true
    }, function (ctx) {
      _mountTable(ctx, '<pre style="flex:1 1 auto;min-height:0;white-space:pre-wrap;word-break:break-word;padding:14px 18px;margin:0;' +
        'font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--text-primary,#e3e5e8);' +
        'overflow:auto">' + _linkifyText(ctx.src || "") + '</pre>');
    });

    // ---------- Font specimen (.ttf/.otf/.woff/.woff2) --------------------
    RWP.register({
      id: "font", label: "Font specimen", archive: true, match: { ext: ["ttf", "otf", "woff", "woff2"] }
    }, function (ctx) {
      var raw = ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(ctx.path));
      var fam = "wsfont_" + Math.random().toString(36).slice(2);
      ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Loading font…</div>';
      try {
        var ff = new FontFace(fam, 'url("' + raw + '")');
        ff.load().then(function (loaded) {
          try { document.fonts.add(loaded); } catch (e) {}
          var sizes = [12, 16, 20, 28, 40, 56, 72], pangram = "The quick brown fox jumps over the lazy dog";
          var rows = sizes.map(function (s) { return '<div style="font-family:\'' + fam + '\';font-size:' + s + 'px;line-height:1.3;margin:6px 0;color:var(--text-primary,#e3e5e8)">' + esc(s + "px — " + pangram) + '</div>'; }).join("");
          var glyphs = '<div style="font-family:\'' + fam + '\';font-size:22px;letter-spacing:2px;margin-top:14px;color:var(--text-primary,#e3e5e8);word-break:break-all">' + esc("ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 &?!@#$%") + '</div>';
          ctx.box.innerHTML = '<div style="padding:16px 20px;overflow:auto;max-height:100%">' +
            '<div style="font-size:11px;color:var(--text-muted,#949ba4);margin-bottom:8px">' + esc(ctx.name || "font") + '</div>' + rows + glyphs + '</div>';
        }).catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">could not load font: ' + esc(e.message || e) + '</div>'; });
      } catch (e) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">FontFace unavailable</div>'; }
    });

    // ---------- PDF via pdf.js (CDN) --------------------------------------
    RWP.register({
      id: "pdfjs", label: "PDF", archive: true, match: { ext: ["pdf"] },
      sniffBytes: function (b64) { return String(b64 || "").slice(0, 6) === "JVBERi"; }
    }, function (ctx) {
      var PDFJS_CDN = "/dependencies/pdfjs/build/pdf.min.js";      // offline copy (dependencies/dependencies.json)
      var WORKER_CDN = "/dependencies/pdfjs/build/pdf.worker.min.js";
      var raw = ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(ctx.path));
      ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Loading PDF…</div>';
      _loadLib(PDFJS_CDN, "pdfjsLib").then(function () {
        var pdfjs = window.pdfjsLib; try { pdfjs.GlobalWorkerOptions.workerSrc = WORKER_CDN; } catch (e) {}
        // isEvalSupported:false - pdf.js 3.x (the vendored build) runs font code through eval otherwise: a crafted
        // PDF could execute script (CVE-2024-4367); 4.x fixes it but ships ES modules only
        return pdfjs.getDocument({ url: raw, isEvalSupported: false }).promise.then(function (pdf) {
          ctx.box.innerHTML = '<div id="ws-pdf" style="padding:10px;overflow:auto;max-height:100%;text-align:center"></div>';
          var host = ctx.box.querySelector("#ws-pdf"), max = Math.min(pdf.numPages, 20), chain = Promise.resolve();
          for (var p = 1; p <= max; p++) (function (pn) {
            chain = chain.then(function () {
              return pdf.getPage(pn).then(function (page) {
                var vp = page.getViewport({ scale: 1.3 });
                var cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
                cv.style.cssText = "max-width:100%;margin:6px auto;display:block;box-shadow:0 1px 4px rgba(0,0,0,.3)"; host.appendChild(cv);
                return page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
              });
            });
          })(p);
          if (pdf.numPages > max) chain = chain.then(function () { var d = document.createElement("div"); d.className = "ws-hint"; d.textContent = "… " + (pdf.numPages - max) + " more pages"; host.appendChild(d); });
          return chain;
        });
      }).catch(function (e) { try { ctx.switchTo("sysdoc"); } catch (x) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">PDF render failed: ' + esc(e.message || e) + '</div>'; } });
    });

    // ---------- XLSX / spreadsheets via SheetJS (CDN) ---------------------
    RWP.register({
      id: "xlsx", label: "Spreadsheet", archive: true, match: { ext: ["xlsx", "xls", "xlsm", "xlsb", "xltx", "xltm", "ods"] }
    }, function (ctx) {
      var XLSX_CDN = "/dependencies/xlsx/dist/xlsx.full.min.js";
      var raw = ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(ctx.path));
      ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Loading spreadsheet…</div>';
      _loadLib(XLSX_CDN, "XLSX").then(function () {
        return fetch(raw, { credentials: "same-origin" }).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
          var wb = window.XLSX.read(new Uint8Array(buf), { type: "array" }), names = wb.SheetNames || [];
          if (!names.length) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">empty workbook</div>'; return; }
          function renderSheet(nm) {
            var aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, defval: "" });
            var header = aoa.length ? aoa[0].map(function (c) { return String(c); }) : [];
            var data = aoa.slice(1).map(function (r) { return r.map(function (c) { return c == null ? "" : c; }); });
            var bodyHost = ctx.box.querySelector("#ws-xlsx-body");
            bodyHost.innerHTML = _tableHtml(header, data, nm + " · " + data.length + " rows"); _wireTable(bodyHost, header, data);
          }
          var tabs = names.map(function (n, i) { return '<button type="button" class="ws-xlsx-tab" data-sheet="' + esc(n) + '" style="font-size:11px;padding:3px 10px;cursor:pointer;border:1px solid var(--border,#3f4147);background:' + (i === 0 ? "var(--accent,#5865f2)" : "var(--bg-elevated,#2b2d31)") + ';color:var(--text-primary,#e3e5e8);border-radius:4px 4px 0 0">' + esc(n) + '</button>'; }).join("");
          _mountTable(ctx, '<div style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column"><div style="flex:0 0 auto;display:flex;gap:3px;padding:6px 8px 0;flex-wrap:wrap">' + tabs + '</div><div id="ws-xlsx-body" style="flex:1;min-height:0;overflow:auto"></div></div>');
          [].slice.call(ctx.box.querySelectorAll(".ws-xlsx-tab")).forEach(function (b) { b.onclick = function () { [].slice.call(ctx.box.querySelectorAll(".ws-xlsx-tab")).forEach(function (x) { x.style.background = "var(--bg-elevated,#2b2d31)"; }); b.style.background = "var(--accent,#5865f2)"; renderSheet(b.getAttribute("data-sheet")); }; });
          renderSheet(names[0]);
        });
      }).catch(function (e) { try { ctx.switchTo("sysdoc"); } catch (x) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">spreadsheet render failed: ' + esc(e.message || e) + '</div>'; } });
    });

    // ---------- 3GPP / RAN config (.mo/.cfg/.bulkcm) → MO attribute table --
    RWP.register({
      id: "ranconfig", label: "RAN config", match: { ext: ["mo", "cfg", "bulkcm"] }, applies: { ext: ["mo", "cfg", "bulkcm", "xml"] },
      sniff: function (text, n) { var s = String(text || "").slice(0, 4000); return /\.(mo|bulkcm)$/i.test(n) || /<(configData|managedObject|vsDataContainer)\b/.test(s) || /\b(MeContext|ManagedElement|ENBFunction|GNBCUCPFunction|NRCellCU)\b/.test(s); }
    }, function (ctx) {
      var s = String(ctx.src || ""), rows = [], curMo = "(root)";
      var attrRe = /<(?:[\w:]*)?(?:attr|p)[^>]*\bname="([^"]*)"[^>]*>([\s\S]*?)<\/(?:[\w:]*)?(?:attr|p)>/;
      var moTagRe = /\b(?:class|id)="([^"]+)"/;
      s.split(/\n/).forEach(function (ln) {
        var moM = /<[\w:]*(managedObject|vsDataContainer|MeContext|ManagedElement|[A-Za-z]+Function|NR[A-Za-z]+Cell[A-Za-z]*)\b/.exec(ln);
        if (moM) { var idM = moTagRe.exec(ln); curMo = moM[1] + (idM ? ("=" + idM[1]) : ""); }
        var aM = attrRe.exec(ln);
        if (aM) { rows.push([curMo, aM[1], aM[2].replace(/<[^>]+>/g, "").trim()]); }
        else { var kv = /^\s*([A-Za-z_][\w.\-]*)\s*[:=]\s*(.+?)\s*$/.exec(ln); if (kv && !/^</.test(ln)) rows.push([curMo, kv[1], kv[2]]); }
      });
      if (!rows.length) { _rawFallback(ctx); return; }
      _mountTable(ctx, _tableHtml(["MO", "Attribute", "Value"], rows, (ctx.name || "RAN config") + " · " + rows.length + " attribute" + (rows.length === 1 ? "" : "s")));
      _wireTable(ctx.box, ["MO", "Attribute", "Value"], rows);
    });
  }
