SDE.renderPageList = function(host) {
  const scope = SDE.SidebarUI.begin('pages', host); if (!scope.current()) return;
  scope.pageCount = SDE.STATE.slideCount;
  scope.slidesFormat = SDE.STATE.format === 'pptx' || SDE.STATE.format === 'marp';
  if (!SDE.STATE.slideCount) host.innerHTML = '<div style="padding:12px;color:#888;font-size:12px">No file open</div>';
  else {
    host.replaceChildren();
    const slides = SDE.STATE.format === 'pptx' || SDE.STATE.format === 'marp';
    const tree = AppUI.components.Tree.create({container: host, draggable: false,
      onSelect: node => {if (scope.current()) SDE.goToSlide(Number(node.path));}});
    tree.setRoots(Array.from({length: SDE.STATE.slideCount}, (_, index) => ({name: (slides ? 'Slide ' : 'Page ') + (index + 1), path: String(index + 1), hasChildren: false})));
    tree.setActive(String(SDE.STATE.currentSlide)); scope.add(() => tree.destroy());
    scope.tree = tree;
  }
  SDE.SidebarUI.watch(scope); return () => scope.destroy();
};
SDE._syncPageList = function() {
  const scope = SDE.SidebarUI.get('pages'); if (!scope?.current()) return;
  const slides = SDE.STATE.format === 'pptx' || SDE.STATE.format === 'marp';
  if (scope.pageCount !== SDE.STATE.slideCount || scope.slidesFormat !== slides) SDE.renderPageList(scope.host);
  else scope.tree?.setActive(String(SDE.STATE.currentSlide));
};
