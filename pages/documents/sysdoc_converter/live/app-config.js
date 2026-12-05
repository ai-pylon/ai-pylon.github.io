// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
SDE.createAppConfig = () => ({
    id: 'sysdoc_editor',
    title: 'SysDoc Editor',
    palette:false,
    events: SysDocRuntime.platform ? { channels: ['converter', 'files', 'editor'] } : undefined,
    menu: SDE.createAppMenu(),
    onAction: SDE.runAppAction,
    leftSidebar: { title:'Document Structure', width: 220, render: SDE.renderLeftSidebar },
    rightSidebar: { title:'Properties', width: 280, render: SDE.renderRightSidebar },
    content: {
      top: SDE.renderToolbar,
      body: {
        columns: [
          { render: SDE.renderEditorPane, label: 'Editor', className: 'pane-editor', minSize: 200 },
          { render: SDE.renderPreviewPane, label: 'Preview', className: 'pane-preview', minSize: 200 },
          { render: SDE.renderPropertiesPane, label: 'Properties', className: 'pane-properties', minSize: 100 },
        ],
        sizes: [40, 40, 20],
        minSize: 100,
        storageKey: 'sde-multisplit-sizes',
        direction: 'horizontal',
      },
    },
    statusBar: {
      render: SDE.renderStatusBar,
      // Framework service status: one icon and dialog can aggregate daemons
      // and standalones without the page knowing their resolved ports.
      services: SysDocRuntime.platform ? [
        { name: 'apps/sysdoc_editor', label: 'Editor' },
      ] : [],
      serviceStatus: { icon: '\u25CF', pollInterval: 15000 },
    },
  });
