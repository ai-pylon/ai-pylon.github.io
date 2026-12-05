
function _layoutDocxHeaders(root) {
    if (!root || !root.querySelectorAll) return;
    function nextFlowSibling(element) {
      var sibling = element && element.nextElementSibling;
      while (sibling && getComputedStyle(sibling).position === 'absolute') sibling = sibling.nextElementSibling;
      return sibling;
    }
    try {
      Array.prototype.forEach.call(root.querySelectorAll('.page'), function (page) {
        var header = Array.prototype.find.call(page.children, function (c) { return c.classList && c.classList.contains('header'); });
        if (!header) return;
        var pageRect = page.getBoundingClientRect();
        var headerRect = header.getBoundingClientRect();
        var pageStyle = getComputedStyle(page);
        var floatingHeaderBottom = 0;
        Array.prototype.forEach.call(page.querySelectorAll('.docx-header-floating > *'), function (floating) {
          var fr = floating.getBoundingClientRect();
          if (fr.width || fr.height) floatingHeaderBottom = Math.max(floatingHeaderBottom, fr.bottom - pageRect.top);
        });
        var headerBottom = Math.max(0, headerRect.bottom - pageRect.top, floatingHeaderBottom);
        var box = Array.prototype.find.call(page.children, function (c) { return c.classList && c.classList.contains('docx-header-body-content'); });
        if (box) {
          box.style.left = pageStyle.paddingLeft;
          box.style.right = pageStyle.paddingRight;
          if (header.dataset.docxFloatingOnly === 'true') {
            box.style.top = pageStyle.paddingTop;
            box.style.visibility = 'visible';
            var fc = Array.prototype.find.call(page.children, function (c) { return c.classList && c.classList.contains('docx-header-flow-clearance'); });
            if (fc) fc.style.height = box.offsetHeight + 'px';
            return;
          }
          box.style.top = Math.max(0, headerRect.bottom - pageRect.top) + 'px';
          box.style.visibility = 'visible';
          var clearance = Array.prototype.find.call(page.children, function (c) { return c.classList && c.classList.contains('docx-header-flow-clearance'); });
          if (!clearance) return;
          var firstBody = nextFlowSibling(clearance);
          var clearanceRect = clearance.getBoundingClientRect();
          var bodyOffset = firstBody ? firstBody.getBoundingClientRect().top - clearanceRect.bottom : 0;
          var emptyTitleSpacerGap = box.dataset.docxEmptyTitleSpacer === 'true' ? 8 * 96 / 72 : 0;
          var targetFirstBodyTop = box.getBoundingClientRect().bottom - pageRect.top + emptyTitleSpacerGap;
          var clearanceTop = clearanceRect.top - pageRect.top;
          clearance.style.height = Math.max(0, targetFirstBodyTop - clearanceTop - bodyOffset) + 'px';
          return;
        }
        var normalClearance = Array.prototype.find.call(page.children, function (c) { return c.classList && c.classList.contains('docx-header-clearance'); });
        if (!normalClearance) return;
        var fb = nextFlowSibling(normalClearance);
        if (!fb) return;
        var clearanceHeight = normalClearance.getBoundingClientRect().height;
        var baseBodyTop = fb.getBoundingClientRect().top - pageRect.top - clearanceHeight;
        var isContinuedTable = fb.tagName === 'TABLE' && fb.dataset.docxTableContinuation === 'true';
        var minHeaderGap = (fb.tagName === 'TABLE' && !isContinuedTable ? 24 : 10) * 96 / 72;
        var templateHeaderGap = floatingHeaderBottom > 0 ? (parseFloat(page.dataset.docxHeaderDistancePt || '0') || 0) * 96 / 72 : 0;
        var targetBodyTop = floatingHeaderBottom > 0
          ? Math.max(headerBottom + Math.max(minHeaderGap, templateHeaderGap), baseBodyTop + templateHeaderGap)
          : headerBottom + minHeaderGap;
        normalClearance.style.height = Math.max(0, targetBodyTop - baseBodyTop) + 'px';
      });
    } catch (e) { /* best-effort — never break the render */ }
  }

  // Fill the docx header/footer field placeholders the converter emits:
  //   <span data-field="PAGE">…</span>      → this page's 1-based number
  //   <span data-field="NUMPAGES">…</span>  → total page count
  // The converter ships a <script> that does this, but the viewer strips all
  // scripts on inject (security), so we replicate it here over the shadow root.
  // Each page's PAGE span lives inside that page's cloned header, so resolve the
  // number from the owning .page[data-page] (robust to filtered/partial renders).
  function _substituteDocxFields(root) {
    if (!root || !root.querySelectorAll) return;
    try {
      const pages = [...root.querySelectorAll('.page')];
      const total = pages.length;
      root.querySelectorAll('[data-field="NUMPAGES"]').forEach(el => { el.textContent = String(total); });
      root.querySelectorAll('[data-field="PAGE"]').forEach(el => {
        const page = el.closest('.page');
        let n = page && page.getAttribute('data-page');
        if (!n) { const idx = pages.indexOf(page); n = idx >= 0 ? idx + 1 : 1; }
        el.textContent = String(n);
      });
    } catch (e) { /* best-effort — never break the render */ }
  }
export { _layoutDocxHeaders, _substituteDocxFields };

