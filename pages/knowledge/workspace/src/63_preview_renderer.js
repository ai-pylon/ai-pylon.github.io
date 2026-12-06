  // Renderer dispatch and plugin context, independent of preview layout.
  function _createPreviewRenderer({ box, name, path, _plugin, _frontmatterArgs, showDocHtml, fail, api, sshUrl, loadMarked, _mdToHtmlUml, _renderPlantumlBlocks, _renderPlantumlWhole, _renderZipTree, _renderZipTable, _resolveRenderer, _loadingHtml, getSource, supersedeDiagrams }) {
    function renderWith(mode) {
      var src = getSource() || "";
      supersedeDiagrams();   // supersede any in-flight diagram fetches from a prior render
      // RESET the preview box's inline style to its default each render — a
      // table/JSON previewer may have mutated it to a bounded flex column (to pin
      // its scrollbar to the pane); switching to another previewer must start
      // from the plain scroll box again so e.g. markdown/sysdoc lay out normally.
      try {
        if (box && box.style && box.id === "ws-prevbox") {
          box.style.display = ""; box.style.flexDirection = ""; box.style.overflow = "auto";
        }
      } catch (e) {}
      // Show the loading indicator while the renderer works (markdown/PlantUML
      // diagram fetch, sysdoc HTML mount, etc. can take a moment).
      if (box) box.innerHTML = _loadingHtml("Rendering…");
      var plugin = _plugin(mode) || _plugin("raw");
      // DATA-DRIVEN frontmatter forwarding: if the chosen previewer declares a
      // `frontmatterArgs` allow-list (array of keys), parse the file's own YAML
      // frontmatter and expose the requested keys as ctx.fmArgs. A previewer
      // (e.g. sysdoc) merges these into its converter request so a doc's own
      // `template:`/`theme:`/`marp:` reach the converter — explicit Options/URL
      // args still take precedence (the plugin overlays them after fmArgs).
      var _fmArgs = {};
      try {
        if (plugin && plugin.frontmatterArgs && typeof _frontmatterArgs === "function") {
          _fmArgs = _frontmatterArgs(src, plugin.frontmatterArgs) || {};
        }
      } catch (e) { _fmArgs = {}; }
      var ctx = {
        src: src, name: name, path: path, box: box,
        showDocHtml: showDocHtml, fail: fail, api: api, sshUrl: sshUrl,
        loadMarked: loadMarked, mdToHtmlUml: _mdToHtmlUml,
        renderPlantumlBlocks: _renderPlantumlBlocks, renderPlantumlWhole: _renderPlantumlWhole,
        switchTo: renderWith,
        // Parsed frontmatter args (per the plugin's frontmatterArgs allow-list).
        fmArgs: _fmArgs,
        // Archive (zip tree) previewer helper — rendering only; the entry list
        // comes from the backend (/v1/vfs/list_archive), not client parsing.
        _renderZipTree: _renderZipTree,
        _renderZipTable: _renderZipTable
      };
      // Resolve the render fn via the registry (built-in fn, a `kind` alias, or
      // a lazy-loaded `renderUrl` for a server-declared previewer). Fall back to
      // the raw renderer if the chosen previewer has no resolvable renderer.
      var _render = _resolveRenderer(plugin);
      if (typeof _render !== "function") { _render = _resolveRenderer(_plugin("raw")); }
      try { _render(ctx); }
      catch (e) { fail("preview failed: " + e.message); }
    }
    return renderWith;
  }
