/* SysDoc Live Editor — Scroll Sync: bidirectional editor ↔ preview sync
 * Borrowed from marp_editor: cursor position in editor → scroll preview to that page,
 * and scroll in preview → highlight the corresponding source region.
 */

SDE._scrollSyncEnabled = true;
SDE._scrollSource = ''; // 'editor' or 'preview' — prevents feedback loops
SDE._scrollTimer = null;

// Editor → Preview: when cursor moves, scroll preview to the right page
SDE._syncEditorToPreview = function() {
  if (!SDE._scrollSyncEnabled || SDE._scrollSource === 'preview') return;
  if (!SDE._cm) return;

  const slideIdx = SDE._getCurrentSlideIndex();
  const container = document.getElementById('preview-container');
  if (!container) return;

  const pages = container.querySelectorAll('.page, .slide, section');
  if (!pages.length) return;

  // Account for front page
  const text = SDE._cm.getValue();
  const hasFront = /\nfront_layout:\s*\S/.test(text) || /\nfront:\s*(true|[^f\n])/.test(text);
  let targetIdx;
  if (slideIdx === -1) {
    targetIdx = 0; // frontmatter → front page
  } else {
    targetIdx = slideIdx + (hasFront ? 1 : 0);
  }
  targetIdx = Math.min(Math.max(targetIdx, 0), pages.length - 1);

  SDE._scrollSource = 'editor';
  clearTimeout(SDE._scrollTimer);
  SDE._scrollTimer = setTimeout(() => { SDE._scrollSource = ''; }, 800);

  if (pages[targetIdx]) {
    pages[targetIdx].scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

// Preview → Editor: when scrolling preview, move editor to corresponding source
SDE._syncPreviewToEditor = function() {
  if (!SDE._scrollSyncEnabled || SDE._scrollSource === 'editor') return;
  if (!SDE._cm) return;

  const container = document.getElementById('preview-container');
  if (!container) return;

  const pages = container.querySelectorAll('.page, .slide, section');
  if (!pages.length) return;

  // Find which page is at the top of the viewport
  const containerRect = container.getBoundingClientRect();
  let visibleIdx = 0;
  for (let i = 0; i < pages.length; i++) {
    const rect = pages[i].getBoundingClientRect();
    if (rect.top <= containerRect.top + 20) visibleIdx = i;
  }

  SDE._scrollSource = 'preview';
  clearTimeout(SDE._scrollTimer);
  SDE._scrollTimer = setTimeout(() => { SDE._scrollSource = ''; }, 800);

  // Scroll editor to the corresponding slide separator
  SDE._scrollEditorToSlide(visibleIdx);
};

// Helper: get which slide index the cursor is in (0-based, -1 = frontmatter)
SDE._getCurrentSlideIndex = function() {
  if (!SDE._cm) return -1;
  const text = SDE._cm.getValue();
  const cursor = SDE._cm.getCursor();
  const cursorPos = SDE._cm.indexFromPos(cursor);

  // Check frontmatter
  let contentStart = 0;
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) {
      contentStart = endFm + 5;
      if (cursorPos <= endFm + 4) return -1;
    }
  }

  // Count --- separators before cursor
  const textAfterFm = text.substring(contentStart, cursorPos);
  return (textAfterFm.match(/\n---\n/g) || []).length;
};

// Helper: scroll editor to Nth slide
SDE._scrollEditorToSlide = function(renderedIdx) {
  if (!SDE._cm) return;
  const text = SDE._cm.getValue();
  const hasFront = /\nfront_layout:\s*\S/.test(text) || /\nfront:\s*(true|[^f\n])/.test(text);

  if (hasFront && renderedIdx === 0) {
    SDE._cm.scrollTo(0, 0);
    return;
  }

  const sourceIdx = Math.max(0, renderedIdx - (hasFront ? 1 : 0));

  // Skip frontmatter
  let contentStart = 0;
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) contentStart = endFm + 5;
  }

  // Find Nth separator
  let pos = contentStart;
  for (let i = 0; i < sourceIdx; i++) {
    const sepIdx = text.indexOf('\n---\n', pos);
    if (sepIdx === -1) break;
    pos = sepIdx + 5;
  }

  const cmPos = SDE._cm.posFromIndex(pos);
  const targetTop = SDE._cm.heightAtLine(cmPos.line, 'local');
  SDE._cm.getScrollerElement().scrollTo({ top: targetTop, behavior: 'smooth' });
};

// Wire scroll sync after CM is created
SDE._wireScrollSync = function() {
  if (!SDE._cm) return;

  // Editor scroll → sync preview
  SDE._cm.on('scroll', () => {
    if (!SDE._scrollSyncEnabled || SDE._scrollSource === 'preview') return;
    const info = SDE._cm.getScrollInfo();
    const topLine = SDE._cm.lineAtHeight(info.top, 'local');
    const topPos = SDE._cm.indexFromPos({ line: topLine, ch: 0 });

    // Determine which slide the top of the viewport is in
    const text = SDE._cm.getValue();
    let contentStart = 0;
    if (text.startsWith('---')) {
      const endFm = text.indexOf('\n---\n', 3);
      if (endFm > 0) contentStart = endFm + 5;
    }
    if (topPos < contentStart) {
      SDE._syncEditorToPreview(); // in frontmatter
      return;
    }
    const textToTop = text.substring(contentStart, topPos);
    const slideIdx = (textToTop.match(/\n---\n/g) || []).length;

    const container = document.getElementById('preview-container');
    if (!container) return;
    const pages = container.querySelectorAll('.page, .slide, section');
    const hasFront = /\nfront_layout:\s*\S/.test(text) || /\nfront:\s*(true|[^f\n])/.test(text);
    const targetIdx = slideIdx + (hasFront ? 1 : 0);

    if (pages[targetIdx]) {
      SDE._scrollSource = 'editor';
      clearTimeout(SDE._scrollTimer);
      SDE._scrollTimer = setTimeout(() => { SDE._scrollSource = ''; }, 800);
      pages[targetIdx].scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // Preview scroll → sync editor
  const container = document.getElementById('preview-container');
  if (container) {
    container.addEventListener('scroll', SDE._syncPreviewToEditor);
  }

  // Cursor activity → sync preview (click somewhere in editor)
  SDE._cm.on('cursorActivity', SDE._syncEditorToPreview);
};
