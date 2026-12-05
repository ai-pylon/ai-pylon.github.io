import {api, scoped} from './workspace/services.js';
import {esc, findNode, dialog} from './workspace/helpers.js';
import {listDocuments, openDocument, openNode} from './workspace/documents.js';
import {listPosts, openPost} from './workspace/blog.js';
import {showFiles} from './workspace/files.js';
import {showTools} from './workspace/tools.js';
import {saveCopy} from './workspace/save.js';
import {showSlides} from './workspace/slides.js';
import {showGraph, showCompare} from './workspace/views.js';
import {record, showVersions} from './workspace/versions.js';
export function mount(host) {
  const workspaceScope = AppUI.services.lifecycle.createScope();
  const controller = new AbortController(); workspaceScope.signal = controller.signal;
  const query = new URLSearchParams(location.search);
  for (const [key, value] of new URLSearchParams(location.hash.slice(1))) if (!query.has(key)) query.set(key,value);
  const ctx = {...host, host, workspaceScope, controller, query, dialogScopes:new WeakMap(), toolDialog:null, toolBody:null,
    dbPath:query.get('db') || query.get('db_path') || query.get('appui.doc_editor.workspace') || '', docId:0, tree:null};
  workspaceScope.add(() => {controller.abort(); if (ctx.toolDialog) AppUI.components.Dialog.close(ctx.toolDialog);});
  workspaceScope.listen(window, 'pagehide', event => {if (!event.persisted) workspaceScope.destroy();});
  const outline = document.getElementById('nds-chapters-list');
  const sources = document.createElement('div'); sources.className = 'md-sources'; outline.before(sources); ctx.sources = sources;
  const header = document.createElement('strong'); header.textContent = 'Sources'; sources.append(header);
  ctx.sourceList = document.createElement('div'); sources.append(ctx.sourceList);
  ctx.context = {api:(...args) => api(ctx,...args), currentDocId:() => ctx.docId,
    currentNodeId:() => ctx.state.source.kind === 'node' ? ctx.state.source.id : null,
    cachedTree:() => ctx.tree, findNodeInTree:(...args) => findNode(ctx,...args), escapeHtml:esc,
    flash:ctx.status, loadDocList:() => listDocuments(ctx)};
  function bindGlobal(name, handler) {
    const previous = window[name]; window[name] = handler;
    workspaceScope.add(() => {if (window[name] === handler) {if (previous === undefined) delete window[name]; else window[name] = previous;}});
  }
  bindGlobal('_docEditorSelectNode', id => {if (!workspaceScope.destroyed) return ctx.action(() => ctx.saveBefore(() => openNode(ctx,id)))();});
  bindGlobal('_docEditorOpenDocument', id => {if (!workspaceScope.destroyed) return ctx.action(() => ctx.saveBefore(() => openDocument(ctx,id)))();});
  const editor = ctx.editor;
  const buffer = {get value() {return editor.getValue();}, set value(text) {editor.setValue(text);},
    get selectionStart() {return editor.indexFromPos(editor.getCursor('from'));}, get selectionEnd() {return editor.indexFromPos(editor.getCursor('to'));},
    addEventListener:(...args) => editor.getWrapperElement().addEventListener(...args),
    removeEventListener:(...args) => editor.getWrapperElement().removeEventListener(...args)};
  workspaceScope.add(DocEditorWriting.init({buffer, api:(...args) => api(ctx,...args), identity:() => ctx.state.generation,
    node:() => ctx.state.source.kind === 'node' ? ctx.state.source.id : null}));
  workspaceScope.add(() => sources.remove());
  const feature = fn => (...args) => {if (!workspaceScope.destroyed) return fn(ctx,...args);};
  return {
    destroy:() => workspaceScope.destroy(),
    record:feature(record), showFiles:feature(showFiles), saveCopy:feature(saveCopy),
    listDocuments:feature(listDocuments), listPosts:feature(listPosts), showTools:feature(showTools),
    showSlides:feature(showSlides), showGraph:feature(showGraph), showCompare:feature(showCompare), showVersions:feature(showVersions),
    async save(source,text) {
      if (source.kind === 'node') return scoped(ctx,'doc_structure.update_node',{node_id:source.id,content:text},source.dbPath);
      if (source.kind === 'blog') return api(ctx,'blog.local.save',{name:source.name,content:text});
      throw new Error('Unknown document source');
    },
    async restore() {
      if (query.get('doc')) {await openDocument(ctx,query.get('doc')); if (query.get('node')) await openNode(ctx,query.get('node'));}
      else if (query.get('post')) await openPost(ctx,query.get('post'));
      else if (query.get('source') === 'documents') await listDocuments(ctx);
      else if (query.get('source') === 'blog') await listPosts(ctx);
      else if (query.get('source') === 'compare') {
        const texts = await Promise.all(['left','right'].map(async key => {
          const url = query.get(key); if (!url) return '';
          const response = await fetch(url,{signal:controller.signal});
          if (!response.ok) throw new Error('Could not load ' + key);
          return response.text();
        }));
        if (!workspaceScope.destroyed) SysDocDiff.mount(dialog(ctx,'Compare Markdown'),...texts);
      }
    }
  };
}
window.SysDocWorkspace = {mount};
