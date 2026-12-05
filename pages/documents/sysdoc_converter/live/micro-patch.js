/* SysDoc Live Editor — Micro-patch: CM position mapper + DOM patcher
 *
 * Level 3 real-time: detect which paragraph changed, patch just that DOM element.
 * Falls back to full render for structural changes (slide insert/delete, table edits).
 */

// ─── Position Mapper ─────────────────────────────────────────────
// Maps CM cursor/change position to {slide, para, run} in the rendered DOM.

SDE._mapPosition = function(line) {
  if (!SDE._cm) return null;
  const text = SDE._cm.getValue();

  // Find frontmatter end
  let contentStart = 0;
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) contentStart = endFm + 5;
  }

  // Convert line number to character offset
  const lineOffset = SDE._cm.indexFromPos({ line, ch: 0 });

  // If in frontmatter, return null (frontmatter change = full render)
  if (lineOffset < contentStart) return null;

  // Find which slide (split on \n---\n)
  const contentBefore = text.substring(contentStart, lineOffset);
  const slideIdx = (contentBefore.match(/\n---\n/g) || []).length;

  // Account for front page: if frontmatter has front/front_layout, rendered slides are offset by 1
  const hasFrontPage = /\nfront[_:]/.test(text.substring(0, contentStart)) || /\nfront:\s*true/.test(text.substring(0, contentStart));
  const renderedSlide = slideIdx + (hasFrontPage ? 1 : 0);

  // Get the slide's content
  const slides = text.substring(contentStart).split('\n---\n');
  const slideContent = slides[slideIdx] || '';

  // Find position within the slide
  let slideStart = contentStart;
  for (let i = 0; i < slideIdx; i++) {
    slideStart += slides[i].length + 5; // +5 for \n---\n
  }
  const posInSlide = lineOffset - slideStart;

  // Map line within slide to paragraph index
  // Each non-empty line or group of lines between blank lines is roughly a paragraph
  const slideLines = slideContent.split('\n');
  const targetLineInSlide = text.substring(slideStart, lineOffset).split('\n').length - 1;

  // Count paragraphs: headings, bullets, and text blocks
  let paraIdx = 0;
  let inContent = false;
  for (let i = 0; i < slideLines.length && i <= targetLineInSlide; i++) {
    const ln = slideLines[i];
    if (ln.trim() === '') {
      inContent = false;
      continue;
    }
    if (!inContent || ln.match(/^#{1,6}\s/) || ln.match(/^[-*]\s/) || ln.match(/^\d+\.\s/)) {
      if (i > 0 && i <= targetLineInSlide) paraIdx++;
      inContent = true;
    }
  }

  return { slide: renderedSlide, para: paraIdx, line: targetLineInSlide, lineInDoc: line };
};

// ─── Change Classifier ───────────────────────────────────────────
// Classifies a CM change as 'text' (patchable) or 'structural' (needs full render).

