/* Template create; ordered classic script for the standalone bundle. */
SDE.TemplateCreate = (() => ({
showNewDocument: function() {
  const record = SDE.TemplateUI.dialog('gallery',{title: 'New document from template', buttons: [], body: '<div id="sde-template-gallery"></div>'});
  const gallery = record?.overlay.querySelector('#sde-template-gallery');
  if (gallery) SDE.renderTemplates(gallery);
},

_createFromTemplate: function(template) {
  SDE.TemplateUI.get('gallery')?.scope.destroy();
  const esc = SDE._conversionEscape;
  SDE._newDocumentTemplate = template;
  const record = SDE.TemplateUI.dialog('create',{title: `New document from ${template.name}`, buttons: [], body: `<div class="sde-export-dialog">
    <p>Template: <strong>${esc(template.name)}</strong> (${template.format.toUpperCase()})</p>
    <fieldset class="sde-new-format" style="border:0;padding:0;margin:0 0 8px">
      <label style="display:block;margin:4px 0"><input type="radio" name="sde-new-fmt" value="office" checked> Native ${template.format.toUpperCase()} — edit slides/pages directly</label>
      <label style="display:block;margin:4px 0"><input type="radio" name="sde-new-fmt" value="marp"> Editable Marp Markdown (.md) — write in Markdown, export back to ${template.format.toUpperCase()}</label>
    </fieldset>
    <label for="sde-new-path">Save new document to</label>
    <input id="sde-new-path" placeholder="new-document.${esc(template.format)}">
    <p class="sde-new-hint" style="color:var(--text-muted,#777);font-size:12px">The template's layout, branding and structure are copied. Existing files are never overwritten.</p>
    <p id="sde-new-error" role="alert"></p>
    <button id="sde-new-create" type="button">Create and edit</button>
  </div>`});
  if (!record) return;
  record.template = template;
  record.scope.listen(record.overlay.querySelector('#sde-new-create'),'click',() => {if (record.scope.current()) SDE._createDocument(record);});
  // Swap the path extension hint when the format choice changes.
  const pathInput = record.overlay.querySelector('#sde-new-path');
  record.overlay.querySelectorAll('input[name="sde-new-fmt"]').forEach(r => record.scope.listen(r,'change', () => {
    const fmt = record.overlay.querySelector('input[name="sde-new-fmt"]:checked')?.value;
    const ext = fmt === 'marp' ? 'md' : template.format;
    if (pathInput) {
      pathInput.placeholder = 'new-document.' + ext;
      // If the user already typed a path, swap its extension to match.
      const v = pathInput.value.trim();
      if (v) pathInput.value = v.replace(/\.(md|marp|docx?|pptx?)$/i, '.' + ext);
    }
  }));
},

_createDocument: async function(record = SDE.TemplateUI.get('create')) {
  if (!record?.scope.current()) return;
  const scope = record.scope;
  const template = record.template;
  const fmtChoice = record.overlay.querySelector('input[name="sde-new-fmt"]:checked')?.value || 'office';
  const marp = fmtChoice === 'marp';
  const ext = marp ? 'md' : template.format;
  const path = record.overlay.querySelector('#sde-new-path')?.value.trim();
  const error = record.overlay.querySelector('#sde-new-error');
  const button = record.overlay.querySelector('#sde-new-create');
  if (!template || !path) { if (error) error.textContent = 'Enter a destination path.'; return; }
  if (!path.toLowerCase().endsWith('.' + ext)) { error.textContent = `Use the .${ext} extension.`; return; }
  let created = false;
  try {
    if (SDE.STATE.dirty) {
      await SDE.save(); if (!scope.current()) return;
      if (SDE.STATE.dirty) throw new Error('Save the current document before creating another.');
    }
    button.disabled = true; button.textContent = 'Creating...';
    const result = await SDE.callTool('sysdoc_converter.create_document',{template:template.id,output_path:path},{signal:scope.signal});
    if (!scope.current()) return;
    if (!result?.ok) throw new Error(SDE._conversionText(result?.error || result?._error || 'Could not create document'));
    created = true; scope.destroy();
    await SDE.openFile(result.path);
    if (!marp && template.format === 'pptx' && !SDE.isLiveEditMode()) SDE.toggleLiveEditMode();
  } catch (failure) {
    if (scope.current()) error.textContent = failure.message;
    else if (created && failure.name !== 'AbortError') SDE.TemplateUI.notify(failure.message,'error');
  } finally {
    if (scope.current()) {button.disabled = false; button.textContent = 'Create and edit';}
  }
}
}))();
