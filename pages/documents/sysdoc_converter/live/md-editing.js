/* SysDoc Live Editor — Markdown editing helpers
 *
 * - Enter at end of bullet line → new bullet on next line
 * - Enter on empty bullet → remove bullet (exit list)
 * - Tab → indent bullet one level (add 2 spaces)
 * - Shift+Tab → dedent bullet one level (remove 2 spaces)
 * - Enter at end of numbered list → next number
 */

SDE._initMarkdownEditing = function() {
  if (!SDE._cm) return;

  SDE._cm.setOption('extraKeys', {
    'Enter': function(cm) {
      const cursor = cm.getCursor();
      const line = cm.getLine(cursor.line);
      const atEnd = cursor.ch >= line.trimEnd().length;

      // Match bullet patterns
      const bulletMatch = line.match(/^(\s*)([-*])\s(.*)$/);
      if (bulletMatch) {
        const [, indent, bullet, content] = bulletMatch;
        if (!content.trim() && atEnd) {
          cm.replaceRange('\n', { line: cursor.line, ch: 0 }, { line: cursor.line, ch: line.length });
          return;
        }
        if (atEnd) {
          cm.replaceRange('\n' + indent + bullet + ' ', cursor);
          // Optimistic DOM insert: add a bullet paragraph immediately
          SDE._insertBulletOptimistic(indent, bullet);
          return;
        }
      }

      // Match numbered list
      const numMatch = line.match(/^(\s*)(\d+)\.\s(.*)$/);
      if (numMatch) {
        const [, indent, num, content] = numMatch;
        if (!content.trim() && atEnd) {
          cm.replaceRange('\n', { line: cursor.line, ch: 0 }, { line: cursor.line, ch: line.length });
          return;
        }
        if (atEnd) {
          cm.replaceRange('\n' + indent + (parseInt(num) + 1) + '. ', cursor);
          return;
        }
      }

      cm.execCommand('newlineAndIndent');
    },

    'Tab': function(cm) {
      const cursor = cm.getCursor();
      const line = cm.getLine(cursor.line);

      // If on a bullet/list line, indent it
      const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s/);
      if (listMatch) {
        cm.replaceRange('  ' + line, { line: cursor.line, ch: 0 }, { line: cursor.line, ch: line.length });
        cm.setCursor({ line: cursor.line, ch: cursor.ch + 2 });
        // Optimistic: instantly adjust indent in preview
        SDE._adjustIndentOptimistic(1);
        return;
      }

      // If text is selected, indent all selected lines
      if (cm.somethingSelected()) {
        cm.execCommand('indentMore');
        return;
      }

      // Default: insert 2 spaces
      cm.replaceRange('  ', cursor);
    },

    'Shift-Tab': function(cm) {
      const cursor = cm.getCursor();
      const line = cm.getLine(cursor.line);

      // If on an indented bullet/list line, dedent it
      if (line.match(/^\s{2,}([-*]|\d+\.)\s/)) {
        const dedented = line.substring(2);
        cm.replaceRange(dedented, { line: cursor.line, ch: 0 }, { line: cursor.line, ch: line.length });
        cm.setCursor({ line: cursor.line, ch: Math.max(0, cursor.ch - 2) });
        // Optimistic: instantly adjust indent in preview
        SDE._adjustIndentOptimistic(-1);
        return;
      }

      // If text is selected, dedent all selected lines
      if (cm.somethingSelected()) {
        cm.execCommand('indentLess');
        return;
      }

      // Dedent current line if it starts with spaces
      if (line.startsWith('  ')) {
        cm.replaceRange(line.substring(2), { line: cursor.line, ch: 0 }, { line: cursor.line, ch: line.length });
        cm.setCursor({ line: cursor.line, ch: Math.max(0, cursor.ch - 2) });
      }
    },

    'Ctrl-Shift-T': function(cm) {
      const table = '| Header 1 | Header 2 |\n| --- | --- |\n| cell | cell |\n';
      cm.replaceRange(table, cm.getCursor());
    },

    'Ctrl-F': function(cm) { cm.execCommand('findPersistent'); },

    'Ctrl-H': function(cm) { cm.execCommand('replace'); },
  });
};


// Optimistic indent: immediately adjust margin-left on the current paragraph
SDE._adjustIndentOptimistic = function(direction) {
  const el = SDE._lastPatchedEl;
  if (!el) return;
  // Walk up to find the div/p with margin-left in its style attribute
  let para = el.parentElement;
  while (para && para.id !== 'preview-container') {
    const style = para.getAttribute('style') || '';
    if (style.includes('margin-left')) {
      const match = style.match(/margin-left:\s*([\d.]+)px/);
      if (match) {
        const current = parseFloat(match[1]);
        const step = 28;
        const newMl = Math.max(0, current + direction * step);
        para.style.marginLeft = newMl + 'px';
        return;
      }
    }
    para = para.parentElement;
  }
};

// Optimistic DOM insert: immediately add a bullet paragraph to the preview
SDE._insertBulletOptimistic = function(indent, bullet) {
  if (!SDE._lastPatchedEl) return;
  // Find the parent paragraph of the last patched element
  const parentPara = SDE._lastPatchedEl.closest('[data-para]') || SDE._lastPatchedEl.parentElement;
  if (!parentPara) return;

  // Clone the paragraph structure (same indent level)
  const newPara = parentPara.cloneNode(true);
  // Clear text content but keep structure
  const span = newPara.querySelector('span');
  if (span) {
    span.textContent = '';
    // Cache it for immediate micro-patching of next typed chars
    SDE._lastPatchedEl = span;
    SDE._lastPatchedLine = SDE._cm ? SDE._cm.getCursor().line : -1;
  }
  // If indented (nested bullet), adjust margin
  if (indent.length > 0) {
    const currentMl = parseFloat(parentPara.style.marginLeft) || 0;
    // Keep same margin — it's the same level
  }
  // Insert after the current paragraph
  parentPara.after(newPara);
};


// Image drag-and-drop: drop image files onto the editor to upload and insert markdown reference
SDE._initDragDrop = function() {
  if (!SDE._cm) return;
  const wrapper = SDE._cm.getWrapperElement();
  if (!wrapper) return;

  wrapper.addEventListener('dragover', function(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  wrapper.addEventListener('drop', async function(e) {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (!files || !files.length) return;

    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;

      // Read file as base64
      let base64;
      try { base64 = await AppUIFileUtils.readBase64(file); }
      catch (error) {
        const message = error.message || 'Could not read image';
        if (window.AppUI && AppUI.toast) AppUI.toast(message, 'error');
        else {
          const status = document.getElementById('app-statusbar');
          if (status) status.textContent = message;
        }
        continue;
      }

      // Determine upload path: images/ subfolder next to current file
      const currentDir = SDE.STATE.currentPath.replace(/\/[^/]+$/, '');
      const imagesDir = currentDir + '/images';
      const uploadPath = imagesDir + '/' + file.name;

      // Upload via file.write_base64 tool
      const result = await SDE.callTool('file.write_base64', {
        path: uploadPath,
        content: base64,
      });

      if (result && !result.error) {
        // Insert markdown image reference at cursor
        const md = `![](./images/${file.name})`;
        SDE._cm.replaceRange(md, SDE._cm.getCursor());
      }
    }
  });
};
