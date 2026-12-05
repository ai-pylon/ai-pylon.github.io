/* Template creation for the unified document editor. */
(function () {
  let templates;
  let host;

  async function showTemplateDialog() {
    if (!templates) {
      const result = await host.call('sysdoc_converter.templates');
      templates = result.templates || [];
    }
    document.querySelector('#md-template-dialog')?.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'md-template-dialog';
    dialog.className = 'md-tool-dialog md-template-dialog';
    dialog.innerHTML = '<form method="dialog"><div class="md-dialog-title"><strong>New from Office template</strong><button value="cancel">Close</button></div>' +
      '<label>Template<select id="md-template" aria-label="Office template"></select></label>' +
      '<label>File name or path<input id="md-new-path" aria-label="New Markdown path" placeholder="scope-meeting"></label>' +
      '<div class="md-dialog-actions"><button value="cancel">Cancel</button><button id="md-create" type="button">Create</button></div></form>';
    const select = dialog.querySelector('#md-template');
    templates.forEach(template => {
      const option = document.createElement('option');
      option.value = template.id;
      option.textContent = template.format.toUpperCase() + ' · ' + template.name;
      select.append(option);
    });
    dialog.querySelector('#md-create').onclick = host.action(async () => {
      const template = templates.find(item => item.id === select.value);
      if (!template) throw new Error('Choose an Office template.');
      const extension = template.format.toLowerCase() === 'pptx' ? '.marp.md' : '.md';
      const path = host.normalizePath(dialog.querySelector('#md-new-path').value, extension);
      dialog.querySelector('#md-new-path').value = path;
      const result = await host.call('sysdoc_converter.create_document', {template: template.id, output_path: path});
      host.loadSource(result.path, result.content);
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  SysDocEditor.mount({
    id: 'sysdoc_editor',
    title: 'SysDoc Editor',
    onAction: (_menu, id) => id === 'new_from_template' ? showTemplateDialog : null,
    setup(editorHost) {
      host = editorHost;
      const params = new URLSearchParams(location.search);
      if (params.get('mode') === 'template' && !params.has('path')) host.action(showTemplateDialog)();
    },
  });
})();