SDE._classifyChange = function(change) {
  const fromLine = change.from.line;
  const inserted = change.text.join('\n');
  const removed = change.removed.join('\n');

  // Structural: inserting/removing slide separators
  if (inserted.includes('\n---\n') || removed.includes('\n---\n')) return 'structural';
  if (inserted.includes('---') && inserted.split('\n').some(l => l.trim() === '---')) return 'structural';

  // Structural: changes in frontmatter
  const text = SDE._cm.getValue();
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) {
      const fmEndLine = text.substring(0, endFm + 5).split('\n').length - 1;
      if (fromLine <= fmEndLine) return 'structural';
    }
  }

  // Structural: adding/removing lines (Enter, Backspace across lines)
  const addedLines = inserted.split('\n').length;
  const removedLines = removed.split('\n').length;
  if (addedLines !== removedLines) return 'structural';

  // Structural: editing headings
  if (inserted.match(/^#{1,6}\s/m) || removed.match(/^#{1,6}\s/m)) return 'structural';

  // Structural: the current line is a bullet/list (needs proper formatting from renderer)
  const currentLine = SDE._cm.getLine(fromLine) || '';
  if (currentLine.match(/^\s*[-*]\s/) || currentLine.match(/^\s*\d+\.\s/)) {
    // If editing within the text portion (after the bullet prefix), allow micro-patch
    const prefixLen = currentLine.match(/^(\s*[-*]\s|\s*\d+\.\s)/)?.[0]?.length || 0;
    if (change.from.ch >= prefixLen) return 'text'; // editing text after "- "
    return 'structural'; // editing the prefix itself
  }

  // Structural: if current slide has too many lines (pagination might change)
  // Get capacity from the last render's page count vs line count
  const fullText = SDE._cm.getValue();
  let contentStart2 = 0;
  if (fullText.startsWith('---')) {
    const endFm2 = fullText.indexOf('\n---\n', 3);
    if (endFm2 > 0) contentStart2 = endFm2 + 5;
  }
  const contentBefore = fullText.substring(contentStart2, SDE._cm.indexFromPos({line: fromLine, ch: 0}));
  const slideIdx = (contentBefore.match(/\n---\n/g) || []).length;
  const slides = fullText.substring(contentStart2).split('\n---\n');
  const slideLineCount = (slides[slideIdx] || '').split('\n').length;

  // Use the rendered page count to estimate capacity:
  // If the document currently has N pages for M total lines,
  // then capacity ≈ M / N. Trigger full render when slide exceeds that.
  const totalLines = fullText.split('\n').length;
  const pageCount = document.querySelectorAll('#preview-container [data-slide]').length || 1;
  const estimatedCapacity = Math.max(10, Math.ceil(totalLines / pageCount));

  if (slideLineCount > estimatedCapacity) return 'structural';

  return 'text';
};

// ─── DOM Patcher ─────────────────────────────────────────────────
// Given a position and new text, patches the corresponding DOM element directly.

SDE._patchDOM = function(position, newText) {
  if (!position) return false;
  const container = document.getElementById('preview-container');
  if (!container) return false;

  // Find the page element by data-slide
  const page = container.querySelector(`[data-slide="${position.slide}"]`);
  if (!page) return false;

  // Find the paragraph by data-para
  const para = page.querySelector(`[data-para="${position.para}"]`);
  if (!para) return false;

  // Update the paragraph's text content
  // For simple text changes, just update textContent of the first text span
  const runs = para.querySelectorAll('[data-run]');
  if (runs.length > 0) {
    // Update the specific run if we know which one
    runs[0].textContent = newText;
    return true;
  }

  // Fallback: update the entire paragraph innerHTML with escaped text
  // (preserves the span structure as much as possible)
  const spans = para.querySelectorAll('span');
  if (spans.length === 1) {
    spans[0].textContent = newText;
    return true;
  }

  // Can't patch precisely — signal that full render is needed
  return false;
};

// ─── Paragraph-level patch ────────────────────────────────────────
// More robust: re-render just the paragraph text from the source line.

SDE._patchParagraphText = function(position, oldLineText) {
  if (!position) return false;
  const container = document.getElementById('preview-container');
  if (!container) return false;

  // Find page by data-slide
  let page = null;
  for (const el of container.querySelectorAll('[data-slide]')) {
    if (el.dataset.slide == position.slide) { page = el; break; }
  }
  if (!page) return false;

  if (!SDE._cm) return false;
  const newLineContent = SDE._cm.getLine(position.lineInDoc) || '';

  // New display text (what to set)
  let newDisplayText = newLineContent
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*[-*]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

  if (!newDisplayText) return false;

  // Fast path: reuse cached element
  if (SDE._lastPatchedLine === position.lineInDoc && SDE._lastPatchedEl && document.contains(SDE._lastPatchedEl)) {
    SDE._lastPatchedEl.textContent = newDisplayText;
    return true;
  }

  // Old display text (what's currently in the DOM — for matching)
  let oldDisplayText = (oldLineText || newLineContent)
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*[-*]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

  if (!oldDisplayText) return false;

  // Search for element with EXACT match on old text
  const candidates = page.querySelectorAll('span');
  let bestEl = null;
  let matchCount = 0;

  for (const el of candidates) {
    const elText = el.textContent.trim();
    if (elText === oldDisplayText) {
      bestEl = el;
      matchCount++;
    }
  }

  // Only patch if exactly one match (unambiguous)
  if (matchCount !== 1) bestEl = null;

  if (!bestEl) return false;

  bestEl.textContent = newDisplayText;
  SDE._lastPatchedLine = position.lineInDoc;
  SDE._lastPatchedEl = bestEl;
  return true;
};
SDE._lastPatchedLine = -1;
SDE._lastPatchedEl = null;

// ─── Integration: intercept CM changes for micro-patching ─────────

SDE._lastChangeWasPatched = false;

SDE._tryMicroPatch = function(change) {
  // Classify the change
  const type = SDE._classifyChange(change);
  if (type === 'structural') {
    SDE._lastChangeWasPatched = false;
    return false;
  }

  // Map position
  const pos = SDE._mapPosition(change.from.line);
  if (!pos) {
    SDE._lastChangeWasPatched = false;
    return false;
  }

  // Store old text (before this edit) for matching
  // The change.removed tells us what was there before
  const currentLine = SDE._cm.getLine(change.from.line) || '';
  // Reconstruct what the line looked like before this edit
  const beforeEdit = currentLine.substring(0, change.from.ch) + change.removed.join('\n') + currentLine.substring(change.from.ch + change.text.join('\n').length - (change.text.length > 1 ? 0 : 0));

  const patched = SDE._patchParagraphText(pos, beforeEdit);
  SDE._lastChangeWasPatched = patched;
  return patched;
};
