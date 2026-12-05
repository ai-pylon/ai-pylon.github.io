/* Document editing actions. Export lives in converter.js. */
SDE.insertSlide = function() {
  if (!SDE._cm) return;
  const cursor = SDE._cm.getCursor();
  const line = cursor.line;
  // Insert slide separator + heading after current line
  SDE._cm.replaceRange('\n\n---\n\n## New Slide\n\n', { line: line, ch: SDE._cm.getLine(line).length });
  // Move cursor to heading
  SDE._cm.setCursor({ line: line + 5, ch: 3 });
  SDE._cm.focus();
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
};

SDE.insertImage = function() {
  const path = prompt('Image path (relative to file):');
  if (!path) return;
  if (!SDE._cm) return;
  SDE._cm.replaceSelection(`![](${path})`);
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
};

SDE.goToSlide = function(n) {
  SDE.STATE.currentSlide = n;
  SDE._syncPageList?.();
  if (SDE.STATE.sessionId && !SDE._isConvertedSource?.()) {
    SDE.loadPreview(n);
  } else if (SDE._cm) {
    // Scroll editor to Nth slide separator
    const text = SDE._cm.getValue();
    let contentStart = 0;
    if (text.startsWith('---')) {
      const endFm = text.indexOf('\n---\n', 3);
      if (endFm > 0) contentStart = endFm + 5;
    }
    let pos = contentStart;
    for (let i = 1; i < n; i++) {
      const idx = text.indexOf('\n---\n', pos);
      if (idx === -1) break;
      pos = idx + 5;
    }
    const cmPos = SDE._cm.posFromIndex(pos);
    SDE._cm.setCursor(cmPos);
    SDE._cm.scrollIntoView(cmPos, 100);
  }
  // Do not remount the shell here: a full refresh replaces the preview and
  // CodeMirror instances. The toolbar/status/properties are enough.
  SDE._refreshUI?.();
};
