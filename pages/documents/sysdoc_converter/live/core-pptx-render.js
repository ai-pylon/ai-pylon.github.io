/* Native PPTX render. */
SDE.PptxRender = (() => ({
_renderNativePptxEditor: function(pane, slides) {
  const scope = SDE.PptxUI.begin(pane);
  // Keep the same model object used by the preview-refresh callback. Text
  // edits can then update it immediately, before the right-side preview
  // remounts and asks Visual to mirror that page again.
  SDE._pptxVisualModel = slides;
  pane.classList.remove('sde-visual-editor', 'sde-native-docx-pane');
  pane.classList.add('sde-native-pptx-pane');
  pane.replaceChildren();
  const usableSlides = slides.length ? slides : [{ slide: 0, number: 1, width: 1280, height: 720, background: '#fff', shapes: [] }];
  let selected = Math.min(Math.max(0, SDE._pptxVisualSlide || 0), usableSlides.length - 1);
  SDE._pptxVisualSlide = selected;

  const header = document.createElement('div');
  header.className = 'sde-native-editor-header';
  header.innerHTML = '<strong>PPTX slide text</strong><span>Enter: new bullet · Shift+Enter: line break · Tab / Shift+Tab: indent / outdent.</span>';
  const rendererStatus = document.createElement('span');
  rendererStatus.className = 'sde-pptx-renderer-status';
  header.appendChild(rendererStatus);
  pane.appendChild(header);

  const picker = document.createElement('div');
  picker.className = 'sde-pptx-slide-picker';
  picker.setAttribute('role', 'tablist');
  pane.appendChild(picker);

  const stage = document.createElement('div');
  stage.className = 'sde-pptx-stage';
  pane.appendChild(stage);
  SDE.PptxUI.watch(scope,pane,stage);

  const renderSelectedSlide = () => {
    if (!scope.current()) return;
    const slide = usableSlides[selected];
    SDE._pptxVisualSlide = selected;
    const width = Number(slide.width) || 1280;
    const height = Number(slide.height) || 720;
    const shell = document.createElement('div');
    shell.className = 'sde-pptx-canvas-shell';
    const canvas = document.createElement('div');
    canvas.className = 'sde-pptx-canvas';
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.setAttribute('aria-busy', 'true');
    shell.appendChild(canvas);
    stage.replaceChildren(shell);
    const fit = () => {
      const scale = Math.min(1, Math.max(0.1, (stage.clientWidth - 24) / width));
      shell.style.width = `${Math.ceil(width * scale)}px`;
      shell.style.height = `${Math.ceil(height * scale)}px`;
      canvas.style.transform = `scale(${scale})`;
    };
    fit();
    SDE._pptxVisualResizeObserver?.disconnect?.();
    if (typeof ResizeObserver !== 'undefined') {
      // Defer fit() to the next frame so the scale change it applies doesn't
      // re-trigger this observer in the same frame (the benign ResizeObserver
      // loop warning).
      let _pend = false;
      const observer = new ResizeObserver(() => {
        if (_pend) return; _pend = true;
        requestAnimationFrame(() => { _pend = false; if (scope.current()) fit(); });
      });
      SDE._pptxVisualResizeObserver = observer; observer.observe(stage);
      scope.add(() => {observer.disconnect(); if (SDE._pptxVisualResizeObserver === observer) SDE._pptxVisualResizeObserver = null;});
    }

    // Prefer a local DOM renderer over the normalized converter model.
    // Slides requiring converter-only SVG or geometry retain the exact server
    // page as their safe fallback.
    let renderedPage = SDE.renderPptxModelPage?.(
      SDE._pptxRenderModel?.children?.[Number(slide.slide)], slide.slide,
    );
    if (!renderedPage) {
      const sourcePage = Array.from(document.querySelectorAll('#preview-container .page, #preview-container .slide'))
        .find((element) => Number(element.dataset.slide) === Number(slide.slide));
      if (!sourcePage) {
        canvas.classList.add('sde-pptx-render-pending');
        canvas.textContent = 'Preparing rendered slide…';
        rendererStatus.textContent = 'Preparing server-rendered fallback…';
        return;
      }
      renderedPage = sourcePage.cloneNode(true);
      renderedPage.dataset.sdeRenderer = 'server';
    }
    renderedPage.classList.add('sde-pptx-rendered-page');
    renderedPage.style.position = 'absolute';
    renderedPage.style.top = '0';
    renderedPage.style.left = '0';
    renderedPage.style.margin = '0';
    renderedPage.style.transform = 'none';
    SDE._bindNativePptxRuns(renderedPage, slide);
    canvas.replaceChildren(renderedPage);
    canvas.setAttribute('aria-busy', 'false');
    // Live edit augments the same rendered slide with object-level selection
    // (text, tables, images). Keep the normal Visual tab independent.
    SDE._onPptxEditorRendered?.(pane);
    rendererStatus.textContent = renderedPage.dataset.sdeRenderer === 'model'
      ? 'Client model renderer'
      : 'Server renderer (complex slide fallback)';
  };

  scope.listen(stage,'keydown', (event) => {
    if (!scope.current()) return;
    const run = event.target.closest?.('.sde-pptx-run');
    if (!run || event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      SDE._applyPptxStructure(run, event.shiftKey ? 'break' : 'split', SDE._caretOffsetInPptxRun(run));
    } else if (event.key === 'Tab') {
      event.preventDefault();
      SDE._applyPptxStructure(run, 'level', event.shiftKey ? -1 : 1);
    }
  });
  scope.listen(stage,'paste', (event) => {
    if (!scope.current()) return;
    const run = event.target.closest?.('.sde-pptx-run');
    const pasted = event.clipboardData?.getData('text/plain');
    if (!run || pasted == null) return;
    event.preventDefault();
    document.execCommand('insertText', false, pasted.replace(/[\r\n]+/g, ' '));
  });
  scope.listen(stage,'input', (event) => {
    if (!scope.current()) return;
    const run = event.target.closest?.('.sde-pptx-run');
    if (run) SDE._queuePptxRunUpdate(run);
  });
  usableSlides.forEach((item,index) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = index === selected ? 'active' : ''; button.dataset.tab = String(index);
    button.textContent = String(item.number || index + 1); button.title = 'Slide ' + (item.number || index + 1);
    picker.appendChild(button);
  });
  const tabs = AppUI.components.Tabs.bind({container:picker,onSwitch:({id}) => {
    if (!scope.current() || Number(id) === selected) return;
    selected = Number(id); renderSelectedSlide();
  }});
  scope.add(() => tabs.destroy());
  // right-click a slide number: duplicate / move / delete that slide (native slide structure, undoable)
  scope.listen(picker, 'contextmenu', (event) => {
    const button = event.target.closest?.('button[data-tab]');
    if (!scope.current() || !button || !slides.length) return;
    const menu = SDE._showPptxSlideMenu(event, Number(button.dataset.tab), slides.length);
    scope.add(() => {if (menu?.isConnected) AppUI.components.ContextMenu.close();});
  });
  if (slides.length) SDE._bindPptxSlideTools(scope, header, picker, () => selected, slides.length);
  picker.title = 'Drag a slide number to reorder · right-click for more';
  SDE._refreshNativePptxVisual = renderSelectedSlide;
  scope.add(() => {if (SDE._refreshNativePptxVisual === renderSelectedSlide) SDE._refreshNativePptxVisual = null;});
  renderSelectedSlide();
}
}))();
