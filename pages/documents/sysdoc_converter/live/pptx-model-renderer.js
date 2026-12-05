/* SysDoc Live Editor — browser renderer for the normalized PPTX converter model. */
//
// This deliberately consumes the public `editor.model` representation rather
// than PPTX XML. The renderer is safe-by-construction: model text is always
// inserted with textContent, never as HTML. Slides marked unsafe by the server
// continue through the exact Python HTML renderer in core.js.
window.SDE = window.SDE || {};

(function() {
  const MODEL_SAFE_GEOMETRIES = new Set(['', 'rect', 'ellipse', 'roundRect']);

  function children(node) {
    return Array.isArray(node?.children) ? node.children : [];
  }

  function applyStyle(element, style) {
    for (const [name, value] of Object.entries(style || {})) {
      if (value == null || name.startsWith('_')) continue;
      element.style.setProperty(name, String(value));
    }
  }

  function appendText(element, value) {
    const parts = String(value ?? '').split('\n');
    parts.forEach((part, index) => {
      if (index) element.appendChild(document.createElement('br'));
      // An empty DrawingML run needs a selectable DOM position. The nbsp is
      // normalized back to an empty string by core.js when it binds a run.
      element.appendChild(document.createTextNode(part || (parts.length === 1 ? '\u00a0' : '')));
    });
  }

  function isSafeUrl(url) {
    return /^(https?:|mailto:|#)/i.test(String(url || ''));
  }

  function renderText(node, index) {
    const span = document.createElement('span');
    span.dataset.run = String(index);
    applyStyle(span, node.style);
    appendText(span, node.value);
    // Retain the normalized model node so ordinary text edits can update the
    // local renderer model without another converter round trip.
    span._sdePptxModelNode = node;
    const href = node.attrs?.href;
    if (!href || !isSafeUrl(href)) return span;
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.style.color = 'inherit';
    link.style.textDecoration = 'underline';
    link.appendChild(span);
    return link;
  }

  function renderParagraph(node, index) {
    const paragraph = document.createElement('div');
    paragraph.dataset.para = String(index);
    applyStyle(paragraph, node.style);
    if (!paragraph.style.whiteSpace) paragraph.style.whiteSpace = 'pre-wrap';
    let run = 0;
    for (const child of children(node)) {
      if (child.tag === 'text') paragraph.appendChild(renderText(child, run++));
      else if (child.tag === 'image') paragraph.appendChild(renderImage(child));
    }
    return paragraph;
  }

  function renderImage(node) {
    const image = document.createElement('img');
    image.alt = node.attrs?.alt || '';
    image.decoding = 'async';
    image.src = node.attrs?.src || '';
    applyStyle(image, node.style);
    if (!image.style.width) image.style.width = '100%';
    if (!image.style.height) image.style.height = '100%';
    if (!image.style.objectFit) image.style.objectFit = 'contain';
    return image;
  }

  function renderCell(node) {
    const cell = document.createElement('td');
    applyStyle(cell, node.style);
    const attrs = node.attrs || {};
    if (attrs.colspan) cell.colSpan = Number(attrs.colspan);
    if (attrs.rowspan) cell.rowSpan = Number(attrs.rowspan);
    if (attrs.source_cell) cell.dataset.cell = String(attrs.source_cell);   // '<row>:<col>' of its a:tr / a:tc
    let paragraph = 0;
    for (const child of children(node)) {
      if (child.tag === 'paragraph') cell.appendChild(renderParagraph(child, paragraph++));
      else if (child.tag === 'text') cell.appendChild(renderText(child, paragraph++));
    }
    return cell;
  }

  function renderTable(node) {
    const table = document.createElement('table');
    applyStyle(table, node.style);
    table.style.borderCollapse = table.style.borderCollapse || 'collapse';
    table.style.width = table.style.width || '100%';
    const body = document.createElement('tbody');
    for (const rowNode of children(node)) {
      if (rowNode.tag !== 'row') continue;
      const row = document.createElement('tr');
      applyStyle(row, rowNode.style);
      for (const cellNode of children(rowNode)) {
        if (cellNode.tag === 'cell') row.appendChild(renderCell(cellNode));
      }
      body.appendChild(row);
    }
    table.appendChild(body);
    return table;
  }

  function renderShape(node) {
    const shape = document.createElement('div');
    const attrs = node.attrs || {};
    if (attrs.name) shape.dataset.shape = String(attrs.name);
    applyStyle(shape, node.style);
    // The Python writer intentionally drops the source height for PowerPoint
    // auto-size text boxes. Keeping it here changes flex centering and puts
    // footers a few pixels out of position or clips their line box.
    if (attrs.auto_size) shape.style.removeProperty('height');
    const geometry = attrs.geometry || '';
    if (geometry === 'ellipse') shape.style.borderRadius = shape.style.borderRadius || '50%';
    if (geometry === 'roundRect') shape.style.borderRadius = shape.style.borderRadius || '12%';

    const shapeChildren = children(node);
    const hasText = shapeChildren.some((child) => child.tag === 'paragraph');
    if (hasText) {
      if (shape.style.overflow === 'hidden') shape.style.overflow = 'visible';
      shape.style.wordBreak = shape.style.wordBreak || 'break-word';
      shape.style.overflowWrap = shape.style.overflowWrap || 'break-word';
      shape.style.hyphens = shape.style.hyphens || 'none';
    }
    let paragraph = 0;
    for (const child of shapeChildren) {
      if (child.tag === 'paragraph') shape.appendChild(renderParagraph(child, paragraph++));
      else if (child.tag === 'image') shape.appendChild(renderImage(child));
      else if (child.tag === 'table') shape.appendChild(renderTable(child));
      else if (child.tag === 'shape') shape.appendChild(renderShape(child));
    }
    return shape;
  }

  function pageIsSafe(page) {
    if (!page || !['slide', 'page'].includes(page.tag)) return false;
    if (page.render?.client_safe === false) return false;
    return children(page).every((child) => (
      child.tag !== 'shape'
      || (child.render?.client_safe !== false
        && MODEL_SAFE_GEOMETRIES.has(child.attrs?.geometry || ''))
    ));
  }

  SDE.renderPptxModelPage = function(page, slideIndex) {
    if (!pageIsSafe(page)) return null;
    const output = document.createElement('div');
    output.className = 'page sde-pptx-model-rendered';
    output.dataset.slide = String(slideIndex);
    output.dataset.page = String(page.attrs?.number || Number(slideIndex) + 1);
    output.dataset.sdeRenderer = 'model';
    applyStyle(output, page.style);
    output.style.position = 'absolute';
    output.style.top = '0';
    output.style.left = '0';
    output.style.margin = '0';
    output.style.overflow = output.style.overflow || 'hidden';
    for (const child of children(page)) {
      if (child.tag === 'shape') output.appendChild(renderShape(child));
    }
    return output;
  };
})();
