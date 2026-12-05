/* Live selection; ordered classic script for standalone exports. */
(function(){
  const RUN_SELECTOR = SDE.LiveEditUI.RUN_SELECTOR;
SDE._liveEditRootIsCurrent = function(root, generation) {
    return SDE.isLiveEditMode?.()
      && generation === SDE._liveEditGeneration
      && root?.isConnected;
  };

SDE._getLiveSelectedRuns = function() {
    const root = SDE._liveEditRoot;
    if (!root?.isConnected) return [];
    const selection = window.getSelection?.();
    if (selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      const runs = Array.from(root.querySelectorAll(RUN_SELECTOR)).filter((run) => {
        try { return range.intersectsNode(run); } catch (_) { return false; }
      });
      if (runs.length) return runs;
    }
    return SDE._liveEditActiveRun?.isConnected ? [SDE._liveEditActiveRun] : [];
  };

SDE._liveObjectKind = function(object) {
    if (object.querySelector('table')) return 'table';
    if (object.querySelector('img, svg')) return 'image';
    if (object.querySelector('.sde-pptx-run, .sde-native-run')) return 'text';
    return 'shape';
  };

SDE._getLiveObjects = function() {
    const root = SDE._liveEditRoot;
    if (!root?.isConnected) return [];
    return Array.from(root.querySelectorAll('.sde-live-object')).sort((left, right) => {
      const top = Number.parseFloat(left.dataset.liveObjectTop) - Number.parseFloat(right.dataset.liveObjectTop);
      if (Math.abs(top) > 8) return top;
      return Number.parseFloat(left.dataset.liveObjectLeft) - Number.parseFloat(right.dataset.liveObjectLeft);
    });
  };

SDE._refreshLiveObjectStatus = function() {
    const root = SDE._liveEditRoot;
    if (!root?.isConnected) return;
    const objects = SDE._getLiveObjects();
    const selected = SDE._liveSelectedObject?.isConnected ? SDE._liveSelectedObject : null;
    const index = selected ? objects.indexOf(selected) : -1;
    const status = root.querySelector('[data-live-object-status]');
    if (status) status.textContent = index >= 0
      ? `${selected.dataset.liveObjectKind} ${index + 1}/${objects.length}`
      : `${objects.length} navigation items`;
    root.querySelectorAll('[data-live-action="previous-object"], [data-live-action="next-object"]')
      .forEach((button) => { button.disabled = objects.length < 2; });
  };

SDE.selectLiveObject = function(object, options = {}) {
    if (!object?.isConnected) return;
    const root = SDE._liveEditRoot;
    if (!root?.contains(object)) return;
    root.querySelectorAll('.sde-live-object-selected')
      .forEach((item) => item.classList.remove('sde-live-object-selected'));
    object.classList.add('sde-live-object-selected');
    SDE._liveSelectedObject = object;
    // A text object can immediately use the formatting toolbar. Image/table
    // objects are recognized and selected but have no invented text format.
    SDE._liveEditActiveRun = object.querySelector(RUN_SELECTOR);
    if (options.focus !== false) object.focus({ preventScroll: true });
    SDE._refreshLiveObjectStatus();
    SDE._refreshLiveEditToolbar();
  };

SDE.navigateLiveObject = function(direction) {
    const objects = SDE._getLiveObjects();
    if (!objects.length) return;
    const current = SDE._liveSelectedObject?.isConnected ? objects.indexOf(SDE._liveSelectedObject) : -1;
    const step = direction < 0 ? -1 : 1;
    const index = current < 0 ? (step > 0 ? 0 : objects.length - 1)
      : (current + step + objects.length) % objects.length;
    SDE.selectLiveObject(objects[index]);
  };

SDE._bindLivePptxObjects = function(pane) {
    const root = pane?.closest?.('.sde-live-edit-workspace');
    if (!root) return;
    const page = pane.querySelector('.sde-pptx-rendered-page');
    if (!page) return;
    const shapes = Array.from(page.querySelectorAll('[data-shape]')).filter((shape) => (
      !shape.parentElement?.closest?.('[data-shape]')
    ));
    let objectIndex = 0;
    const register = (element, kind, shape, paragraph = null) => {
      const bounds = element.getBoundingClientRect();
      const name = shape.dataset.shape || 'unnamed shape';
      element.classList.add('sde-live-object');
      element.dataset.liveObjectKind = kind;
      element.dataset.liveObjectIndex = String(objectIndex++);
      element.dataset.liveObjectShape = name;
      if (paragraph != null) element.dataset.liveObjectParagraph = String(paragraph);
      element.dataset.liveObjectTop = String(bounds.top);
      element.dataset.liveObjectLeft = String(bounds.left);
      element.tabIndex = -1;
      element.setAttribute('aria-label', `${kind} in ${name}`);
      element.title = `${kind[0].toUpperCase()}${kind.slice(1)}: ${name}`;
    };

    shapes.forEach((shape) => {
      const kind = SDE._liveObjectKind(shape);
      // A PowerPoint paragraph is a bullet-level object. Treating it as a
      // first-class navigation stop prevents a long text box from behaving as
      // one opaque object while retaining run-level text editing inside it.
      if (kind === 'text') {
        const paragraphs = Array.from(shape.querySelectorAll('[data-para]')).filter((paragraph) => (
          paragraph.closest('[data-shape]') === shape
        ));
        if (paragraphs.length) {
          paragraphs.forEach((paragraph, index) => {
            register(paragraph, paragraphs.length > 1 ? 'bullet' : 'text', shape, paragraph.dataset.para ?? index);
          });
          return;
        }
      }
      register(shape, kind, shape);
    });
    if (!SDE._liveSelectedObject?.isConnected) SDE._liveSelectedObject = null;
    SDE._refreshLiveObjectStatus();
  };

SDE._onPptxEditorRendered = function(pane) {
    SDE._bindLivePptxObjects(pane);
  };
})();
