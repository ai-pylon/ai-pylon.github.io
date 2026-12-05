// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._fitPreviewPages = function(container) {
  if (!container) return;
  const availableWidth = Math.max(1, container.clientWidth - 32);
  const pages = Array.from(container.querySelectorAll('.page, .slide'));

  // Three passes (frame DOM writes -> ALL measurements -> style writes) instead of measure + write per page: each
  // interleaved read of offsetWidth/offsetHeight after a style write forced a fresh layout of the whole preview, i.e.
  // N full layouts for an N-slide deck (~0.3-0.5 s on 126 slides - NEXT_ROUND #20).
  const units = [];
  for (const page of pages) {
    // A DOCX page has a sibling crop-mark overlay. Transform its enclosing
    // document frame as one unit, otherwise the overlay would be left behind
    // when the paper is fitted into the preview pane.
    const unit = page.parentElement?.classList.contains('docx-page-frame')
      ? page.parentElement
      : page;
    let frame = unit.parentElement?.classList.contains('sde-preview-page-frame')
      ? unit.parentElement
      : null;
    if (!frame) {
      frame = document.createElement('div');
      frame.className = 'sde-preview-page-frame';
      unit.before(frame);
      frame.appendChild(unit);
    }
    units.push({unit, frame});
  }
  const measured = units.map(({unit}) => [
    Number(unit.dataset.sdePreviewWidth) || unit.offsetWidth,
    Number(unit.dataset.sdePreviewHeight) || unit.offsetHeight,
  ]);
  units.forEach(({unit, frame}, i) => {
    const [naturalWidth, naturalHeight] = measured[i];
    if (!naturalWidth || !naturalHeight) return;
    unit.dataset.sdePreviewWidth = naturalWidth;
    unit.dataset.sdePreviewHeight = naturalHeight;

    const scale = Math.min(1, availableWidth / naturalWidth);
    frame.style.height = `${Math.ceil(naturalHeight * scale)}px`;
    unit.style.position = 'absolute';
    unit.style.top = '0';
    unit.style.left = '50%';
    unit.style.margin = '0';
    unit.style.transformOrigin = 'top center';
    unit.style.transform = `translateX(-50%) scale(${scale})`;
  });

  if (typeof ResizeObserver !== 'undefined' && SDE._previewResizeContainer !== container) {
    SDE._previewResizeObserver?.disconnect();
    let frame = null;
    SDE._previewResizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => SDE._fitPreviewPages(container));
    });
    SDE._previewResizeObserver.observe(container);
    SDE._previewResizeContainer = container;
  }
};

// Left editor surface ------------------------------------------------------
//
// Markdown has two synchronized ways to edit the same source: a document-like
// visual line editor and the full Marp source editor. DOCX keeps its native
// run editor in the Visual tab and exposes a generated, read-only Marp draft
// in the Marp tab.
