/* SysDoc Live Editor — Outline/TOC panel
 * Scans CM content for headings and renders a clickable list.
 */

SDE.renderOutline = function(el) {
  if (!SDE._cm) {
    el.innerHTML = '<div style="padding:12px;color:#888;font-size:12px">No editor active</div>';
    return;
  }

  const headings = SDE._extractHeadings();
  if (!headings.length) {
    el.innerHTML = '<div style="padding:12px;color:#888;font-size:12px">No headings found</div>';
    return;
  }

  let html = '<div class="outline-list" style="padding:8px">';
  for (const h of headings) {
    const indent = (h.level - 2) * 12;
    const cls = h.level === 2 ? 'outline-h2' : 'outline-h3';
    html += `<div class="outline-item ${cls}" style="padding:3px 8px 3px ${8 + indent}px;cursor:pointer;font-size:12px;border-radius:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" data-line="${h.line}" onclick="SDE._scrollToLine(${h.line})" title="${h.text}">${h.text}</div>`;
  }
  html += '</div>';
  el.innerHTML = html;
};

SDE._extractHeadings = function() {
  if (!SDE._cm) return [];
  const headings = [];
  const lineCount = SDE._cm.lineCount();
  for (let i = 0; i < lineCount; i++) {
    const line = SDE._cm.getLine(i);
    const m = line.match(/^(#{2,3})\s+(.+)/);
    if (m) {
      headings.push({ level: m[1].length, text: m[2].trim(), line: i });
    }
  }
  return headings;
};

SDE._scrollToLine = function(line) {
  if (!SDE._cm) return;
  SDE._cm.setCursor({ line: line, ch: 0 });
  SDE._cm.scrollIntoView({ line: line, ch: 0 }, 100);
  SDE._cm.focus();
};

// Refresh outline when content changes
SDE._refreshOutline = function() {
  const outlineEl = document.querySelector('[data-tab-id="outline"] .outline-list')?.parentElement
    || document.querySelector('.appui-sidebar-tab-content[data-active="outline"]');
  // Try to find the outline tab content
  const tabs = document.querySelectorAll('.appui-tab-panel, [data-tab-panel="outline"]');
  for (const tab of tabs) {
    if (tab.querySelector('.outline-list') || tab.querySelector('.outline-item')) {
      SDE.renderOutline(tab);
      return;
    }
  }
};
