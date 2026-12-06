  // Extra previewer registration: 19_preview3_diagrams.js
  function _registerWorkspaceDiagramPreviewers({ RWP, _rawFallback, _loadLib }) {
    if (window.RemoteWsDiagrams && typeof window.RemoteWsDiagrams.register === "function") {
      var MERMAID_CDN = "/dependencies/mermaid/dist/mermaid.min.js";   // offline copy (dependencies/dependencies.json)
      window.RemoteWsDiagrams.register({
        id: "mermaid", label: "Mermaid", langs: ["mermaid", "mmd"],
        render: function (src) {
          return _loadLib(MERMAID_CDN, "mermaid").then(function (mermaid) {
            try { mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" }); } catch (e) {}
            var id = "mmd" + Math.random().toString(36).slice(2);
            // mermaid v10 render returns a Promise<{svg}>.
            return Promise.resolve(mermaid.render(id, String(src || ""))).then(function (r) {
              return { svg: (r && r.svg) || "" };
            });
          });
        }
      });
      // A whole-file .mmd previewer that renders via the DiagramRegistry.
      // Reuses the cross-session uml render cache (#11): a reopen of the same
      // .mmd source skips the mermaid lib load + re-render.
      RWP.register({ id: "mmd", label: "Mermaid", match: { ext: ["mmd", "mermaid"] }, applies: { ext: ["mmd", "mermaid"] } },
        function (ctx) {
          ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Rendering diagram…</div>';
          var reg = window.RemoteWsDiagrams;
          var r = reg && reg.get && reg.get("mermaid");
          if (!r || typeof r.render !== "function") { _rawFallback(ctx); return; }
          var _cacheKey = (typeof _umlKey === "function") ? ("mermaid\u0000" + _umlKey(ctx.src, "")) : null;
          var _hit = (_cacheKey && typeof _umlCacheGet === "function") ? _umlCacheGet(_cacheKey) : null;
          if (_hit != null) { ctx.box.innerHTML = '<div class="fs-md-uml" style="padding:10px">' + _hit + '</div>'; return; }
          Promise.resolve(r.render(ctx.src, "")).then(function (j) {
            var svg = (j && j.svg) || "";
            if (svg && _cacheKey && typeof _umlCacheSet === "function") { try { _umlCacheSet(_cacheKey, svg); } catch (e) {} }
            ctx.box.innerHTML = '<div class="fs-md-uml" style="padding:10px">' + svg + '</div>';
          }).catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="color:var(--color-danger,#ed4245);padding:10px">mermaid failed: ' + esc(String(e.message || e)) + '</div>'; });
        });

      // Graphviz / DOT via viz.js (offline copy). ```dot / ```graphviz blocks + .dot/.gv.
      var VIZ_CDN = "/dependencies/viz/dist/viz-global.js";
      function _vizRender(src) {
        return _loadLib(VIZ_CDN, "Viz").then(function () {
          return window.Viz.instance().then(function (viz) {
            var el = viz.renderSVGElement(String(src || ""));
            return { svg: el && el.outerHTML ? el.outerHTML : "" };
          });
        });
      }
      window.RemoteWsDiagrams.register({
        id: "graphviz", label: "Graphviz (DOT)", langs: ["dot", "graphviz", "gv"],
        render: function (src) { return _vizRender(src); }
      });
      RWP.register({ id: "dot", label: "Graphviz (DOT)", match: { ext: ["dot", "gv"] }, scoped: true },
        function (ctx) {
          ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Rendering diagram…</div>';
          var _ck = (typeof _umlKey === "function") ? ("graphviz\u0000" + _umlKey(ctx.src, "")) : null;
          var _hit = (_ck && typeof _umlCacheGet === "function") ? _umlCacheGet(_ck) : null;
          if (_hit != null) { ctx.box.innerHTML = '<div class="fs-md-uml" style="padding:10px">' + _hit + '</div>'; return; }
          _vizRender(ctx.src).then(function (j) {
            var svg = (j && j.svg) || "";
            if (svg && _ck && typeof _umlCacheSet === "function") { try { _umlCacheSet(_ck, svg); } catch (e) {} }
            ctx.box.innerHTML = '<div class="fs-md-uml" style="padding:10px">' + svg + '</div>';
          }).catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="color:var(--color-danger,#ed4245);padding:10px">graphviz failed: ' + esc(String(e.message || e)) + '</div>'; });
        });
    }
  }
