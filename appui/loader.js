/* AppUI loader — authoritative bundle definitions for framework/bundler.py.
 *
 * Usage:
 *   <script src="/appui/loader.js"></script>
 *   <script>window.AppUIReady = AppUIAssets.load('foundation', 'shell');</script>
 *
 * Source files are bundled on demand; keep each bundle's dependency order here.
 */
window.AppUIAssets = window.AppUIAssets || {};

(function() {
  var loaded = window.AppUIAssets.loaded || new Map();
  // The file / module registries are SHARED through window.AppUIAssets like `loaded`: a second evaluation of this
  // loader (a stale tab's old copy + a lazily injected one, a page that includes it twice) must not see the bundles
  // as loaded but their FILES as not - it then re-ran a bundle whose sources were already evaluated, and a top-level
  // `const AppUIX` threw "Identifier 'AppUIX' has already been declared" (ISS-175 / ISS-176 / ISS-60).
  var _loadedFiles = window.AppUIAssets._loadedFiles || new Set();
  var _filePromises = window.AppUIAssets._filePromises || new Map();
  var _modulePromises = new Map();
  var _moduleRetries = new Map();
  var _loadedModules = window.AppUIAssets._loadedModules || new Set();
  var _loadedStyles = new Set();
  var _stylePromises = new Map();
  var _preloadedBundles = new Set();
  var _loadEvents = [];
  function recordLoad(event) {
    _loadEvents.push(event);
    if (_loadEvents.length > 200) _loadEvents.splice(0, _loadEvents.length - 200);
  }
  var _assetVersion = window.APPUI_ASSET_VERSION || (document.currentScript ? new URL(document.currentScript.src, location.href).searchParams.get('v') : '');
  function versioned(url) {
    // The gateway rewrites this root along with the bundle URLs. Its length
    // must follow that rewrite too (a fixed seven corrupts prefixed paths).
    var appuiRoot = '/appui/';
    if (window.APPUI_BASE && url.indexOf(appuiRoot) === 0) {
      url = window.APPUI_BASE.replace(/\/$/, '') + '/' + url.slice(appuiRoot.length);
    }
    // Fall back to the build-stamped content-hash version (_fwVersion, defined in
    // the auto-generated block below) so a bare `/appui/loader.js` — the way
    // every page loads it — still cache-busts /appui/src/* and /appui/ui/* whenever the shipped
    // appui code changes. Without this, those URLs were served unversioned and
    // the browser cached them indefinitely (appui edits never reached users).
    var v = _assetVersion || (typeof _fwVersion !== 'undefined' ? _fwVersion : '');
    return v ? url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(v) : url;
  }

  /* Bundle definitions — also read by the server-side bundler. */
  /* BUNDLES_START */
  var _fwVersion = '2464b194c285b541';
  var _bundleDefs = {
    'foundationCore': [
      '/appui/src/foundation/storage.js',
      '/appui/src/foundation/theme.js',
      '/dependencies/marked/marked.min.js',
      '/appui/src/runtime/markdown.js',
      '/appui/src/runtime/stream-events.js',
      '/appui/src/runtime/core-stream.js',
      '/appui/src/runtime/core-steering.js',
      '/appui/src/runtime/core.js',
      '/appui/src/runtime/text-utils.js',
      '/appui/src/runtime/provider-uri.js',
      '/appui/src/runtime/link-stub.js',
      '/appui/src/runtime/previewers.js',
      '/appui/src/runtime/file-utils.js',
      '/appui/src/runtime/async-cache.js',
      '/appui/src/runtime/script-loader.js',
      '/appui/src/runtime/lazy-feature.js',
      '/appui/src/runtime/overflow-bar.js',
      '/appui/src/runtime/document-styles.js',
      '/appui/src/runtime/document-layout.js',
      '/appui/src/runtime/poll-refresh.js',
      '/appui/src/runtime/state.js',
      '/appui/src/runtime/reactive-state.js',
      '/appui/src/runtime/config-cache.js',
      '/appui/src/foundation/lifecycle.js',
      '/appui/src/foundation/host-hooks.js',
      '/appui/src/foundation/selection-bus.js',
      '/appui/src/foundation/pointer.js',
      '/appui/src/foundation/api.js',
      '/appui/src/foundation/logging.js',
      '/appui/src/foundation/events.js'
    ],
    'dialog': [
      '/appui/ui/components/dialogs/dialog-drag.js',
      '/appui/ui/components/dialogs/dialog-forms.js',
      '/appui/ui/components/dialogs/dialog-job.js',
      '/appui/ui/components/dialogs/dialog-view.js',
      '/appui/ui/components/dialogs/dialog.js',
      '/appui/ui/components/tree/tree-select.js',
      '/appui/ui/components/request-dialog.js'
    ],
    'foundation': [
      '/appui/ui/components/navigation/tabs-binding.js',
      '/appui/src/foundation/services/debug.js',
      '/appui/src/foundation/services/workspace-nav.js',
      '/appui/ui/components/dialogs/tabbed-dialog.js',
      '/appui/ui/components/toast.js',
      '/appui/ui/components/interaction/disclosure.js',
      '/appui/ui/components/copy-button.js',
      '/appui/ui/components/progress-bar.js',
      '/appui/ui/components/row-filter.js',
      '/appui/ui/components/content-accordion.js',
      '/appui/ui/components/content-renderer.js',
      '/appui/ui/components/content.js',
      '/appui/ui/components/preview-table.js',
      '/appui/ui/template/contract.js',
      '/appui/src/foundation/layout-state.js',
      '/appui/src/foundation/router-bindings.js',
      '/appui/src/foundation/router.js',
      '/appui/src/foundation/node-policy.js',
      '/appui/src/runtime/node-behavior.js',
      '/appui/src/foundation/commands.js',
      '/appui/src/foundation/shortcuts.js',
      '/appui/src/foundation/i18n.js'
    ],
    'shell': [
      '/appui/ui/shell/regions/content.js',
      '/appui/ui/shell/regions/menubar.js',
      '/appui/ui/shell/regions/sidebar.js',
      '/appui/ui/shell/regions/statusbar.js',
      '/appui/ui/shell/runtime/helpers.js',
      '/appui/ui/shell/runtime/command-runtime.js',
      '/appui/ui/shell/runtime/state.js',
      '/appui/ui/shell/runtime/ui-adapters.js',
      '/appui/ui/shell/runtime/data-cache.js',
      '/appui/ui/components/navigation/sidebar-tab-overflow.js',
      '/appui/ui/components/navigation/sidebar-tabs-view.js',
      '/appui/ui/components/navigation/sidebar-tabs.js',
      '/appui/ui/shell/runtime/sidebar-renderer.js',
      '/appui/ui/shell/runtime/status-renderer.js',
      '/appui/ui/shell/runtime/palette-renderer.js',
      '/appui/ui/shell/runtime/ai-sidebar-renderer.js',
      '/appui/ui/shell/runtime/pipeline-loader.js',
      '/appui/ui/shell/runtime/mounting.js',
      '/appui/ui/shell/runtime/breadcrumb.js',
      '/appui/ui/shell/layout.js',
      '/appui/ui/shell/toolbar.js',
      '/appui/ui/shell/routes.js',
      '/appui/ui/shell/sidebar-drawers.js',
      '/appui/ui/shell/responsive.js',
      '/appui/ui/shell/app-layout.js',
      '/appui/ui/shell/app-commands.js',
      '/appui/ui/shell/runtime/declared-sidebars.js',
      '/appui/ui/shell/app.js',
      '/appui/src/index.js',
      '/appui/ui/shell/runtime/prompt-banner-view.js',
      '/appui/ui/shell/runtime/prompt-banner.js',
      '/appui/ui/shell/runtime/theme-toggle.js',
      '/appui/ui/shell/runtime/server-notices.js'
    ],
    'pageTemplates': ['/appui/ui/page-templates/registry.js'],
    'providerPage': ['/appui/ui/page-templates/provider/provider.js'],
    'templateBootstrap': [
      '/appui/ui/template/error-boundary.js',
      '/appui/ui/template/bootstrap.js'
    ],
    'logView': [
      '/appui/ui/components/log-view.js'
    ],
    'toolbar': [
      '/appui/ui/components/navigation/toolbar-items.js',
      '/appui/ui/components/navigation/toolbar.js'
    ],
    'navigationLinks': [
      '/appui/ui/components/navigation/navigation-link.js'
    ],
    'chatView': [
      '/appui/ui/components/chat-view.js'
    ],
    'retrievalChat': [
      '/appui/ui/components/retrieval-chat.js'
    ],
    'screencastViewer': [
      '/appui/ui/components/screencast-viewer.js'
    ],
    'chatSurface': [
      '/appui/ui/content/chat-tools.js',
      '/appui/ui/content/chat-stream.js',
      '/appui/ui/content/chat-prompt-store.js',
      '/appui/ui/content/chat-memory.js',
      '/appui/ui/content/chat-ui.js',
      '/appui/ui/content/chat-prompts.js',
      '/appui/ui/content/chat-records.js',
      '/appui/ui/content/chat-storage.js',
      '/appui/ui/content/chat-sessions.js',
      '/appui/ui/content/chat-stream-view.js',
      '/appui/ui/content/chat-history-view.js',
      '/appui/ui/content/chat.js',
      '/appui/ui/content/chat-surface-styles.js',
      '/appui/ui/content/chat-surface-tools.js',
      '/appui/ui/content/chat-surface-prompts.js',
      '/appui/ui/content/chat-surface-config.js',
      '/appui/ui/content/chat-surface-context.js',
      '/appui/ui/content/chat-surface-request.js',
      '/appui/ui/content/chat-surface-backends.js',
      '/appui/ui/content/chat-surface-attachments.js',
      '/appui/ui/content/chat-surface-jobs.js',
      '/appui/ui/content/chat-surface-history.js',
      '/appui/ui/content/chat-surface-location.js',
      '/appui/ui/content/chat-surface-preferences.js',
      '/appui/ui/content/chat-surface-kiro.js',
      '/appui/ui/content/chat-surface-dialogs.js',
      '/appui/ui/content/chat-surface-chips.js',
      '/appui/ui/content/chat-surface-view.js',
      '/appui/ui/content/chat-surface-keyboard.js',
      '/appui/ui/content/chat-surface.js'
    ],
    'tabs': [
      '/appui/ui/components/navigation/tabs-context-menu.js',
      '/appui/ui/components/navigation/tabs-view.js',
      '/appui/ui/components/navigation/tabs.js'
    ],
    'pagination': [
      '/appui/ui/components/pagination.js'
    ],
    'tree': [
      '/appui/ui/components/tree/tree-keyboard.js',
      '/appui/ui/components/tree/tree-rendering.js',
      '/appui/ui/components/tree/tree-mutations.js',
      '/appui/ui/components/tree/tree-virtual.js',
      '/appui/ui/components/tree/tree.js'
    ],
    'feedTree': [
      '/appui/ui/components/tree/feed-tree.js'
    ],
    'sidebarSections': [
      '/appui/ui/components/navigation/sidebar-sections-view.js',
      '/appui/ui/components/navigation/sidebar-sections.js'
    ],
    'workspaceComponents': [
      '/appui/ui/components/navigation/header.js',
      '/appui/ui/components/layout/multi-split-model.js',
      '/appui/ui/components/layout/multi-split-view.js',
      '/appui/ui/components/layout/multi-split-resize.js',
      '/appui/ui/components/layout/multi-split.js',
      '/appui/ui/components/workspace-view.js',
      '/appui/ui/components/workspace.js',
      '/appui/ui/components/data-view.js'
    ],
    'aiSidebar': [
      '/appui/ui/features/ai-sidebar/usage-tracker-model.js',
      '/appui/ui/features/ai-sidebar/usage-tracker.js',
      '/appui/ui/features/ai-sidebar/styles.js',
      '/appui/ui/features/ai-sidebar/commands.js',
      '/appui/ui/features/ai-sidebar/prompts.js',
      '/appui/ui/features/ai-sidebar/connections.js',
      '/appui/ui/features/ai-sidebar/project-context.js',
      '/appui/ui/features/ai-sidebar/catalog.js',
      '/appui/ui/features/ai-sidebar/tool-selection.js',
      '/appui/ui/features/ai-sidebar/history.js',
      '/appui/ui/features/ai-sidebar/context-display.js',
      '/appui/ui/features/ai-sidebar/collected-context.js',
      '/appui/ui/features/ai-sidebar/tool-controls.js',
      '/appui/ui/features/ai-sidebar/workflow-view.js',
      '/appui/ui/features/ai-sidebar/header-controls.js',
      '/appui/ui/features/ai-sidebar/llm-models.js',
      '/appui/ui/features/ai-sidebar/llm-status.js',
      '/appui/ui/features/ai-sidebar/llm-view.js',
      '/appui/ui/features/ai-sidebar/llm-discovery.js',
      '/appui/ui/features/ai-sidebar/llm-composer.js',
      '/appui/ui/features/ai-sidebar/prompt-library.js',
      '/appui/ui/features/ai-sidebar/tool-hierarchy-view.js',
      '/appui/ui/features/ai-sidebar/tool-hierarchy.js',
      '/appui/ui/features/ai-sidebar/selection-state.js',
      '/appui/ui/features/ai-sidebar/context-settings-view.js',
      '/appui/ui/features/ai-sidebar/context-settings.js',
      '/appui/ui/features/ai-sidebar/tabs.js',
      '/appui/ui/features/ai-sidebar/selection-menu.js',
      '/appui/ui/features/ai-sidebar/chat-actions.js',
      '/appui/ui/features/ai-sidebar/workflow-selection.js',
      '/appui/ui/features/ai-sidebar/tool-catalog.js',
      '/appui/ui/features/ai-sidebar/context-controller.js',
      '/appui/ui/features/ai-sidebar/workflow-controller.js',
      '/appui/ui/features/ai-sidebar/core.js',
      '/appui/ui/features/ai-sidebar/page-introspect.js',
      '/appui/ui/features/ai-sidebar/vis-page-provider.js',
      '/appui/ui/features/ai-sidebar/page-capture.js',
      '/appui/ui/features/ai-sidebar/page-actions-see.js',
      '/appui/ui/features/ai-sidebar/page-actions-recording.js',
      '/appui/ui/features/ai-sidebar/page-actions.js',
      '/appui/ui/features/ai-sidebar/chat-panel-actions.js',
      '/appui/ui/features/ai-sidebar/chat-panel-context.js',
      '/appui/ui/features/ai-sidebar/chat-panel-view.js',
      '/appui/ui/features/ai-sidebar/chat-panel-profiles.js',
      '/appui/ui/features/ai-sidebar/chat-panel.js',
      '/appui/ui/features/ai-sidebar/index.js'
    ],
    'fileExplorer': [
      '/appui/src/runtime/file-watch.js',
      '/appui/ui/features/file-explorer/backend-collections.js',
      '/appui/ui/features/file-explorer/backend-file-storage.js',
      '/appui/ui/features/file-explorer/backend-local-dir.js',
      '/appui/ui/features/file-explorer/backend-vfs.js',
      '/appui/ui/features/file-explorer/node-model.js',
      '/appui/ui/features/file-explorer/routing.js',
      '/appui/ui/features/file-explorer/expansion.js',
      '/appui/ui/features/file-explorer/file-actions.js',
      '/appui/ui/features/file-explorer/uploads.js',
      '/appui/ui/features/file-explorer/drag-drop.js',
      '/appui/ui/features/file-explorer/listing-cache.js',
      '/appui/ui/features/file-explorer/properties.js',
      '/appui/ui/features/file-explorer/context-menu.js',
      '/appui/ui/features/file-explorer/folder-reload.js',
      '/appui/ui/features/file-explorer/expansion-state.js',
      '/appui/ui/features/file-explorer/session-prebuild.js',
      '/appui/ui/features/file-explorer/chrome.js',
      '/appui/ui/features/file-explorer/core.js'
    ],
    'contextMenu': [
      '/appui/ui/components/menu/context-menu-view.js',
      '/appui/ui/components/menu/context-menu.js'
    ],
    'menu': [
      '/appui/ui/components/menu/menu-navigation.js',
      '/appui/ui/components/menu/menu-model.js',
      '/appui/ui/components/menu/menu-source.js',
      '/appui/src/runtime/popup-placement.js',
      '/appui/ui/components/menu/menu-view.js',
      '/appui/ui/components/menu/menu-popup.js',
      '/appui/ui/components/menu/menu.js'
    ],
    'floatingPanel': [
      '/appui/ui/components/layout/floating-panel.js'
    ],
    'statusbar': [
      '/appui/ui/components/statusbar.js'
    ],
    'palette': [
      '/appui/ui/features/command-palette/view.js',
      '/appui/ui/features/command-palette/core.js'
    ],
    'notifications': [
      '/appui/ui/features/notifications/core.js',
      '/appui/ui/features/notifications/index.js'
    ],
    'daemonStatus': [
      '/appui/ui/features/daemon-status/details.js',
      '/appui/ui/features/daemon-status/core.js'
    ],
    'editorPreview': [
      '/appui/ui/workflows/editor-preview/core.js'
    ],
    'jsonEditor': [
      '/appui/ui/components/editing/json-editor-view.js',
      '/appui/ui/components/editing/json-editor.js'
    ],
    'sidebarDock': [
      '/appui/ui/features/sidebar-dock/view.js',
      '/appui/ui/features/sidebar-dock/core.js',
      '/appui/ui/features/sidebar-dock/index.js'
    ],
    'feedback': [
      '/appui/ui/content/panel-discovery.js',
      '/appui/ui/content/panel-embedding.js',
      '/appui/ui/content/panel-gallery.js',
      '/appui/ui/content/panel-declared.js',
      '/appui/ui/content/panel-app.js',
      '/appui/ui/components/feedback.js'
    ],
    'urlFields': [
      '/appui/src/runtime/url-fields.js'
    ],
    'ragResults': [
      '/appui/ui/components/rag-results.js'
    ],
    'contentTabs': [
      '/appui/ui/components/content-tabs/content-tabs.js'
    ],
    'apiInspector': [
      '/appui/ui/workflows/api-inspector/component-tree.js',
      '/appui/ui/workflows/api-inspector/reports.js',
      '/appui/ui/workflows/api-inspector/panel-controls.js',
      '/appui/ui/workflows/api-inspector/network.js',
      '/appui/ui/workflows/api-inspector/core.js'
    ],
    'tableControls': [
      '/appui/ui/components/table-columns.js',
      '/appui/ui/components/data-table-model.js',
      '/appui/ui/components/data-table-filter.js',
      '/appui/ui/components/table-controls.js'
    ],
    'dataTable': [
      '/appui/ui/components/table-export.js',
      '/appui/ui/components/data-table-details.js',
      '/appui/ui/components/data-table-header.js',
      '/appui/ui/components/data-table-controls.js',
      '/appui/ui/components/data-table-rows.js',
      '/appui/ui/components/data-table.js'
    ],
    'recentRuns': [
      '/appui/ui/components/recent-runs.js'
    ],
    'suggestions': [
      '/appui/ui/components/editing/suggestions.js'
    ],
    'textDiff': [
      '/appui/src/runtime/text-diff.js'
    ],
    'demos': [
      '/appui/src/runtime/demos.js'
    ],
    'breadcrumbs': [
      '/appui/ui/content/breadcrumbs.js'
    ],
    'streamEvents': [
      '/appui/src/runtime/stream-events.js'
    ],
    'runtimeServices': [
      '/appui/src/runtime/api-queue.js',
      '/appui/src/runtime/api-guard.js',
      '/appui/src/runtime/daemon-ports.js',
      '/appui/src/runtime/event-bus-dispatch.js',
      '/appui/src/runtime/event-bus-transport.js',
      '/appui/src/runtime/event-bus.js',
      '/appui/src/runtime/restart-banner.js',
      '/appui/src/runtime/event-log.js',
      '/appui/src/runtime/data-bind-cache.js',
      '/appui/src/runtime/data-bind-values.js',
      '/appui/src/runtime/data-bind-dom.js',
      '/appui/src/runtime/data-bind-budget.js',
      '/appui/src/runtime/data-bind-batch.js',
      '/appui/src/runtime/data-bind-events.js',
      '/appui/src/runtime/data-bind-fetch.js',
      '/appui/src/runtime/data-bind-sources.js',
      '/appui/src/runtime/data-bind.js',
      '/appui/src/runtime/page-utils.js',
      '/appui/src/runtime/node-renderers.js',
      '/appui/ui/content/node-renderers-code.js',
      '/appui/ui/content/node-renderers-document.js',
      '/appui/ui/content/node-renderers-generic.js',
      '/appui/src/runtime/pylondb-client.js',
      '/appui/src/runtime/websocket.js',
      '/appui/src/runtime/tool-socket.js',
      '/appui/src/runtime/backend-selector.js',
      '/appui/src/runtime/ai-pipeline-prompts.js',
      '/appui/src/runtime/ai-pipeline.js',
      '/appui/src/runtime/keys.js',
      '/appui/src/runtime/app-debug-dom.js',
      '/appui/src/runtime/app-debug.js'
    ],
    'browserComponents': [
      '/appui/ui/components/interaction/hover-preview.js',
      '/appui/ui/components/interaction/selection.js',
      '/appui/ui/components/interaction/dnd-drag-source.js',
      '/appui/ui/components/interaction/dnd.js',
      '/appui/ui/components/layout/resizer.js',
      '/appui/ui/components/watcher.js'
    ],
    'collections': [
      '/appui/ui/components/grid/grid-view-card.js',
      '/appui/ui/components/grid/grid-view.js',
      '/appui/ui/components/stat-cards.js'
    ],
    'contentViews': [
      '/appui/ui/content/cards.js',
      '/appui/ui/content/table.js'
    ],
    'documentEditors': [
      '/appui/ui/content/editor.js',
      '/appui/ui/content/wysiwyg.js',
      '/appui/ui/content/live-edit-pane.js'
    ],
    'pylonDB': [
      '/appui/ui/workflows/pylondb/registry.js',
      '/appui/ui/workflows/pylondb/defaults-paths.js',
      '/appui/ui/workflows/pylondb/defaults.js',
      '/appui/ui/workflows/pylondb/defaults-documents.js',
      '/appui/ui/workflows/pylondb/defaults-code.js',
      '/appui/ui/workflows/pylondb/defaults-records.js',
      '/appui/ui/workflows/pylondb/processor-history.js',
      '/appui/ui/workflows/pylondb/processor-results.js',
      '/appui/ui/workflows/pylondb/processor-menu.js',
      '/appui/ui/workflows/pylondb/processors.js'
    ],
    'previewEditors': [
      '/appui/ui/components/preview/base.js',
      '/appui/ui/components/preview/json.js',
      '/appui/ui/components/preview/json-editor.js'
    ],
    'fileDialog': [
      '/appui/ui/components/dialogs/file-dialog-controls.js',
      '/appui/ui/components/dialogs/file-dialog-list.js',
      '/appui/ui/components/dialogs/file-dialog-details.js',
      '/appui/ui/components/dialogs/file-dialog.js'
    ],
    'virtualScroll': [
      '/appui/ui/components/virtual-scroll-model.js',
      '/appui/ui/components/virtual-scroll.js'
    ],
    'bigTable': [
      '/appui/ui/components/big-table.js',
      '/appui/ui/components/table-workbench.js'
    ],
    'chart': [
      '/appui/ui/components/chart.js',
      '/appui/ui/components/chart-fields.js',
      '/appui/ui/components/editing/param-fields.js'
    ],
    'reportKit': [
      '/appui/ui/components/report-kit.js',
      '/appui/ui/components/report-edit.js'
    ],
    'chips': [
      '/appui/ui/components/interaction/chips.js'
    ],
    'converterPage': [
      '/appui/ui/page-templates/converter/converter-page.js'
    ],
    'graphInteractions': [
      '/appui/ui/components/graph/graph-drag.js',
      '/appui/ui/components/graph/graph-node.js',
      '/appui/ui/components/graph/relation-graph.js'
    ],
    'chapterTree': [
      '/appui/ui/content/chapter-tree.js'
    ],
    'splitter': [
      '/appui/ui/components/layout/split.js'
    ],
    'folderPicker': [
      '/appui/ui/components/dialogs/folder-picker.js',
      '/appui/ui/components/dialogs/folder-picker-flat.js'
    ],
    'workspaceFolderPicker': [
      '/appui/ui/components/workspace-folder-picker.js'
    ],
    'mediaWorkflow': [
      '/appui/ui/workflows/media/core.js',
      '/appui/ui/workflows/media/pikpak-dialog.js',
      '/appui/ui/workflows/media/catalog-dialogs.js',
      '/appui/ui/workflows/media/enrichment-dialog.js',
      '/appui/ui/workflows/media/file-tools.js'
    ],
    'visExplorer': [
      '/appui/ui/components/vis-explorer/vis-explorer-styles.js',
      '/appui/ui/components/vis-explorer/vis-explorer-view.js',
      '/appui/ui/components/vis-explorer/vis-explorer.js'
    ],
    'addressPreview': [
      '/appui/ui/components/preview/address-preview.js'
    ],
    'layerBrowser': [
      '/appui/ui/components/layer-browser/layer-browser.js'
    ],
    'remoteBrowserViewer': [
      '/appui/ui/components/remote-browser-viewer.js'
    ],
    'map': [
      '/appui/ui/components/map-route.js',
      '/appui/ui/components/map.js'
    ],
    'article': [
      '/appui/ui/components/article.js'
    ],
    'comments': [
      '/appui/ui/components/comments.js'
    ],
    'codemirror': [
      '/appui/lib/codemirror/codemirror.min.js',
      '/appui/lib/codemirror/addon-overlay.min.js',
      '/appui/lib/codemirror/addon-foldcode.min.js',
      '/appui/lib/codemirror/addon-foldgutter.min.js',
      '/appui/lib/codemirror/addon-indent-fold.min.js',
      '/appui/lib/codemirror/addon-markdown-fold.min.js',
      '/appui/lib/codemirror/mode-xml.min.js',
      '/appui/lib/codemirror/mode-yaml.min.js',
      '/appui/lib/codemirror/mode-markdown.min.js',
      '/appui/lib/codemirror/mode-gfm.min.js',
      '/appui/lib/codemirror/mode-yaml-frontmatter.min.js'
    ],
  };
  var _bundleDeps = {
  "navigationLinks": [
    "foundation"
  ],
  "feedback": [
    "foundation"
  ],
  "chatSurface": [
    "foundation",
    "chatView",
    "streamEvents"
  ],
  "shell": [
    "foundation"
  ],
  "pageTemplates": ["shell"],
  "providerPage": ["pageTemplates"],
  "templateBootstrap": [
    "shell"
  ],
  "tree": [
    "foundation",
    "virtualScroll"
  ],
  "sidebarSections": [
    "foundation"
  ],
  "workspaceComponents": [
    "foundation",
    "sidebarSections",
    "tree",
    "floatingPanel",
    "toolbar",
    "tabs",
    "pagination",
    "splitter"
  ],
  "suggestions": [
    "foundation"
  ],
  "textDiff": [
    "foundation"
  ],
  "demos": [
    "foundation"
  ],
  "breadcrumbs": [
    "foundation"
  ],
  "aiSidebar": [
    "chatSurface"
  ],
  "chatView": [
    "foundation"
  ],
  "retrievalChat": [
    "foundation",
    "chatView"
  ],
  "fileExplorer": [
    "foundation",
    "tree",
    "contextMenu"
  ],
  "contextMenu": [
    "foundation",
    "menu"
  ],
  "floatingPanel": [
    "foundation"
  ],
  "palette": [
    "foundation"
  ],
  "notifications": [
    "foundation"
  ],
  "daemonStatus": [
    "foundation"
  ],
  "editorPreview": [
    "foundation",
    "workspaceComponents"
  ],
  "jsonEditor": [
    "foundation"
  ],
  "sidebarDock": [
    "foundation"
  ],
  "urlFields": [
    "foundation"
  ],
  "contentTabs": [
    "foundation",
    "tabs"
  ],
  "apiInspector": [
    "foundation"
  ],
  "tableControls": [
    "foundation",
    "toolbar"
  ],
  "dataTable": [
    "tableControls",
    "foundation",
    "toolbar",
    "virtualScroll"
  ],
  "recentRuns": [
    "foundation"
  ],
  "streamEvents": [
    "foundationCore"
  ],
  "runtimeServices": [
    "foundation"
  ],
  "browserComponents": [
    "foundation",
    "streamEvents",
    "virtualScroll",
    "collections"
  ],
  "collections": [
    "foundation"
  ],
  "contentViews": [
    "foundation",
    "breadcrumbs"
  ],
  "documentEditors": [
    "foundation",
    "chapterTree"
  ],
  "pylonDB": [
    "foundation"
  ],
  "previewEditors": [
    "foundation"
  ],
  "fileDialog": [
    "foundation",
    "collections",
    "toolbar"
  ],
  "menu": [
    "foundationCore"
  ],
  "statusbar": [
    "foundationCore",
    "dialog"
  ],
  "virtualScroll": [
    "foundation"
  ],
  "bigTable": [
    "tableControls",
    "foundation"
  ],
  "chart": [
    "foundation"
  ],
  "reportKit": [
    "foundation",
    "chart",
    "dataTable"
  ],
  "converterPage": [
    "foundation",
    "toolbar",
    "dataTable"
  ],
  "graphInteractions": [
    "foundation"
  ],
  "logView": [
    "foundation"
  ],
  "toolbar": [
    "foundation"
  ],
  "tabs": [
    "foundation"
  ],
  "pagination": [
    "foundation",
    "toolbar"
  ],
  "chapterTree": [
    "foundation"
  ],
  "splitter": [
    "foundation"
  ],
  "folderPicker": [
    "foundation"
  ],
  "workspaceFolderPicker": [
    "foundation",
    "folderPicker"
  ],
  "mediaWorkflow": ["foundation"],
  "visExplorer": [
    "foundation"
  ],
  "addressPreview": [
    "foundation"
  ],
  "layerBrowser": [
    "foundation"
  ],
  "remoteBrowserViewer": [
    "foundation"
  ],
  "map": [
    "foundation"
  ],
  "article": [
    "foundation"
  ],
  "comments": [
    "foundation"
  ],
  "foundation": [
    "foundationCore",
    "dialog",
    "menu",
    "statusbar"
  ],
  "dialog": [
    "foundationCore"
  ]
};
  var _cssDefs = [
    '/appui/assets/styles/theme.css',
    '/appui/assets/styles/ui-components.css',
    '/appui/ui/components/styles.css',
    '/appui/ui/components/common-elements.css',
    '/appui/ui/shell/styles.css'
  ];
  /* BUNDLES_END */

  // Bootstrap transport: available before any AppUI bundle can be loaded.
  // Scripts and styles share timeout/retry ownership; their callers own caching.
  function loadElement(url, attempt, style) {
    attempt = attempt || 0;
    return new Promise(function(resolve, reject) {
      var started = performance.now();
      var settled = false;
      var element = document.createElement(style ? 'link' : 'script');
      var src = versioned(url);
      if (attempt) src += (src.indexOf('?') >= 0 ? '&' : '?') + 'retry=' + attempt;
      if (style) { element.rel = 'stylesheet'; element.href = src; }
      else { element.src = src; element.async = false; }
      // A SCRIPT that is merely slow (e.g. the bundler rebuilding after a source edit) is still in
      // flight and WILL execute when it arrives: retrying with a second element evaluates the same
      // top-level `const AppUIX` twice ("Identifier 'AppUIX' has already been declared"). So a slow
      // script is waited for (hard cap 60 s, then rejected as {pending:true} - callers must not
      // re-load it); only a definitive error (never executed) or a slow STYLE is retried.
      var timer = setTimeout(function() {
        if (style) return fail('timeout');
        record('slow');
        timer = setTimeout(function() { fail('timeout-pending'); }, 50000);
      }, 10000);
      function record(status) {
        var event = {url: url, attempt: attempt + 1, status: status,
          duration: Math.round(performance.now() - started), time: Date.now()};
        if (style) event.type = 'style';
        recordLoad(event);
      }
      element.onload = function() {
        if (settled) {
          // A script that outlived the pending cap arrived after all: tell whoever is waiting on it (loadBundle keeps
          // the bundle registered on this so a later load() never injects a second copy of it).
          if (lateLoaded) lateLoaded();
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (style) _loadedStyles.add(url);
        record('loaded');
        resolve();
      };
      var lateLoaded = null;
      function fail(reason) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        record(reason);
        if (reason === 'timeout-pending') {
          // Leave the element: it may still execute. Never retry or fall back to per-file loads.
          var pending = new Error('Load timed out (still pending): ' + url);
          pending.pending = true;
          pending.late = new Promise(function(lateResolve) { lateLoaded = function() { record('loaded-late'); lateResolve(); }; });
          return reject(pending);
        }
        element.remove();
        if (attempt < 2) {
          setTimeout(function() {
            loadElement(url, attempt + 1, style).then(resolve, reject);
          }, 100 * (attempt + 1));
          return;
        }
        reject(new Error((style ? 'CSS load' : 'Load') + ' failed after 3 attempts: ' + url));
      }
      element.onerror = function() { fail('failed'); };
      document.head.appendChild(element);
    });
  }

  function loadScript(url, attempt) { return loadElement(url, attempt, false); }

  function loadModule(src) {
    // Resolve page-relative URLs against the document, not this loader's URL.
    // Preserve the caller's version query; native imports resolve dependencies.
    var url;
    try { url = new URL(src, document.baseURI || location.href).href; }
    catch (error) { return Promise.reject(error); }
    if (_modulePromises.has(url)) return _modulePromises.get(url);
    // Browsers cache rejected native imports too. A retry needs a fresh URL,
    // while callers still share one promise under the original module URL.
    var requestUrl = url;
    var retry = _moduleRetries.get(url) || 0;
    if (retry) {
      var retryUrl = new URL(url);
      retryUrl.searchParams.set('_appui_retry', retry);
      requestUrl = retryUrl.href;
    }
    var started = performance.now();
    var promise = import(requestUrl).then(function(namespace) {
      _moduleRetries.delete(url);
      _loadedModules.add(url);
      recordLoad({url: url, type: 'module', status: 'loaded', duration: Math.round(performance.now() - started), time: Date.now()});
      return namespace;
    }, function(error) {
      _modulePromises.delete(url);
      _moduleRetries.set(url, retry + 1);
      recordLoad({url: url, type: 'module', status: 'failed', duration: Math.round(performance.now() - started), time: Date.now()});
      throw error;
    });
    _modulePromises.set(url, promise);
    return promise;
  }

  function registerServiceWorker() {
    // The public worker caches /appui assets and owns the platform root scope.
    // Portable deployments use normal HTTP caching under their own prefix.
    if (window.APPUI_BASE && window.APPUI_BASE !== '/appui/') return Promise.resolve(null);
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    // ROUND3 #33: sw.js was fetched on EVERY page load (an explicit update() per load + the navigation soft-update
    // with the default updateViaCache 'imports', which bypasses the HTTP cache) - ~2k requests per 60k log lines.
    // Now: the HTTP cache serves sw.js for its short max-age (updateViaCache 'all'), and the explicit update runs at
    // most every 30 min per browser. A new worker still lands within minutes.
    // Static hosts (e.g. GitHub Pages) cannot send Service-Worker-Allowed: /,
    // so register the root /sw.js copy when PYLON_STATIC_BASE is present.
    var isStatic = typeof window.PYLON_STATIC_BASE === 'string';
    var swBase = isStatic ? (window.PYLON_STATIC_BASE || '') : '';
    var swUrl = isStatic ? (swBase + '/sw.js') : '/appui/sw.js';
    var swScope = isStatic ? (swBase + '/') : '/';
    return navigator.serviceWorker.register(swUrl, {scope: swScope, updateViaCache: 'all'}).then(function(registration) {
      var now = Date.now(), last = 0;
      try { last = Number(localStorage.getItem('appui.sw.updatedAt')) || 0; } catch (e) {}
      if (now - last > 30 * 60 * 1000) {
        try { localStorage.setItem('appui.sw.updatedAt', String(now)); } catch (e) {}
        registration.update().catch(function() {});
      }
      return registration;
    }).catch(function(error) {
      recordLoad({url: '/appui/sw.js', attempt: 1, status: error.message, time: Date.now()});
      return null;
    });
  }

  function loadStyle(url, attempt) {
    if (_loadedStyles.has(url)) return Promise.resolve();
    if (!attempt && _stylePromises.has(url)) return _stylePromises.get(url);
    var promise = loadElement(url, attempt, true)
      .finally(function() { _stylePromises.delete(url); });
    _stylePromises.set(url, promise);
    return promise;
  }

  function diagnostics() {
    return {
      assetVersion: _assetVersion || _fwVersion || null,
      serviceWorker: navigator.serviceWorker?.controller?.scriptURL || null,
      loadedBundles: Array.from(loaded.keys()),
      loadedFiles: Array.from(_loadedFiles),
      loadingFiles: Array.from(_filePromises.keys()),
      loadedModules: Array.from(_loadedModules),
      loadingModules: Array.from(_modulePromises.keys()).filter(function(url) { return !_loadedModules.has(url); }),
      loadedStyles: Array.from(_loadedStyles),
      loadingStyles: Array.from(_stylePromises.keys()),
      events: _loadEvents.slice(-200),
    };
  }

  function clearCacheAndReload() {
    return Promise.all([
      window.caches?.keys?.().then(function(keys) {
        return Promise.all(keys.filter(function(key) { return key.indexOf('appui-') === 0; }).map(function(key) {
          return window.caches.delete(key);
        }));
      }) || Promise.resolve(),
      navigator.serviceWorker?.getRegistration?.('/').then(function(registration) {
        return registration?.update?.();
      }) || Promise.resolve(),
    ]).finally(function() { location.reload(); });
  }

  function loadFilesSequentially(files) {
    return files.reduce(function(chain, file) {
      return chain.then(function() {
        if (_loadedFiles.has(file)) return Promise.resolve();
        if (_filePromises.has(file)) return _filePromises.get(file);
        var promise = loadScript(file).then(function() {
          _loadedFiles.add(file);
          _filePromises.delete(file);
        }, function(error) {
          _filePromises.delete(file);
          throw error;
        });
        _filePromises.set(file, promise);
        return promise;
      });
    }, Promise.resolve());
  }

  Object.assign(window.AppUIAssets, {
    base: '/appui/',
    loaded: loaded,
    _loadedFiles: _loadedFiles,
    _filePromises: _filePromises,
    _loadedModules: _loadedModules,
    serviceWorkerReady: registerServiceWorker(),
    diagnostics: diagnostics,
    clearCacheAndReload: clearCacheAndReload,
    // ROUND3 #33: a URL with the loader's effective asset version (the page's ?v= or the build-stamped _fwVersion),
    // for assets fetched outside loadScript/loadStyle (e.g. the SSE SharedWorker script) so they cache immutably.
    versioned: versioned,

    load: function() {
      var names = Array.prototype.slice.call(arguments);
      function loadBundle(name, trail) {
        trail = trail || [];
        if (!_bundleDefs[name]) return Promise.reject(new Error('Unknown AppUI bundle: ' + name));
        if (trail.indexOf(name) >= 0) return Promise.reject(new Error('AppUI bundle dependency cycle: ' + trail.concat(name).join(' -> ')));
        if (loaded.has(name)) return loaded.get(name);
        var bundled = (window.APPUI_BUNDLES && window.APPUI_BUNDLES[name])
          || ('/appui/bundle/' + name + '.js');
        if (window.APPUI_MINIFY !== false) bundled += (bundled.indexOf('?') < 0 ? '?' : '&') + 'minify=1';
        // Fetch dependent bundles while prerequisites execute. Script execution
        // still follows the dependency DAG below; the browser reuses this fetch.
        var preloadUrl = versioned(bundled);
        if (!_preloadedBundles.has(preloadUrl)) {
          _preloadedBundles.add(preloadUrl);
          var hint = document.createElement('link');
          hint.rel = 'preload'; hint.as = 'script'; hint.href = preloadUrl;
          document.head.appendChild(hint);
        }
        var dependencies = _bundleDeps[name] || [];
        // #17: load a bundle's prerequisite bundles IN PARALLEL (respecting the
        // DAG) rather than strictly one-after-another. Each dependency's OWN
        // prereq chain is still ordered inside its loadBundle() recursion, and
        // `loaded` memoizes so a shared dep (e.g. foundation) is fetched once
        // even when several siblings depend on it — so a multi-dep bundle's cold
        // load is bounded by the DEPTH of the graph, not the SUM of its deps.
        var promise = Promise.all(dependencies.map(function(dependency) {
          return loadBundle(dependency, trail.concat(name));
        })).then(function() {
          // Compatibility aliases can share sources with their prerequisites.
          if (_bundleDefs[name].every(function(file) { return _loadedFiles.has(file); })) return;
          // Prefer the server's ONE concatenated response at /appui/bundle/<name>
          // (framework/bundler.py) — a single request instead of loading every
          // member file sequentially (which was ~120 serial round-trips across
          // foundation+shell+chatView+aiSidebar). window.APPUI_BUNDLES can still
          // override with a prebuilt URL; otherwise fall back to per-file loads
          // only if the concatenated fetch fails. Pass the BARE url to
          // loadScript — it applies versioned() itself (passing an
          // already-versioned url produced a doubled ?v=X&v=X).
          return loadScript(bundled).then(function() {
            _bundleDefs[name].forEach(function(file) { _loadedFiles.add(file); });
          }).catch(function(error) {
            if (error && error.pending) {           // the bundle may still execute: do not load its files again
              if (!error.bundle) error.bundle = name;
              throw error;
            }
            return loadFilesSequentially(_bundleDefs[name]);
          });
        }).catch(function(error) {
          if (error && error.pending && error.late && error.bundle === name) {
            // The bundle may still execute: keep it registered on its FIRST element (a later load() waits for it
            // instead of injecting a second copy - two copies both run and a top-level `const AppUIX` throws
            // "already been declared", ISS-175), and mark its files once it does arrive.
            loaded.set(name, error.late.then(function() {
              _bundleDefs[name].forEach(function(file) { _loadedFiles.add(file); });
            }));
            throw error;
          }
          loaded.delete(name);
          throw error;
        });
        loaded.set(name, promise);
        return promise;
      }
      // #17: the requested top-level bundles are independent (each resolves its
      // own dependency DAG + memoizes shared deps via `loaded`), so load them in
      // PARALLEL rather than sequentially. Promise.all rejects if any fails,
      // preserving the previous all-or-nothing contract.
      return Promise.all(names.map(function(name) { return loadBundle(name); }));
    },

    // Small page entry points only identify a template bundle and its adapter.
    mountPage: function(bundle, name, options) {
      var assets = this;
      window.AppUIReady = Promise.all([assets.loadCss(), assets.load(bundle)]);
      return window.AppUIReady.then(function() {
        return window.AppUI.pages.mount(name, options);
      }).catch(function(error) {
        var message = document.createElement('p');
        message.setAttribute('role', 'alert');
        message.textContent = 'Page could not load. ' + error.message;
        document.body.prepend(message);
        throw error;
      });
    },
    loadStyle: loadStyle,
    loadCss: function() {
      if (this.cssReady) return this.cssReady;
      var self = this;
      this.cssReady = Promise.all((_cssDefs || []).map(function(url) { return loadStyle(url); })).then(function(r) {
        // Styles are up -- clear the self-heal guard so a FUTURE cold failure
        // (e.g. a later flyout relaunch) can heal again rather than being
        // permanently suppressed by a stale flag from an earlier heal.
        try { sessionStorage.removeItem('__appui_css_reload'); } catch (_e) {}
        return r;
      }).catch(function(error) {
        self.cssReady = null;
        // Critical shell/theme CSS failed every retry (observed in the tray's
        // WebView2 flyout on a cold profile: a burst of ~40+ asset GETs hits the
        // single-loop web gateway at once and some connections are dropped past
        // loadStyle's 3-attempt budget). Leaving the page unstyled is a dead end,
        // so self-heal ONCE: clear the appui caches + SW and reload, which both
        // warms the cache and re-issues the requests spread over a fresh load.
        // A sessionStorage guard prevents a reload loop if the server is truly
        // down -- after one attempt we give up and surface the original error.
        try {
          var KEY = '__appui_css_reload';
          var already = false;
          try { already = sessionStorage.getItem(KEY) === '1'; } catch (_e) { already = false; }
          if (!already && typeof clearCacheAndReload === 'function') {
            try { sessionStorage.setItem(KEY, '1'); } catch (_e) {}
            recordLoad({url: 'loadCss', status: 'self-heal-reload', type: 'style', time: Date.now()});
            clearCacheAndReload();
            // Return a never-resolving promise: the reload is imminent, so
            // callers should not proceed to mount against a soon-dead document.
            return new Promise(function() {});
          }
        } catch (_e) { /* fall through to rethrow */ }
        throw error;
      });
      return this.cssReady;
    },

    loadScript: function(src) { return loadFilesSequentially([src]); },
    loadModule: loadModule,
    preload: function() { /* reserved */ }
  });
})();
