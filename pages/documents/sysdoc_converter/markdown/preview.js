/* Markdown preview domain adapter with AppUI resource ownership. */
window.SysDocPreview={create({state,getEditor,binding,call,action,highlightOutline}) {
  let root=null,viewScope=null,previewController=null,splitBinding=null;
  const previewCache = new Map();
  const el=id=>root?.querySelector('#'+id);
  // Scroll the preview iframe so the heading matching the active outline entry
  // is in view — only in full-document scope (section scope already shows just
  // the current section). Matches by heading index (outline and rendered HTML
  // share heading order). Best-effort: same-origin iframe + headings present.
  let lastSyncedHeading = -1;
  function syncPreviewToHeading(idx) {
    if (idx < 0 || idx === lastSyncedHeading) return;
    if (el('md-preview-scope')?.value === 'section') return;
    const frame = el('md-preview');
    const doc = frame?.contentDocument;
    if (!doc || !doc.body) return;
    const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6');
    if (!headings.length || idx >= headings.length) return;
    lastSyncedHeading = idx;
    try { headings[idx].scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (_e) {}
  }
  let previewFitFrame = 0;
  function fitPreview() {
    if(!viewScope||viewScope.destroyed)return;
    const ownedScope=viewScope;
    cancelAnimationFrame(previewFitFrame);
    previewFitFrame = requestAnimationFrame(() => {
      if(ownedScope.destroyed||ownedScope!==viewScope)return;
      const frame = el('md-preview'), body = frame?.contentDocument?.body;
      if (!body) return;
      body.style.zoom = '1';
      const width = body.scrollWidth;
      body.style.zoom = String(Math.min(1, Math.max(1, frame.clientWidth - 18) / Math.max(1, width)));
    });
  }
  function previewSource(text) {
    if (el('md-preview-scope')?.value !== 'section') return text;
    return SysDocMarkdown.sectionSource(text, getEditor().getCursor().line);
  }
  function wirePreviewUI() {
    const scope = el('md-preview-scope'), frame = el('md-preview'), refresh = el('md-refresh');
    if (!scope || !frame || frame.dataset.previewWired) return;
    frame.dataset.previewWired = 'true';
    viewScope.listen(scope,'change',() => { state.revision++; preview(); });
    viewScope.listen(refresh,'click',action(() => preview(true)));
    viewScope.listen(frame,'load', fitPreview);
    viewScope.listen(frame,'load', () => { lastSyncedHeading = -1; highlightOutline(); });
    const ownedScope=viewScope;
    let _mdPend=false;
    const observer=new ResizeObserver(()=>{if(_mdPend)return;_mdPend=true;requestAnimationFrame(()=>{_mdPend=false;if(!ownedScope.destroyed)fitPreview();});});observer.observe(frame);
    viewScope.add(()=>observer.disconnect());
    viewScope.add(()=>delete frame.dataset.previewWired);
  }

  // Draggable splitter between the editor and preview panes in the content area.
  // Adjusts the editor pane's flex-basis (% of the split width); persisted.
  function _wireSplitResize(split) {
    if (!split) return;
    const handle = split.querySelector('.md-split-resize');
    const editorPane = split.querySelector('.md-editor-pane');
    if (!handle || !editorPane) return;
    const KEY = 'sysdoc_md.split.pct';
    const pct = parseFloat(AppUI.utils.storage.get(KEY));
    if (pct > 10 && pct < 90) editorPane.style.flexBasis = pct + '%';
    splitBinding?.destroy();
    let rect;
    const binding = AppUI.components.Splitter.bind(handle, {
      onStart() { rect = split.getBoundingClientRect(); },
      onMove(event) {
        const pct = Math.max(15, Math.min(85, ((event.clientX - rect.left) / rect.width) * 100));
        editorPane.style.flexBasis = pct + '%';
        getEditor()?.refresh();
      },
      onEnd() { AppUI.utils.storage.set(KEY, parseFloat(editorPane.style.flexBasis) || 50); },
    });
    splitBinding=binding;viewScope.add(()=>binding.destroy());
  }

  async function preview(force = false) {
    if (!viewScope||viewScope.destroyed||!el('md-preview')) return;
    const ownedScope=viewScope;
    previewController?.abort();
    const controller = new AbortController();
    previewController = controller;
    const text = previewSource(getEditor().getValue());
    if (!text.trim()) { el('md-preview').srcdoc = ''; el('md-preview-status').textContent = 'Empty document'; return; }
    el('md-preview-status').textContent = 'Rendering preview…';
    const revision = state.revision, generation = state.generation;
    try {
      const meta = binding(text);
      const cacheKey = JSON.stringify([text, meta.template || '', meta.marp, el('md-preview-scope')?.value]);
      if (!force && previewCache.has(cacheKey)) {
        el('md-preview').srcdoc = previewCache.get(cacheKey);
        el('md-preview-status').textContent = 'Preview ready (cached)';
        return;
      }
      const result = await call('sysdoc_converter.convert_text', {text, input_format: meta.template || meta.marp ? 'marp' : 'md', output_format: 'html', template: meta.template}, 0, controller.signal);
      if (ownedScope.destroyed||controller.signal.aborted||revision !== state.revision || generation !== state.generation) return;
      if (typeof result.html !== 'string') throw new Error('Preview conversion did not return HTML.');
      previewCache.set(cacheKey, result.html);
      if (previewCache.size > 20) previewCache.delete(previewCache.keys().next().value);
      el('md-preview').srcdoc = result.html;
      el('md-preview-status').textContent = el('md-preview-scope').value === 'section' ? 'Current section preview ready' : 'Preview ready';
    } catch (error) {
      if (ownedScope.destroyed||error.name === 'AbortError') return;
      if (revision === state.revision && generation === state.generation) el('md-preview-status').textContent = error.message;
    } finally {
      if (previewController === controller) previewController = null;
    }
  }

  function mount(container){
    destroy();root=container;
    const scope=AppUI.services.lifecycle.createScope();viewScope=scope;
    scope.add(()=>{previewController?.abort();previewController=null;cancelAnimationFrame(previewFitFrame);});
    _wireSplitResize(container.querySelector('.md-split'));wirePreviewUI();
    return()=>{scope.destroy();if(viewScope===scope){viewScope=null;root=null;}};
  }
  function destroy(){viewScope?.destroy();viewScope=null;root=null;}
  return {mount,destroy,render:preview,source:previewSource,syncHeading:syncPreviewToHeading};
}};
