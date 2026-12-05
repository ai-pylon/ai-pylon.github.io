export function loadSource(ctx,path, content, source = {kind: 'file'}) {
    if(ctx.scope?.destroyed)return;
    ctx.state.origin = null;
    ctx.state.source = source; ctx.state.snapshot = content;
    ctx.el('md-output').hidden = true;
    ctx.state.generation++; ctx.state.path = path;
    ctx.editor.setValue(content); ctx.editor.clearHistory(); ctx.state.dirty = false;
    ctx.el('md-path').value = path;
    ctx.el('md-path').placeholder = source.kind === 'file' ? 'Markdown file path' : 'Path for a Markdown copy / Office export';
    if (ctx.el('md-preview-scope')) {
      const meta = ctx.binding(content);
      ctx.el('md-preview-scope').value = meta.output === 'docx' || content.length > 12000 ? 'section' : 'document';
    }
    ctx.updateOutline();
    ctx.updateWordCount();
    ctx.options.onSourceLoaded?.(ctx.state);
    ctx.workspace?.record(content);
    ctx.status('Opened ' + path);
    const url = new URL(location.href);
    ['path','doc','node','post','source'].forEach(key => url.searchParams.delete(key));
    if (source.kind === 'file') {
      // Persist via the fleet AppUIRouter param (appui.sysdoc_md.file) — single
      // param; the legacy ?path= is deleted above and never re-written. router.set
      // rewrites the URL itself (falls back to a manual replaceState if the appui
      // router bundle hasn't loaded yet).
      const _r = ctx._getMdRouter();
      if (_r) _r.set('file', path, { replace: true, silent: true });
      else { url.searchParams.set('appui.sysdoc_md.file', path); history.replaceState(null, '', url); }
      return;
    }
    if (source.kind === 'node') { url.searchParams.set('doc', source.doc); url.searchParams.set('node', source.id); }
    if (source.kind === 'blog') url.searchParams.set('post', source.name);
    history.replaceState(null, '', url);
  }

export async function open(ctx,path) {
    if (/\.(docx?|pptx?)$/i.test(path)) return ctx.navigateEditor(SysDocRuntime.url('live', path), false);
    path = ctx.normalizePath(path);
    if(ctx.scope?.destroyed)return;
    ctx.openController?.abort();const controller=new AbortController();ctx.openController=controller;
    ctx.scope.add(()=>controller.abort());const generation=ctx.state.generation;
    let result;
    try {result=await ctx.call('file.read',{path},{signal:controller.signal});}
    catch(error){if(controller.signal.aborted)return;throw error;}
    if(ctx.scope.destroyed||controller.signal.aborted||ctx.openController!==controller||generation!==ctx.state.generation)return;
    const content = result.content ?? result.text;
    if (typeof content !== 'string') throw new Error('Could not read Markdown content.');
    ctx.loadSource(path, content);
  }

export async function save(ctx,destination) {
    if(ctx.scope?.destroyed)return;
    const sourceGeneration=ctx.state.generation;
    // On-the-fly in-memory source (dropped/picked .md): there is no managed path
    // to write back to — "save" means DOWNLOAD the Markdown. (Office export is a
    // separate action.)
    if (ctx.state.source.kind === 'memory') {
      if (ctx.downloadMarkdown) { ctx.downloadMarkdown(); ctx.state.dirty = false; ctx.state.snapshot = ctx.editor.getValue(); }
      return;
    }
    if (ctx.state.source.kind !== 'file') {
      const source = ctx.state.source, text = ctx.editor.getValue();
      await ctx.workspace.save(source, text);
      if(ctx.scope?.destroyed||sourceGeneration!==ctx.state.generation)return;
      if (source === ctx.state.source && text === ctx.editor.getValue()) { ctx.state.dirty = false; ctx.state.snapshot = text; ctx.workspace.record(text); }
      ctx.updateWordCount();
      ctx.notify('Saved ' + (source.name || 'node #' + source.id), 'success'); return;
    }
    const path = ctx.normalizePath(typeof destination === 'string' ? destination : ctx.el('md-path').value);
    ctx.el('md-path').value = path;
    const text = ctx.editor.getValue(), generation = ctx.state.generation;
    await ctx.call('file.write', {path, content: text});
    if(ctx.scope?.destroyed||generation!==ctx.state.generation)return;
    ctx.state.path = path;
    if (ctx.editor.getValue() === text) { ctx.state.dirty = false; ctx.state.snapshot = text; ctx.workspace.record(text); }
    ctx.updateWordCount();
    ctx.notify('Saved ' + path, 'success');
  }
