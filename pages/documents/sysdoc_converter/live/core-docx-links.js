/* Native DOCX links; classic fragment for standalone concatenation. */
SDE.DocxLinks=(()=>({
_docxRunHref: function(runEl) {
  if (!runEl) return '';
  return runEl.dataset.docxHref
    || runEl.closest?.('a[data-docx-hyperlink="true"]')?.getAttribute('href')
    || '';
},

_dismissDocxRunContextMenu: function(event) {
  if(event?.type==='keydown'&&event.key!=='Escape')return;
  AppUI.components.ContextMenu.close();
},

_focusDocxRun: function(runEl) {
  runEl.focus();
  const selection = window.getSelection?.();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(runEl);
  selection.removeAllRanges();
  selection.addRange(range);
},

_updateDocxPreviewLink: function(paragraph, run, href) {
  const selector = `[data-source-para="${paragraph}"][data-source-run="${run}"], [data-source-para="${paragraph}"] [data-source-run="${run}"]`;
  document.querySelectorAll(selector).forEach((element) => {
    element.dataset.docxHref = href;
    element.classList.add('sde-docx-hyperlink');
    const link = element.matches('a')
      ? element
      : element.closest('a[data-docx-hyperlink="true"]');
    if (link) link.setAttribute('href', href);
  });
  const preview = document.getElementById('preview-container');
  if (preview) {
    SDE._setPreviewHtml?.(preview.innerHTML);
    SDE._refreshPreviewJson?.();
  }
},

_setDocxRunLink: async function(runEl, href) {
  const paragraph = Number(runEl?.dataset.sourcePara);
  const run = Number(runEl?.dataset.sourceRun);
  if (!Number.isInteger(paragraph) || !Number.isInteger(run)) return;
  const sessionId=SDE.STATE.sessionId,generation=SDE._openGeneration;
  const current=()=>sessionId===SDE.STATE.sessionId&&generation===SDE._openGeneration;
  if(runEl.dataset.sourceSession!=null&&runEl.dataset.sourceSession!==String(sessionId)||runEl.dataset.sourceGeneration!=null&&runEl.dataset.sourceGeneration!==String(generation))return;
  await SDE._flushDocxEdits();
  if(!current())return;
  const result = await SDE.callTool('editor.set_docx_run_link', {
    session_id: sessionId,
    paragraph,
    run,
    href,
  });
  if(!current())return;
  if (!result?.ok) {
    AppUI.components.Toast.error(result?.error || 'Could not update link URL');
    return;
  }
  runEl.dataset.docxHref = result.href;
  SDE._updateDocxPreviewLink(paragraph, run, result.href);
  SDE.STATE.dirty = true;
  SDE._refreshUI?.();
},

_showDocxRunContextMenu: function(event,runEl) {
  const pane=runEl.closest('.sde-native-docx-pane'),scope=SDE.NativeUI.get(pane);
  if(!scope?.current())return;
  const href=SDE._docxRunHref(runEl);
  const action=fn=>()=>{if(scope.current())return fn();};
  const items=[{label:'Edit text',action:action(()=>SDE._focusDocxRun(runEl))}];
  if(href) {
    items.push({label:'Edit link URL\u2026',action:action(()=>{
      const dialog=AppUI.components.Dialog.prompt('Link URL',href,next=>{
        if(!scope.current()||next==null||next.trim()===href)return;
        SDE._setDocxRunLink(runEl,next).catch(error=>{if(scope.current())AppUI.components.Toast.error(error.message||String(error));});
      });scope.add(()=>AppUI.components.Dialog.close(dialog));
    })});
    items.push({label:'Open link',action:action(()=>window.open(href,'_blank','noopener,noreferrer'))});
  }
  const menu=AppUI.components.ContextMenu.show(event,items);
  scope.add(()=>{if(menu?.isConnected)AppUI.components.ContextMenu.close();});
}
}))();
