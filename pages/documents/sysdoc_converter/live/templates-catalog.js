/* Template catalog; ordered classic script for the standalone bundle. */
SDE.TemplateCatalog = (() => ({
renderWelcome: function() {
  if (SDE.TemplateUI.root().destroyed) return;
  if (SDE.STATE.currentPath || document.getElementById('sde-start')) return;
  const body = document.getElementById('app-content-body');
  if (!body) return;
  const welcome = document.createElement('section');
  welcome.id = 'sde-start';
  welcome.setAttribute('aria-label', 'Get started');
  const viewerHref = (window.SysDocRuntime && SysDocRuntime.viewer) || '/pages/documents/sysdoc_editor/viewer/';
  // On-the-fly welcome: drop or pick a document to edit it in a session, then
  // download the edited file. No templates-to-disk, no managed file tree.
  welcome.innerHTML =
    '<div class="sde-start-content">' +
    '<span class="sde-start-label">SYSDOC EDITOR</span>' +
    '<h1>Drop a document to edit it</h1>' +
    '<p>Drop a DOCX, PPTX or Markdown/Marp file anywhere on this page (or use ' +
    '<b>Open…</b>) to edit its text in a live session, then <b>Download</b> the edited file. ' +
    'Nothing is written back to disk \u2014 it\u2019s all on-the-fly.</p>' +
    '<div class="sde-start-actions">' +
    '<button type="button" id="sde-start-open" class="sde-start-open">Open a file\u2026</button>' +
    '<a class="sde-start-viewer" href="' + viewerHref + '">Read / convert a document \u2192</a>' +
    '</div>' +
    '<p class="sde-start-footer">Supported: DOCX, PPTX (native editing) and Markdown / Marp.</p>' +
    '</div>';
  body.append(welcome);
  const scope = SDE.TemplateUI.region(welcome);
  const openBtn = welcome.querySelector('#sde-start-open');
  if (openBtn) scope.listen(openBtn, 'click', function () { SDE.openFilePicker ? SDE.openFilePicker() : null; });
},

renderTemplates: function(el) {
  if (SDE.TemplateUI.region(el).destroyed) return;
  el.innerHTML = '<div class="templates-panel"><h3>New from template</h3><p>Create a PPTX or DOCX, then edit its slides or pages directly.</p><div class="sde-templates-list">Loading templates…</div></div>';
  SDE._loadTemplates(el.querySelector('.sde-templates-list'));
},

_loadTemplates: async function(list = document.querySelector('.sde-templates-list')) {
  if (!list) return;
  const scope = SDE.TemplateUI.region(list);
  const result = await SDE.callTool('sysdoc_converter.templates',{}, {signal:scope.signal});
  if (!scope.current()) return;
  if (!Array.isArray(result?.templates)) {
    list.textContent = SDE._conversionText(result?.error || result?._error || 'Could not load templates.');
    const retry = document.createElement('button'); retry.textContent = 'Retry'; scope.listen(retry,'click',() => {if (scope.current()) SDE._loadTemplates(list);});
    list.append(retry); return;
  }
  list.replaceChildren();
  if (!result.templates.length) list.textContent = 'No Office templates are installed.';
  for (const template of result.templates) {
    const button = document.createElement('button');
    button.className = 'sde-template-item';
    button.setAttribute('role', 'listitem');
    const fleet = template.source === 'fleet';
    const srcLabel = fleet ? 'fleet-shared' : 'bundled';
    button.setAttribute('aria-label', 'Create ' + template.format.toUpperCase() + ' from ' + srcLabel + ' template ' + template.name +
      (template.slides ? ' — ' + template.slides + (template.format === 'docx' ? ' sections' : ' slides') : ''));
    // Visual thumbnail: a format-colored mini slide (pptx, landscape) or page
    // (docx, portrait) glyph. Pure CSS — no server render (the container has no
    // headless browser to rasterise real first slides).
    const thumb = document.createElement('span');
    thumb.className = 'sde-template-thumb sde-template-thumb-' + template.format;
    thumb.setAttribute('aria-hidden', 'true');
    const thumbTag = document.createElement('span');
    thumbTag.className = 'sde-template-thumb-tag';
    thumbTag.textContent = template.format.toUpperCase();
    thumb.append(thumbTag);
    button.append(thumb);
    const bodyWrap = document.createElement('span');
    bodyWrap.className = 'sde-template-body';
    const top = document.createElement('span');
    top.className = 'sde-template-top';
    const label = document.createElement('span');
    label.className = 'sde-template-label';
    label.textContent = `${template.format.toUpperCase()} · ${template.name}`;
    const badge = document.createElement('span');
    badge.className = 'sde-template-source sde-template-source-' + (fleet ? 'fleet' : 'bundled');
    badge.textContent = fleet ? 'Fleet' : 'Bundled';
    badge.title = fleet ? 'Shared via fleet file storage — editable by publishing' : 'Ships with the editor';
    top.append(label, badge);
    bodyWrap.append(top);
    // Guide-derived preview: slide/section count + the first few headings.
    if (template.description || template.slides) {
      const desc = document.createElement('span');
      desc.className = 'sde-template-desc';
      const count = template.slides ? (template.slides + (template.format === 'docx' ? ' sections' : ' slides')) : '';
      desc.textContent = [count, template.description].filter(Boolean).join(' — ');
      desc.title = template.description || '';
      bodyWrap.append(desc);
    }
    button.append(bodyWrap);
    scope.listen(button,'click',() => {if (scope.current()) SDE._createFromTemplate(template);});
    list.append(button);
  }
}
}))();
