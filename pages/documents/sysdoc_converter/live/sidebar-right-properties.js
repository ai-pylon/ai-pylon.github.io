SDE.renderProperties = function(el,parent) {
  const scope=SDE.RightSidebarUI.begin(el,parent),generation=SDE._openGeneration;
  const format = SDE.STATE.format || '';
  const isMarp = format === 'marp' || format === 'md';

  el.innerHTML = `<div class="props-panel">
    <h4 style="margin:8px 0 4px;font-size:11px;color:#888;text-transform:uppercase">Document</h4>
    <div class="prop-group">
      <label>File</label><input type="text" value="${SDE._esc(SDE.STATE.filename || '\u2014')}" readonly>
      <label>Format</label><input type="text" value="${SDE._esc(format.toUpperCase() || '\u2014')}" readonly>
      <label>Pages</label><input type="text" value="${SDE._esc(SDE.STATE.slideCount ?? '\u2014')}" readonly>
    </div>
    ${isMarp ? SDE._renderMarpProperties() : SDE._renderBinaryProperties()}
  </div>`;
  scope.listen(el,'change',event=>{if(!scope.current()||SDE._openGeneration!==generation)return;const input=event.target;if(input.dataset.fm)SDE._updateFm(input);else if(input.dataset.prop)SDE._updateProp(input);});
  return ()=>scope.destroy();
};

SDE._renderMarpProperties = function() {
  // For Marp/MD files: show frontmatter properties (like marp_editor)
  const text = SDE._cm ? SDE._cm.getValue() : '';
  const fm = SDE._parseFrontmatter(text);
  return `
    <h4 style="margin:12px 0 4px;font-size:11px;color:#888;text-transform:uppercase">Frontmatter</h4>
    <div class="prop-group" id="sde-frontmatter">
      <label>Title</label><input data-fm="title" value="${SDE._esc(fm.title || '')}">
      <label>Subtitle</label><input data-fm="subtitle" value="${SDE._esc(fm.subtitle || '')}">
      <label>Output</label>
      <select data-fm="output">
        <option value="pptx" ${fm.output === 'pptx' ? 'selected' : ''}>PPTX</option>
        <option value="docx" ${fm.output === 'docx' ? 'selected' : ''}>DOCX</option>
      </select>
      <label>Front Layout</label>
      <select data-fm="front_layout">
        <option value="">None</option>
        <option value="Title Page" ${fm.front_layout === 'Title Page' ? 'selected' : ''}>Title Page</option>
        <option value="Black Title Page" ${fm.front_layout === 'Black Title Page' ? 'selected' : ''}>Black Title Page</option>
      </select>
      <label>End Layout</label>
      <select data-fm="end_layout">
        <option value="">None</option>
        <option value="Black logo end slide" ${fm.end_layout === 'Black logo end slide' ? 'selected' : ''}>Black logo end slide</option>
        <option value="White logo end slide" ${fm.end_layout === 'White logo end slide' ? 'selected' : ''}>White logo end slide</option>
      </select>
    </div>
    <h4 style="margin:12px 0 4px;font-size:11px;color:#888;text-transform:uppercase">Properties</h4>
    <div class="prop-group" id="sde-docprops">
      <label>Prepared</label><input data-prop="Prepared" value="${SDE._esc(fm._props?.Prepared || '')}">
      <label>Date</label><input data-prop="Date" value="${SDE._esc(fm._props?.Date || '')}">
      <label>Classification</label><input data-prop="SecurityClass" value="${SDE._esc(fm._props?.SecurityClass || '')}">
      <label>Doc Number</label><input data-prop="DocumentNumber" value="${SDE._esc(fm._props?.DocumentNumber || '')}">
      <label>Revision</label><input data-prop="Revision" value="${SDE._esc(fm._props?.Revision || '')}">
    </div>`;
};

SDE._renderBinaryProperties = function() {
  const isDraft = SDE._isConvertedSource?.();
  const isNativeDocx = SDE._isNativeDocx?.();
  return `
    <h4 style="margin:12px 0 4px;font-size:11px;color:#888;text-transform:uppercase">Info</h4>
    <div class="prop-group">
      <label>Path</label><input type="text" value="${SDE._esc(SDE.STATE.currentPath)}" readonly style="font-size:10px">
      <label>Status</label><input type="text" value="${isNativeDocx ? 'Editing DOCX text (formatting preserved)' : isDraft ? 'Editing extracted Markdown draft' : SDE.STATE.sessionId ? 'Preview ready' : 'Read-only'}" readonly>
      ${isDraft ? `<label>Draft</label><input type="text" value="${SDE._esc(SDE.STATE.draftPath)}" readonly style="font-size:10px">` : ''}
    </div>`;
};

