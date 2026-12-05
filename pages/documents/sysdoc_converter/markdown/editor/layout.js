export function createShell(ctx) {return AppUI.createApp({
    id: ctx.pageId, title: ctx.pageTitle,
    menu:ctx.menu,
    onAction: (menuName, id) => ctx.action(async () => {
      const actions = {
        open: () => (ctx.openFilePicker ? ctx.openFilePicker() : (function () {
          const path=ctx.el('md-path').value.trim();if(path)return ctx.saveBefore(()=>ctx.open(path));
          const dialog=AppUI.components.Dialog.prompt('Markdown file path','',value=>{
            if(value?.trim()&&!ctx.scope.destroyed)ctx.action(()=>ctx.saveBefore(()=>ctx.open(value.trim())))();
          });ctx.scope.add(()=>AppUI.components.Dialog.close(dialog));
        })()),
        download: () => (ctx.downloadMarkdown ? ctx.downloadMarkdown() : ctx.save()),
        save:ctx.save,
        save_origin: async () => {
          const origin = ctx.state.origin;
          if (!origin) return;
          const generation=ctx.state.generation,text=ctx.editor.getValue();
          await ctx.save();
          if(ctx.scope.destroyed||generation!==ctx.state.generation||ctx.state.origin!==origin||text!==ctx.editor.getValue())return;
          const headers = {'Content-Type': 'text/markdown'};
          if (origin.user) headers['X-User'] = origin.user;
          const response = await fetch(origin.url, {method: 'PUT', headers, body:text,signal:ctx.scope.signal});
          if (!response.ok) throw new Error('Could not save to file storage (' + response.status + ')');
          if(ctx.scope.destroyed||generation!==ctx.state.generation||ctx.state.origin!==origin)return;
          ctx.notify('Saved to file storage: ' + origin.name, 'success');
        },
        save_copy: () => ctx.workspace.saveCopy(),
        export: ctx.exportDocument,
        live_editor: () => ctx.navigateEditor(SysDocRuntime.url('live'), false),
        files: ctx.workspace?.showFiles,
        documents: ctx.workspace?.listDocuments,
        blog: ctx.workspace?.listPosts,
        undo: () => ctx.editor.undo(),
        redo: () => ctx.editor.redo(),
        writing_tools: ctx.workspace?.showTools,
        slides: ctx.workspace?.showSlides,
        graph: ctx.workspace?.showGraph,
        compare: ctx.workspace?.showCompare,
        versions: ctx.workspace?.showVersions,
        preview: () => document.querySelector('[data-tab-id="preview"]')?.click(),
        refresh_preview: ctx.preview,
        left: () => ctx.shell.toggleLeftSidebar(),
        right: () => ctx.shell.toggleRightSidebar(),
      };
      const handler = actions[id] || ctx.options.onAction?.(menuName, id);
      if (typeof handler === 'function') await handler();
    })(),
    leftSidebar: {width: 240, tabs: [{id: 'outline', label: 'Outline', active: true, render: container => {
      container.innerHTML = '<div class="md-outline-filter"><input id="md-outline-search" type="search" placeholder="Filter headings…" aria-label="Filter outline headings"></div><div id="nds-chapters-list"></div>';
      return ctx.outline.mount(container);
    }}, ctx.files.tab]},
    rightSidebar: {width: 460, tabs: [
      {id: 'ai', label: 'AI', type: 'ai-sidebar', config: {
      surface: true,                 // Phase-2: unified AppUIChatSurface
      title: 'Document Assistant',
      purpose: 'chat', llmUrl: '/api/llm', backend: 'kiro',
      suggestedTools: [{name: 'doc_structure.workspace_call', description: 'Work with the selected database workspace'}],
      context: () => JSON.stringify({source: ctx.state.source, path: ctx.state.path, unsaved: ctx.state.dirty,
        selection: ctx.editor?.getSelection() || '', markdown: (ctx.editor?.getValue() || '').slice(0, 24000),
        instruction: 'Prefer proposing edits to the current buffer. For requested database operations, use doc_structure.workspace_call with the source dbPath when present.'}),
    }}]},
    content: {body: {render: container => {
      container.innerHTML = '<div class="md-controls"><div class="md-document-line"><strong id="md-title"></strong><span id="md-binding">Markdown document</span><span id="md-wordcount" class="md-wordcount" aria-live="polite"></span><a id="md-output" hidden></a></div>' +
        '<input id="md-path" aria-label="Markdown file path" placeholder="Open or save a Markdown file"></div>' +
        // Split: Markdown source editor (left) | live preview (right) — rendered
        // in the CONTENT area (like the PlantUML previewer), not a sidebar tab.
        '<div class="nds-workspace md-split">' +
        '<div class="nds-editor md-editor-pane"><div id="nds-editor-area"></div></div>' +
        '<div class="md-split-resize" id="md-split-resize" role="separator" aria-orientation="vertical" title="Drag to resize"></div>' +
        '<div class="md-preview-pane md-preview-panel">' +
        '<div class="md-preview-toolbar"><label>Scope <select id="md-preview-scope" aria-label="Preview scope"><option value="document">Full document</option><option value="section">Current section / slide</option></select></label><button id="md-refresh" type="button">Refresh</button><span id="md-preview-status">Preview</span></div>' +
        '<iframe id="md-preview" title="Document preview" sandbox="allow-same-origin"></iframe>' +
        '</div>' +
        '</div>';
      ctx.el('md-title').textContent = ctx.pageTitle;
      ctx.editor = CodeMirror(ctx.el('nds-editor-area'), {mode: {name: 'yaml-frontmatter', base: 'gfm'}, lineNumbers: true, lineWrapping: true, tabSize: 2,
        extraKeys: {'Ctrl-S': ctx.action(ctx.save), 'Cmd-S': ctx.action(ctx.save)}});
      // Draggable splitter between the editor and preview panes (persisted %).
      const cleanupPreview=ctx.previewPane.mount(container);
      const ownedEditor=ctx.editor;
      const contentScope=AppUI.services.lifecycle.createScope();ctx.scope.add(()=>contentScope.destroy());contentScope.add(cleanupPreview);
      const onChange=() => {
        ctx.state.dirty = true; ctx.state.revision++; ctx.updateOutline(); ctx.updateWordCount();
        clearTimeout(ctx.previewTimer); ctx.previewTimer = setTimeout(ctx.preview, 250);
        ctx.status('Unsaved Markdown');
      };
      ownedEditor.on('change',onChange);contentScope.add(()=>ownedEditor.off('change',onChange));
      let lastSection = '';
      const onCursor=() => {
        ctx.highlightOutline();
        if (ctx.el('md-preview-scope')?.value !== 'section') return;
        const source = ctx.previewSource(ctx.editor.getValue());
        if (source === lastSection) return;
        lastSection = source; ctx.state.revision++;
        clearTimeout(ctx.previewTimer); ctx.previewTimer = setTimeout(ctx.preview, 250);
      };
      ownedEditor.on('cursorActivity',onCursor);contentScope.add(()=>ownedEditor.off('cursorActivity',onCursor));
      contentScope.add(()=>clearTimeout(ctx.previewTimer));
      contentScope.listen(ctx.el('md-path'),'keydown',event => { if (event.key === 'Enter') ctx.action(() => ctx.saveBefore(() => ctx.open(ctx.el('md-path').value.trim())))(); });
      const host = {editor:ctx.editor, state:ctx.state, call:ctx.call, loadSource:ctx.loadSource, save:ctx.save, saveBefore:ctx.saveBefore, status:ctx.status, action:ctx.action, normalizePath:ctx.normalizePath};
      ctx.workspace = SysDocWorkspace.mount(host);
      contentScope.add(ctx.workspace.destroy);
      ctx.options.setup?.(host);
      return ()=>contentScope.destroy();
    }}}, statusbar: true,
  });}
