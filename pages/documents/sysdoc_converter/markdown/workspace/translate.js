import {api} from './services.js';
import {openDocument} from './documents.js';
import {closeDialog, promptValue} from './helpers.js';
export async function translate(ctx, body) {
  if (!ctx.docId) throw new Error('Open a database document first.');
  const scope = ctx.dialogScopes.get(body) || ctx.workspaceScope;
  const id = ctx.docId, path = ctx.dbPath;
  const language = await promptValue(ctx,'Translate to language','English',scope);
  if (!language || scope.destroyed) return;
  await ctx.host.save(); if (scope.destroyed) return;
  let translatedId;
  const event = data => {
    if (scope.destroyed || !data) return;
    if (data.event === 'error') throw new Error(data.error);
    if (data.doc_id) translatedId = data.doc_id;
    ctx.status(data.event === 'progress' ? 'Translating ' + data.chapter + '/' + data.total : 'Translating...');
  };
  if (path) {
    const result = await api(ctx,'doc_structure.translate_document',{doc_id:id,target_lang:language}, {signal:scope.signal});
    if (scope.destroyed) return;
    translatedId = result.doc_id;
  } else {
    const url = window.SysDocRuntime?.apiUrl?.('doc_structure.translate_document') || '/api/doc_structure/translate_document';
    const response = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:scope.signal,
      body:JSON.stringify({doc_id:id,target_lang:language,db_path:path || undefined})});
    if (scope.destroyed) {await response.body?.cancel(); return;}
    if (!response.ok) throw new Error(await response.text());
    if ((response.headers.get('content-type') || '').includes('text/event-stream')) {
      const reader = response.body.getReader(), decoder = new TextDecoder();
      const parser = AppUI.services.streamEvents.create(frame => event(JSON.parse(frame.data)));
      const release = scope.add(() => {Promise.resolve(reader.cancel()).catch(() => {});});
      try {
        while (true) {
          const part = await reader.read(); if (scope.destroyed) return;
          if (part.done) {parser.push(decoder.decode()); parser.finish(); break;}
          parser.push(decoder.decode(part.value,{stream:true}));
        }
      } finally {release(); reader.releaseLock?.();}
    } else {const result = await response.json(); event(result.result || result);}
  }
  if (scope.destroyed) return;
  if (translatedId) await ctx.saveBefore(() => openDocument(ctx,translatedId));
  if (!scope.destroyed) {ctx.status('Translation complete'); closeDialog(ctx,body);}
}
