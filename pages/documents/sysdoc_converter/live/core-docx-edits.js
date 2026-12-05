/* Native DOCX edits; classic fragment for standalone concatenation. */
SDE.DocxEdits=(()=>({
_queueDocxRunUpdate: function(runEl) {
  if(runEl.dataset.sourceSession!=null&&runEl.dataset.sourceSession!==String(SDE.STATE.sessionId))return;
  if(runEl.dataset.sourceGeneration!=null&&runEl.dataset.sourceGeneration!==String(SDE._openGeneration))return;
  const paragraph = Number(runEl.dataset.sourcePara);
  const run = Number(runEl.dataset.sourceRun);
  if (!Number.isInteger(paragraph) || !Number.isInteger(run)) return;
  const text = runEl.textContent.replace(/[\r\n]+/g, ' ');
  if (!SDE._pendingDocxEdits) SDE._pendingDocxEdits = new Map();
  SDE._pendingDocxEdits.set(`${paragraph}:${run}`, { paragraph, run, text, runEl,sessionId:SDE.STATE.sessionId,generation:SDE._openGeneration });
  SDE.STATE.dirty = true;
  SDE._refreshUI?.();
  clearTimeout(SDE._docxEditTimer);
  SDE._docxEditTimer = setTimeout(() => SDE._flushDocxEdits(), 220);
},

_flushDocxEdits: function() {
  clearTimeout(SDE._docxEditTimer);
  const edits = Array.from(SDE._pendingDocxEdits?.values?.() || []);
  SDE._pendingDocxEdits?.clear?.();
  if (!edits.length) return SDE._docxEditRequest || Promise.resolve();
  const sessionId = SDE.STATE.sessionId;
  const generation = SDE._openGeneration;
  const send = async () => {
    for (const edit of edits) {
      if(generation!==SDE._openGeneration||sessionId!==SDE.STATE.sessionId||edit.sessionId!=null&&edit.sessionId!==sessionId||edit.generation!=null&&edit.generation!==generation)continue;
      const result = await SDE.callTool('editor.set_docx_run_text', {
        session_id: sessionId,
        paragraph: edit.paragraph,
        run: edit.run,
        text: edit.text,
      });
      if (generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;
      if (!result?.ok) {
        if (edit.runEl.textContent === edit.text) edit.runEl.textContent = edit.runEl.dataset.savedText || '';
        AppUI.components.Toast.error(result?.error || 'Could not update DOCX text');
        continue;
      }
      edit.runEl.dataset.savedText = edit.text;
      SDE._updateDocxPreviewRun(edit.paragraph, edit.run, edit.text);
    }
  };
  SDE._docxEditRequest = (SDE._docxEditRequest || Promise.resolve()).catch(()=>{}).then(send);
  return SDE._docxEditRequest;
},

_updateDocxPreviewRun: function(paragraph, run, text) {
  const container = document.getElementById('preview-container');
  if (!container) return;
  container
    .querySelectorAll(`[data-source-para="${paragraph}"] [data-source-run="${run}"]`)
    .forEach((element) => { element.textContent = text; });
  // Native DOCX edits update the preview in place. Keep the inspectable HTML
  // view in sync with that visible document as well.
  SDE._setPreviewHtml?.(container.innerHTML);
  SDE._refreshPreviewJson?.();
},

// Find / replace over the whole document (editor.docx_replace): matches span Word's run fragments, one undo entry.
_openDocxReplace: function() {
  if (!SDE._isNativeDocx?.() || !SDE.STATE.sessionId) return null;
  const sessionId = SDE.STATE.sessionId, generation = SDE._openGeneration;
  const run = async (values, dryRun) => {
    await SDE._flushDocxEdits();
    if (sessionId !== SDE.STATE.sessionId || generation !== SDE._openGeneration) return null;
    return SDE.callTool('editor.docx_replace', {
      session_id: sessionId, find: values.find, replace: values.replace ?? '',
      match_case: !!values.match_case, whole_word: !!values.whole_word, regex: !!values.regex,
      track: !!values.track, dry_run: dryRun,
    });
  };
  return AppUI.components.Dialog.form({
    title: 'Find and replace', submitLabel: 'Replace all', submitOnEnter: true, width: '420px',
    note: 'Searches the document body - headers, footers, footnotes and comments are not included.',
    fields: [
      { name: 'find', label: 'Find', required: true, default: SDE._docxReplaceLast?.find || '' },
      { name: 'replace', label: 'Replace with', default: SDE._docxReplaceLast?.replace || '' },
      { name: 'match_case', type: 'checkbox', label: 'Match case', default: SDE._docxReplaceLast?.match_case ?? true },
      { name: 'whole_word', type: 'checkbox', label: 'Whole words only', default: !!SDE._docxReplaceLast?.whole_word },
      { name: 'regex', type: 'checkbox', label: 'Regular expression (replace may use \\1)', default: !!SDE._docxReplaceLast?.regex },
      { name: 'track', type: 'checkbox', label: 'As tracked changes (saves the document)', default: !!SDE._docxReplaceLast?.track },
    ],
    onSubmit: (values) => {
      if (!values.find) return false;
      SDE._docxReplaceLast = values;
      run(values, false).then(async (r) => {
        if (!r) return;
        if (r.error) { window.AppUINotifications?.show('Find / replace failed: ' + r.error, 'error'); return; }
        if (!r.replaced) { window.AppUINotifications?.show('No match for "' + values.find + '"', 'info'); return; }
        SDE.STATE.dirty = !r.saved;
        await SDE.loadPreview(-1);
        await SDE._loadNativeDocxEditor();
        SDE._refreshUI?.();
        window.AppUINotifications?.show(r.tracked
          ? `Replaced ${r.replaced} occurrence(s) as tracked changes and saved - review them in Word`
          : `Replaced ${r.replaced} occurrence(s) - Undo reverts them all`, 'success');
      });
    },
  });
}
}))();
