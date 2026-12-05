/* Template publish; ordered classic script for the standalone bundle. */
SDE.TemplatePublish = (() => ({
publishAsTemplate: function() {
  const path = SDE.STATE.currentPath || '';
  if (!/\.(docx|pptx)$/i.test(path)) {
    SDE.TemplateUI.notify('Open or save a DOCX/PPTX document first.', 'info');
    return;
  }
  const esc = SDE._conversionEscape;
  const baseName = (path.replace(/\\/g, '/').split('/').pop() || 'template');
  const record = SDE.TemplateUI.dialog('publish',{title: 'Publish as fleet template', buttons: [], body: `<div class="sde-export-dialog">
    <p>Publish the current document to the shared fleet template library so anyone using the editor can start from it.</p>
    <label for="sde-pub-name">Template name</label>
    <input id="sde-pub-name" value="${esc(baseName)}">
    <p class="sde-new-hint" style="color:var(--text-muted,#777);font-size:12px">Saved to the fleet file storage under <code>sysdoc_editor/templates/</code>. It appears in "New from template" after the editor restarts. A matching <code>.guide.md</code> (if present) is published too.</p>
    <p id="sde-pub-error" role="alert"></p>
    <button id="sde-pub-go" type="button">Publish</button>
  </div>`});
  if (!record) return;
  record.path = path;
  record.scope.listen(record.overlay.querySelector('#sde-pub-go'),'click',() => {if (record.scope.current()) SDE._doPublishTemplate(record);});
},

_doPublishTemplate: async function(record = SDE.TemplateUI.get('publish')) {
  if (!record?.scope.current()) return;
  const scope = record.scope;
  const error = record.overlay.querySelector('#sde-pub-error');
  const button = record.overlay.querySelector('#sde-pub-go');
  const name = record.overlay.querySelector('#sde-pub-name')?.value.trim();
  if (!name) { if (error) error.textContent = 'Enter a template name.'; return; }
  button.disabled = true; button.textContent = 'Publishing…';
  try {
    // Make sure the server-side file reflects the latest edits before publish.
    if (SDE.STATE.dirty) {
      await SDE.save();
      if (!scope.current()) return;
      if (SDE.STATE.dirty) throw new Error('Save the document before publishing.');
    }
    const url = (window.SysDocRuntime?.base || '') + '/v1/publish-template';
    if (SDE.STATE.currentPath !== record.path) throw new Error('The document changed; reopen the publish dialog.');
    const j = await AppUI.services.api.post(url,{path:record.path,name},{signal:scope.signal});
    if (!scope.current()) return;
    if (!j.ok) throw new Error(j.detail || j.error || j._error || 'Publish failed');
    scope.destroy();
    const msg = 'Published template: ' + (j.template?.name || name) +
      (j.template?.guide ? ' (+ guide)' : '') + ' — available after restart.';
    SDE.TemplateUI.notify(msg, 'success');
    try { SDE._shell?.setStatus?.(msg); } catch (_e) {}
  } catch (failure) {
    if (scope.current() && error) error.textContent = failure.message;
  } finally {
    if (scope.current()) {button.disabled = false; button.textContent = 'Publish';}
  }
}
}))();
