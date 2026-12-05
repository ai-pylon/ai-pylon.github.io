/* Live editor preview: render coordination-html. */
SDE._applyFullHtml = function(container, html) {
  SDE._savePreviewPosition?.();
  SDE._setPreviewHtml?.(html);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
  const styles = styleMatch ? styleMatch.join('\n') : '';
  const body = bodyMatch ? bodyMatch[1] : html;
  const scrollTop = container.scrollTop;
  container.innerHTML = (styles ? styles + '\n' : '') + body;
  container.scrollTop = scrollTop;
  SDE._layoutDocxHeaderBodyContent?.(container);
  SDE._fitPreviewPages?.(container);
  const pages = container.querySelectorAll('.page, .slide, section');
  SDE.STATE.slideCount = pages.length || 1;
  SDE._updatePreviewFields(container);
  SDE._previewMounted?.(container, { path: SDE.STATE.currentPath, generation: SDE._openGeneration });
  container.style.opacity = '1';
  SDE._renderInFlight = false;
  SDE._structuralRenderPending = false;
  SDE._lastPatchedEl = null;
  SDE._lastPatchedLine = -1;
  if (SDE._cm) {
    const curLine = SDE._cm.getCursor().line;
    const renderedLines = (SDE._lastRenderedText || '').split('\n');
    const lineContent = renderedLines[curLine] || SDE._cm.getLine(curLine) || '';
    const displayText = lineContent.replace(/^#{1,6}\s+/,'').replace(/^\s*[-*]\s+/,'').replace(/^\s*\d+\.\s+/,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1').trim();
    if (displayText) {
      for (const el of container.querySelectorAll('span')) {
        if (el.children.length === 0 && el.textContent.trim() === displayText) {
          SDE._lastPatchedEl = el;
          SDE._lastPatchedLine = curLine;
          break;
        }
      }
    } else {
      const pos = SDE._mapPosition ? SDE._mapPosition(curLine) : null;
      if (pos) {
        let page = null;
        for (const el of container.querySelectorAll('[data-slide]')) {
          if (el.dataset.slide == pos.slide) { page = el; break; }
        }
        if (page) {
          const paras = page.querySelectorAll('[data-para]');
          const lastPara = paras[paras.length - 1];
          if (lastPara) {
            const span = lastPara.querySelector('span');
            if (span && span.textContent.trim() === '') {
              SDE._lastPatchedEl = span;
              SDE._lastPatchedLine = curLine;
            }
          }
        }
      }
    }
  }
};

SDE._updatePreviewFields = function(container) {
  const pages = container.querySelectorAll('.page, .slide, section');
  const total = pages.length;
  container.querySelectorAll('[data-field=NUMPAGES]').forEach(el => { el.textContent = total; });
  container.querySelectorAll('[data-field=PAGE]').forEach(el => {
    const page = el.closest('.page, .slide, section');
    if (page) el.textContent = [].indexOf.call(pages, page) + 1;
  });
};

SDE._updateUrl = function() {
  if (!SDE.STATE.currentPath) return;
  const url = new URL(window.location);
  url.searchParams.set('path', SDE.STATE.currentPath);
  if (typeof SDE._showHiddenDocx === 'boolean') {
    url.searchParams.set('show_hidden', SDE._showHiddenDocx ? '1' : '0');
  }
  if (typeof SDE._liveEditMode === 'boolean') {
    url.searchParams.set('live_edit', SDE._liveEditMode ? '1' : '0');
  }
  if (typeof SDE._showDocxCropMarks === 'boolean') {
    url.searchParams.set('crop_marks', SDE._showDocxCropMarks ? '1' : '0');
  }
  window.history.replaceState(null, '', url.toString());
};

SDE._rewriteRelativePaths = function(html, baseUrl) {
  return html.replace(/(src|href)="(?!https?:\/\/|data:|\/|#)([^"]+)"/g, (match, attr, relPath) => {
    return `${attr}="${baseUrl}${relPath}"`;
  });
};
