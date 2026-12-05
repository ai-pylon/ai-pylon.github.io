import {api, beginNavigation, resetSourceList} from './services.js';
import {listButton} from './helpers.js';
export async function listDocuments(ctx) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  try {
    const docs = await api(ctx,'doc_structure.list_documents',{}, {signal:scope.signal});
    if (!scope.current()) return;
    resetSourceList(ctx);
    for (const doc of docs.documents || docs) listButton(ctx,doc.title || doc.key || 'Document #' + doc.id,() => openDocument(ctx,doc.id));
    ctx.status('Database documents loaded');
  } catch (error) {if (scope.current()) throw error;}
}
export async function openDocument(ctx, id) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  try {
    const result = await api(ctx,'doc_structure.get_tree',{doc_id:Number(id)}, {signal:scope.signal});
    if (!scope.current()) return;
    ctx.docId = Number(id); ctx.tree = result.tree; window._currentDocId = ctx.docId;
    resetSourceList(ctx); listButton(ctx,'All documents',() => listDocuments(ctx));
    function visit(node, level) {
      if (Array.isArray(node)) {node.forEach(item => visit(item,level)); return;}
      if (!node) return;
      listButton(ctx,node.key || (node.content || '').slice(0,45) || node.type || '#' + node.id,() => openNode(ctx,node.id),level);
      (node.children || []).forEach(item => visit(item,level+1));
    }
    visit(ctx.tree,0);
    await openNode(ctx,ctx.docId,scope);
  } catch (error) {if (scope.current()) throw error;}
}
export async function openNode(ctx, id, scope = beginNavigation(ctx)) {
  if (!scope.current()) return;
  try {
    const node = await api(ctx,'doc_structure.get_node',{node_id:Number(id)}, {signal:scope.signal});
    if (!scope.current()) return;
    ctx.loadSource('',node.content || '',{kind:'node',id:Number(id),doc:ctx.docId,dbPath:ctx.dbPath,key:node.key || ''});
    ctx.status('Editing node #' + id + ' - ' + (node.key || node.type || '') + ' (children remain in the tree)');
  } catch (error) {if (scope.current()) throw error;}
}
