// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._previewPositionKey = function(path) {
  return SDE._normalizePath(path).toLowerCase();
};

SDE._getPreviewPosition = function(path) {
  if (!path) return null;
  const position = SDE._previewPositions[SDE._previewPositionKey(path)];
  return position && Number.isInteger(position.page) && Number.isFinite(position.offset)
    ? position
    : null;
};

SDE._previewPages = function(container) {
  if (!container) return [];
  // A converted document may contain ordinary nested <section> elements.
  // Treat them as pages only if the renderer did not provide a paper/slide
  // element; otherwise they corrupt the saved page index.
  const paperPages = Array.from(container.querySelectorAll('.page, .slide'));
  return paperPages.length ? paperPages : Array.from(container.querySelectorAll('section'));
};

SDE._previewPageFrame = function(page) {
  return page?.closest('.sde-preview-page-frame') || page;
};

SDE._previewFrameTop = function(container, frame) {
  if (!container || !frame) return 0;
  // offsetTop can be relative to an AppUI ancestor rather than the scroll
  // container. Rects give a reliable coordinate in the preview viewport.
  return container.scrollTop + frame.getBoundingClientRect().top - container.getBoundingClientRect().top;
};

SDE._setCurrentPreviewPage = function(pageNumber) {
  if (!Number.isInteger(pageNumber) || pageNumber < 1) return;
  SDE.STATE.currentSlide = pageNumber;
  // Keep the already-rendered Pages sidebar accurate without remounting the
  // shell, which would disrupt the active document editor.
  SDE._syncPageList?.();
};

SDE._capturePreviewPosition = function(container) {
  const pages = SDE._previewPages(container);
  if (!pages.length) return null;

  const viewportTop = container.scrollTop;
  let pageIndex = 0;
  for (let index = 1; index < pages.length; index += 1) {
    const frame = SDE._previewPageFrame(pages[index]);
    if (frame && SDE._previewFrameTop(container, frame) <= viewportTop + 1) pageIndex = index;
    else break;
  }

  const frame = SDE._previewPageFrame(pages[pageIndex]);
  const height = Math.max(1, frame?.offsetHeight || pages[pageIndex].offsetHeight || 1);
  // The first paper begins after preview padding. Keeping a small negative
  // offset preserves an intentional scrollTop of zero as well.
  const offset = Math.max(-0.25, Math.min(1.25,
    (viewportTop - SDE._previewFrameTop(container, frame)) / height));
  return { page: pageIndex + 1, offset: Math.round(offset * 100000) / 100000 };
};

SDE._currentDocumentScrollContainer = function() {
  const liveEditor = SDE.isLiveEditMode?.()
    ? SDE._liveEditRoot?.querySelector?.('.sde-native-editor')
    : null;
  return liveEditor?.isConnected ? liveEditor : document.getElementById('preview-container');
};

SDE._savePreviewPosition = function(path, container) {
  container = container || SDE._currentDocumentScrollContainer();
  const mountedPath = container?.dataset.sdePreviewPositionPath || '';
  path = path || mountedPath || SDE.STATE.currentPath;
  const position = SDE._capturePreviewPosition(container);
  if (!path || !position) return null;

  const key = SDE._previewPositionKey(path);
  SDE._previewPositions[key] = {
    path: SDE._normalizePath(path),
    page: position.page,
    offset: position.offset,
    updatedAt: Date.now(),
  };
  const entries = Object.entries(SDE._previewPositions)
    .sort(([, a], [, b]) => Number(b?.updatedAt || 0) - Number(a?.updatedAt || 0));
  SDE._previewPositions = Object.fromEntries(entries.slice(0, 100));
  try {
    AppUIStorage.setJSON(SDE._PREVIEW_POSITION_STORAGE_KEY, SDE._previewPositions);
  } catch (_) {
    // Keep the in-memory position when storage is unavailable.
  }
  SDE._setCurrentPreviewPage(position.page);
  return position;
};

SDE._restorePreviewPosition = function(container, path = SDE.STATE.currentPath, options = {}) {
  const position = SDE._getPreviewPosition(path);
  if (!container || !position) return;
  const generation = options.generation;
  const normalizedPath = SDE._normalizePath(path);

  // Wait for the preview page frames and their fit scale to enter layout.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (SDE._normalizePath(SDE.STATE.currentPath) !== normalizedPath) return;
    if (generation !== undefined && generation !== SDE._openGeneration) return;
    const pages = SDE._previewPages(container);
    const pageIndex = Math.min(Math.max(position.page - 1, 0), pages.length - 1);
    const frame = SDE._previewPageFrame(pages[pageIndex]);
    if (!frame) return;
    const target = SDE._previewFrameTop(container, frame)
      + position.offset * Math.max(1, frame.offsetHeight);
    container.scrollTop = Math.max(0, target);
    SDE._setCurrentPreviewPage(pageIndex + 1);
  }));
};

SDE._bindPreviewPositionPersistence = function(container) {
  if (!container || container.dataset.sdePositionPersistence === 'true') return;
  container.dataset.sdePositionPersistence = 'true';
  SDE._previewPositionContainers.add(container);
  const scope=AppUI.services.lifecycle.createScope();
  SDE._previewPositionScopes.set(container,scope);
  scope.add(() => {
    SDE._previewPositionContainers.delete(container);
    delete container.dataset.sdePositionPersistence;
    if (SDE._previewPositionSaveOwner===container) clearTimeout(SDE._previewPositionSaveTimer);
  });
  scope.listen(container,'scroll', () => {
    // The DOM is intentionally kept visible while the next document opens.
    // Capture the path at event time, not when this delayed task executes,
    // so an old preview cannot overwrite the incoming file's saved position.
    const mountedPath = container.dataset.sdePreviewPositionPath;
    if (!mountedPath) return;
    clearTimeout(SDE._previewPositionSaveTimer);
    SDE._previewPositionSaveOwner=container;
    SDE._previewPositionSaveTimer = setTimeout(() => SDE._savePreviewPosition(mountedPath, container), 100);
  }, { passive: true });

  if (!SDE._previewPositionUnloadBound) {
    SDE._previewPositionUnloadBound = true;
    window.addEventListener('pagehide', () => {
      clearTimeout(SDE._previewPositionSaveTimer);
      for (const savedContainer of SDE._previewPositionContainers) {
        if (!savedContainer?.isConnected) {
          SDE._previewPositionContainers.delete(savedContainer);
          continue;
        }
        SDE._savePreviewPosition(savedContainer.dataset.sdePreviewPositionPath, savedContainer);
      }
    });
  }
};

SDE._previewMounted = function(container, options = {}) {
  const path = options.path || SDE.STATE.currentPath;
  // Replacing the preview HTML does not reset a scroll container. Without
  // this, a newly opened file with no saved position inherits the previous
  // file's scrollTop and promptly saves that incorrect location as its own.
  if (!SDE._getPreviewPosition(path)) container.scrollTop = 0;
  // The mounted-path marker makes delayed scroll work document-specific.
  // It is also used by pagehide, where STATE may already point at a file
  // whose preview has not mounted yet.
  container.dataset.sdePreviewPositionPath = SDE._normalizePath(path);
  SDE._bindPreviewPositionPersistence(container);
  if (options.restore !== false) SDE._restorePreviewPosition(container, path, options);
};

SDE._destroyPreviewPositionPersistence=function(container) {
  if (!container || !SDE._previewPositionScopes.has(container)) return;
  SDE._savePreviewPosition(container.dataset.sdePreviewPositionPath,container);
  SDE._previewPositionScopes.get(container)?.destroy();
  SDE._previewPositionScopes.delete(container);
};
