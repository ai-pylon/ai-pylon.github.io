/* SysDoc Live Editor — Properties Pane (inline content pane)
 *
 * Renders element-level metadata in the third multi-split pane.
 * Shows contextual properties for the currently selected/focused element
 * in the editor or preview pane (slide, paragraph, shape, etc.).
 *
 * Distinct from the right sidebar's document-level properties.
 */
(function() {
  'use strict';

  let _container = null;
  let _currentElement = null;

  SDE.renderPropertiesPane = function(pane) {
    pane.classList.add('pane-properties');
    _container = pane;
    _render();
    // Listen for selection changes
    document.addEventListener('sde:selection-change', _onSelectionChange);
    // Return cleanup
    return function() {
      document.removeEventListener('sde:selection-change', _onSelectionChange);
      _container = null;
    };
  };

  function _onSelectionChange(e) {
    _currentElement = e.detail || null;
    _render();
  }

  // Allow programmatic update from other modules
  SDE.updatePropertiesPane = function(elementInfo) {
    _currentElement = elementInfo || null;
    _render();
  };

  function _render() {
    if (!_container) return;

    const el = _currentElement;
    const state = SDE.STATE;

    _container.innerHTML = `
      <div class="props-pane-inner">
        <div class="props-pane-header">
          <span class="props-pane-title">Properties</span>
          <span class="props-pane-subtitle">${el ? _escHtml(el.kind || el.type || 'Element') : 'No selection'}</span>
        </div>
        <div class="props-pane-body">
          ${el ? _renderElementProps(el) : _renderDocumentSummary(state)}
        </div>
      </div>`;
  }

  function _renderDocumentSummary(state) {
    const items = [
      { label: 'File', value: state.filename || '\u2014' },
      { label: 'Format', value: (state.format || '\u2014').toUpperCase() },
      { label: 'Pages/Slides', value: state.slideCount || '\u2014' },
      { label: 'Current', value: state.currentSlide || '\u2014' },
      { label: 'Status', value: state.dirty ? 'Modified' : 'Saved' },
      { label: 'Mode', value: state.editorMode || 'source' },
    ];
    if (state.currentPath) {
      items.push({ label: 'Path', value: state.currentPath, mono: true });
    }

    return `
      <div class="props-pane-section">
        <div class="props-pane-section-title">Document</div>
        ${items.map(i => `
          <div class="props-pane-row">
            <span class="props-pane-label">${i.label}</span>
            <span class="props-pane-value${i.mono ? ' mono' : ''}" title="${_escHtml(String(i.value))}">${_escHtml(String(i.value))}</span>
          </div>`).join('')}
      </div>
      <div class="props-pane-section">
        <div class="props-pane-section-title">Selection</div>
        <div class="props-pane-empty">Click an element in the editor or preview to see its properties.</div>
      </div>`;
  }

  function _renderElementProps(el) {
    const sections = [];

    // Identity section
    const identity = [];
    if (el.kind) identity.push({ label: 'Kind', value: el.kind });
    if (el.type) identity.push({ label: 'Type', value: el.type });
    if (el.id) identity.push({ label: 'ID', value: el.id });
    if (el.name) identity.push({ label: 'Name', value: el.name });
    if (el.index !== undefined) identity.push({ label: 'Index', value: el.index });
    if (el.slideIndex !== undefined) identity.push({ label: 'Slide', value: el.slideIndex + 1 });
    if (identity.length) {
      sections.push({ title: 'Element', items: identity });
    }

    // Geometry section
    const geom = [];
    if (el.x !== undefined) geom.push({ label: 'X', value: `${el.x}px` });
    if (el.y !== undefined) geom.push({ label: 'Y', value: `${el.y}px` });
    if (el.width !== undefined) geom.push({ label: 'Width', value: `${el.width}px` });
    if (el.height !== undefined) geom.push({ label: 'Height', value: `${el.height}px` });
    if (el.rotation !== undefined) geom.push({ label: 'Rotation', value: `${el.rotation}\u00B0` });
    if (geom.length) {
      sections.push({ title: 'Geometry', items: geom });
    }

    // Style section
    const style = [];
    if (el.fontSize) style.push({ label: 'Font Size', value: el.fontSize });
    if (el.fontFamily) style.push({ label: 'Font', value: el.fontFamily });
    if (el.color) style.push({ label: 'Color', value: el.color, color: true });
    if (el.background) style.push({ label: 'Background', value: el.background, color: true });
    if (el.bold !== undefined) style.push({ label: 'Bold', value: el.bold ? 'Yes' : 'No' });
    if (el.italic !== undefined) style.push({ label: 'Italic', value: el.italic ? 'Yes' : 'No' });
    if (el.alignment) style.push({ label: 'Align', value: el.alignment });
    if (style.length) {
      sections.push({ title: 'Style', items: style });
    }

    // Content section
    const content = [];
    if (el.text) content.push({ label: 'Text', value: el.text.length > 80 ? el.text.slice(0, 80) + '\u2026' : el.text });
    if (el.lineCount) content.push({ label: 'Lines', value: el.lineCount });
    if (el.wordCount) content.push({ label: 'Words', value: el.wordCount });
    if (content.length) {
      sections.push({ title: 'Content', items: content });
    }

    // Custom properties
    if (el.properties && typeof el.properties === 'object') {
      const custom = Object.entries(el.properties).map(([k, v]) => ({ label: k, value: String(v) }));
      if (custom.length) {
        sections.push({ title: 'Custom', items: custom });
      }
    }

    if (sections.length === 0) {
      return `<div class="props-pane-empty">No properties available for this element.</div>`;
    }

    return sections.map(s => `
      <div class="props-pane-section">
        <div class="props-pane-section-title">${s.title}</div>
        ${s.items.map(i => `
          <div class="props-pane-row">
            <span class="props-pane-label">${_escHtml(i.label)}</span>
            <span class="props-pane-value${i.color ? ' color' : ''}" title="${_escHtml(String(i.value))}">${i.color ? `<span class="props-pane-swatch" style="background:${_escHtml(i.value)}"></span>` : ''}${_escHtml(String(i.value))}</span>
          </div>`).join('')}
      </div>`).join('');
  }

  function _escHtml(s) {
    return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
})();
