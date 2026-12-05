// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._layoutDocxHeaderBodyContent = function(container) {
  if (!container) return;
  const pages = Array.from(container.querySelectorAll('.page'));
  const nextFlowSibling = (element) => {
    let sibling = element?.nextElementSibling;
    while (sibling && getComputedStyle(sibling).position === 'absolute') {
      sibling = sibling.nextElementSibling;
    }
    return sibling;
  };
  pages.forEach((page) => {
    const header = Array.from(page.children).find((child) => child.classList?.contains('header'));
    if (!header) return;
    const pageRect = page.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const pageStyle = getComputedStyle(page);
    let floatingHeaderBottom = 0;
    page.querySelectorAll('.docx-header-floating > *').forEach((floating) => {
      const floatingRect = floating.getBoundingClientRect();
      if (floatingRect.width || floatingRect.height) {
        floatingHeaderBottom = Math.max(
          floatingHeaderBottom, floatingRect.bottom - pageRect.top,
        );
      }
    });
    const headerBottom = Math.max(
      0, headerRect.bottom - pageRect.top, floatingHeaderBottom,
    );
    const box = Array.from(page.children).find((child) => child.classList?.contains('docx-header-body-content'));
    if (box) {
      box.style.left = pageStyle.paddingLeft;
      box.style.right = pageStyle.paddingRight;
      if (header.dataset.docxFloatingOnly === 'true') {
        // Floating-only NDS headers contain a page-anchored table rather
        // than normal header flow. Its title belongs at the body text edge.
        box.style.top = pageStyle.paddingTop;
        box.style.visibility = 'visible';
        const floatingClearance = Array.from(page.children).find((child) => child.classList?.contains('docx-header-flow-clearance'));
        if (floatingClearance) floatingClearance.style.height = `${box.offsetHeight}px`;
        return;
      }
      box.style.top = `${Math.max(0, headerRect.bottom - pageRect.top)}px`;
      box.style.visibility = 'visible';
      const clearance = Array.from(page.children).find((child) => child.classList?.contains('docx-header-flow-clearance'));
      if (!clearance) return;
      // Header-owned title content carries its own authored spacing. Place
      // the first body paragraph at the measured bottom of that content,
      // accounting for its own browser leading margin. This avoids adding a
      // synthetic title gap that pushes a first-page Contents index through
      // the lower crop boundary.
      const firstBody = nextFlowSibling(clearance);
      const clearanceRect = clearance.getBoundingClientRect();
      const bodyOffset = firstBody
        ? firstBody.getBoundingClientRect().top - clearanceRect.bottom
        : 0;
      // Word retains a small post-leading after an empty Title paragraph in
      // a header. Browser flow otherwise pulls the following heading upward.
      const emptyTitleSpacerGap = box.dataset.docxEmptyTitleSpacer === 'true'
        ? 8 * 96 / 72
        : 0;
      const targetFirstBodyTop = box.getBoundingClientRect().bottom - pageRect.top
        + emptyTitleSpacerGap;
      const clearanceTop = clearanceRect.top - pageRect.top;
      clearance.style.height = `${Math.max(0, targetFirstBodyTop - clearanceTop - bodyOffset)}px`;
      return;
    }

    // Continuation pages have no title box to reserve space for. Their
    // header grid is still absolutely positioned, so measure it together
    // with its authored header-to-body distance. This is page geometry, not
    // a synthetic empty paragraph before the first body character.
    const normalClearance = Array.from(page.children).find((child) => child.classList?.contains('docx-header-clearance'));
    const firstBody = nextFlowSibling(normalClearance);
    if (!normalClearance || !firstBody) return;
    const clearanceHeight = normalClearance.getBoundingClientRect().height;
    const baseBodyTop = firstBody.getBoundingClientRect().top - pageRect.top - clearanceHeight;
    // A body table (for example the Authors block) has a larger Word header
    // clearance than a continuation-page heading or paragraph.
    // A table continued from the preceding physical page resumes at the
    // ordinary continuation-page gutter. A new table after a header keeps
    // the larger authored separation used by NDS cover blocks.
    const isContinuedTable = firstBody.tagName === 'TABLE'
      && firstBody.dataset.docxTableContinuation === 'true';
    const minHeaderGap = (firstBody.tagName === 'TABLE' && !isContinuedTable ? 24 : 10) * 96 / 72;
    const templateHeaderGap = floatingHeaderBottom > 0
      ? (parseFloat(page.dataset.docxHeaderDistancePt || '0') || 0) * 96 / 72
      : 0;
    // A page that starts after a rendered break retains the template's
    // header-to-body gutter from the crop/text boundary. Keep that geometry
    // as a page spacer rather than turning it into an editable blank line.
    const targetBodyTop = floatingHeaderBottom > 0
      ? Math.max(
        headerBottom + Math.max(minHeaderGap, templateHeaderGap),
        baseBodyTop + templateHeaderGap,
      )
      : headerBottom + minHeaderGap;
    normalClearance.style.height = `${Math.max(0, targetBodyTop - baseBodyTop)}px`;
  });
};

// Refresh toolbar, statusbar, and properties panel
