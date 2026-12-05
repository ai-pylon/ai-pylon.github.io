/* Native PPTX runs. */
SDE.PptxRuns = (() => ({
_bindNativePptxRuns: function(renderedPage, slide) {
  const claimedShapes = new Set();
  // a TABLE CELL 'shape' (shape key '<frame id>:<row>:<col>') binds inside its frame's rendered table: the td marked
  // data-cell="<row>:<col>" (the model renderer), else the td at that row / column (a table without merged cells)
  const cellElement = (shape) => {
    const frame = Array.from(renderedPage.querySelectorAll('[data-shape]')).find((element) => element.dataset.shape === shape.frame_name);
    if (!frame) return null;
    const marked = frame.querySelector(`td[data-cell="${shape.row}:${shape.col}"]`);
    if (marked) return marked;
    const row = frame.querySelectorAll('tr')[shape.row];
    const cells = row ? row.querySelectorAll('td, th') : [];
    return cells.length && !frame.querySelector('td[colspan], td[rowspan], th[colspan], th[rowspan]') ? cells[shape.col] || null : null;
  };
  for (const shape of slide.shapes || []) {
    const renderedShape = shape.table ? cellElement(shape) : Array.from(renderedPage.querySelectorAll('[data-shape]')).find((element) => (
      !claimedShapes.has(element) && element.dataset.shape === shape.name
    ));
    if (!renderedShape) continue;
    if (!shape.table) claimedShapes.add(renderedShape);
    for (const paragraph of shape.paragraphs || []) {
      const renderedParagraph = Array.from(renderedShape.querySelectorAll('[data-para]')).find((element) => (
        Number(element.dataset.para) === Number(paragraph.paragraph)
      ));
      if (!renderedParagraph) continue;
      const claimedRuns = new Set();
      for (const run of paragraph.runs || []) {
        // The renderer may insert a display-only bullet span before the
        // original OOXML run. Match source text rather than data-run's display
        // ordinal, so bullets never become editable targets.
        const runEl = Array.from(renderedParagraph.querySelectorAll('[data-run]')).find((element) => {
          if (claimedRuns.has(element)) return false;
          const renderedText = element.textContent || '';
          return renderedText === run.text
            || (!run.text && renderedText.replace(/\u00a0/g, '').trim() === '');
        });
        if (!runEl) continue;
        claimedRuns.add(runEl);
        runEl.classList.add('sde-pptx-run');
        runEl.contentEditable = 'true';
        runEl.spellcheck = true;
        runEl.dataset.sourceSlide = String(slide.slide);
        runEl.dataset.sourceShape = String(shape.shape);
        runEl.dataset.sourceShapeName = shape.name || '';
        runEl.dataset.sourceParagraph = String(paragraph.paragraph);
        runEl.dataset.sourceRun = String(run.run);
        runEl.dataset.sourceSession = String(SDE.STATE.sessionId);
        runEl.dataset.sourceGeneration = String(SDE._openGeneration);
        runEl.dataset.savedText = run.text || '';
      }
    }
  }
},

_caretOffsetInPptxRun: function(runEl) {
  const selection = window.getSelection?.();
  if (!selection?.rangeCount) return runEl.textContent.length;
  const range = selection.getRangeAt(0);
  if (!runEl.contains(range.startContainer)) return runEl.textContent.length;
  const before = range.cloneRange();
  before.selectNodeContents(runEl);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
}
}))();
