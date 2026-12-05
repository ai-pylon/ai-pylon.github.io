/* SysDoc Live Editor — Version History
 * Tracks saves in localStorage (max 20 entries per file).
 * Shows history in the right sidebar or as a dropdown.
 */

SDE.renderHistory = function(el) {
  el.innerHTML = `<div class="history-panel" style="padding:8px">
    <h4 style="margin:0 0 8px;font-size:11px;color:#888;text-transform:uppercase">Save History</h4>
    <div id="sde-history-list" style="display:flex;flex-direction:column;gap:2px;max-height:400px;overflow-y:auto">
      ${SDE._renderHistoryEntries()}
    </div>
  </div>`;
};

SDE._getHistoryKey = function() {
  if (!SDE.STATE.filename) return null;
  return 'sde-history-' + SDE.STATE.filename;
};

SDE._getHistory = function() {
  const key = SDE._getHistoryKey();
  if (!key) return [];
  try {
    return JSON.parse(AppUIStorage.get(key) || '[]');
  } catch (e) {
    return [];
  }
};

SDE._saveHistory = function() {
  const key = SDE._getHistoryKey();
  if (!key) return;

  const text = SDE._cm ? SDE._cm.getValue() : '';
  const lineCount = text.split('\n').length;

  // Count slides (--- separators after frontmatter)
  let slideCount = 1;
  let contentStart = 0;
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) contentStart = endFm + 5;
  }
  const contentPart = text.substring(contentStart);
  slideCount = contentPart.split('\n---\n').length;

  const entry = {
    timestamp: new Date().toISOString(),
    lineCount,
    slideCount,
  };

  const history = SDE._getHistory();
  history.unshift(entry);

  // Cap at 20 entries
  if (history.length > 20) history.length = 20;

  AppUIStorage.set(key, JSON.stringify(history));

  // Refresh the history panel if visible
  const listEl = document.getElementById('sde-history-list');
  if (listEl) listEl.innerHTML = SDE._renderHistoryEntries();
};

SDE._renderHistoryEntries = function() {
  const history = SDE._getHistory();

  if (!history.length) {
    return '<div style="color:#888;font-size:12px;padding:4px">No save history yet</div>';
  }

  return history.map((entry, i) => {
    const date = new Date(entry.timestamp);
    const timeStr = date.toLocaleString(undefined, {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });

    // Calculate diff from previous entry
    let diffStr = '';
    if (i < history.length - 1) {
      const prev = history[i + 1];
      const lineDiff = entry.lineCount - prev.lineCount;
      const slideDiff = entry.slideCount - prev.slideCount;
      const parts = [];
      if (lineDiff !== 0) parts.push(`${lineDiff > 0 ? '+' : ''}${lineDiff} lines`);
      if (slideDiff !== 0) parts.push(`${slideDiff > 0 ? '+' : ''}${slideDiff} slides`);
      diffStr = parts.length ? parts.join(', ') : 'no change';
    } else {
      diffStr = 'initial';
    }

    return `<div class="sde-history-entry" onclick="SDE._showHistoryDiff(${i})"
      style="padding:6px 8px;border-radius:3px;cursor:pointer;font-size:11px;border:1px solid transparent;transition:background 0.15s"
      onmouseenter="this.style.background='var(--hover-color, #f5f5f5)'"
      onmouseleave="this.style.background='transparent'">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span style="font-weight:500">${timeStr}</span>
        <span style="color:#888;font-size:10px">${entry.lineCount}L / ${entry.slideCount}S</span>
      </div>
      <div style="color:#666;font-size:10px;margin-top:2px">${diffStr}</div>
    </div>`;
  }).join('');
};

SDE._showHistoryDiff = function(index) {
  const history = SDE._getHistory();
  if (index >= history.length) return;

  const entry = history[index];
  const prev = index < history.length - 1 ? history[index + 1] : null;

  const date = new Date(entry.timestamp).toLocaleString();
  let body = `<p><strong>Saved:</strong> ${date}</p>`;
  body += `<p><strong>Lines:</strong> ${entry.lineCount} | <strong>Slides:</strong> ${entry.slideCount}</p>`;

  if (prev) {
    const lineDiff = entry.lineCount - prev.lineCount;
    const slideDiff = entry.slideCount - prev.slideCount;
    body += `<hr style="margin:8px 0;border:none;border-top:1px solid #eee">`;
    body += `<p><strong>Changes from previous save:</strong></p>`;
    body += `<p>Lines: ${lineDiff > 0 ? '+' : ''}${lineDiff} (${prev.lineCount} → ${entry.lineCount})</p>`;
    body += `<p>Slides: ${slideDiff > 0 ? '+' : ''}${slideDiff} (${prev.slideCount} → ${entry.slideCount})</p>`;
  } else {
    body += `<p style="color:#888;margin-top:8px">First recorded save</p>`;
  }

  if (typeof AppUIDialog !== 'undefined') {
    AppUIDialog.show({ title: 'Save History', body });
  } else {
    alert(`Saved: ${date}\nLines: ${entry.lineCount}, Slides: ${entry.slideCount}`);
  }
};

// Hook into save — record history after each save
(function() {
  const origSave = SDE.save;
  SDE.save = async function() {
    await origSave.call(SDE);
    // Only record if save succeeded (not dirty anymore)
    if (!SDE.STATE.dirty) {
      SDE._saveHistory();
    }
  };
})();
