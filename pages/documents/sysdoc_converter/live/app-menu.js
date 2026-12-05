// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
SDE.createAppMenu = () => ({
      File: [
        { id: 'open_file', label: 'Open\u2026 (or drop a file anywhere)', shortcut: 'Ctrl+O' },
        { id: 'download_edited', label: 'Download edited file', shortcut: 'Ctrl+S' },
        { separator: true },
        { id: 'export_wizard', label: 'Export as\u2026 (convert to another format)' },
      ],
      Edit: [
        { id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z' },
        { id: 'redo', label: 'Redo', shortcut: 'Ctrl+Y' },
      ],
      View: [
        { id: 'left', label: 'Left sidebar', checked: () => !document.querySelector('.ai-app-left')?.classList.contains('ai-app-hidden') },
        { id: 'right', label: 'Right sidebar', checked: () => !document.querySelector('.ai-app-right')?.classList.contains('ai-app-hidden') },
        { separator: true },
        { id: 'live_edit', label: 'Live edit mode', checked: () => SDE.isLiveEditMode?.() ?? false },
        { separator: true },
        { id: 'preview', label: 'Preview pane', checked: () => !!document.querySelector('.pane-preview:not([hidden])') },
        { id: 'properties', label: 'Properties pane', checked: () => !!document.querySelector('.pane-properties:not([hidden])') },
        { id: 'wrap', label: 'Word wrap', checked: () => SDE._cm?.getOption?.('lineWrapping') ?? true },
        { id: 'line_numbers', label: 'Line numbers', checked: () => SDE._cm?.getOption?.('lineNumbers') ?? true },
        { separator: true },
        { id: 'dark_preview', label: 'Dark preview', checked: () => document.querySelector('.pane-preview')?.classList?.contains('dark') ?? false },
        { id: 'realtime', label: 'Real-time preview (no delay)', checked: () => SDE._realtimePreview ?? false },
        { id: 'theme', label: 'Toggle dark/light theme' },
      ],
      Tools: [
        { id: 'converter_outputs', label: 'Refresh available outputs' },
        { id: 'refresh_preview', label: 'Refresh preview' },
      ],
      Help: [
        { id: 'about', label: 'About' },
        { id: 'shortcuts', label: 'Keyboard shortcuts' },
      ],
    });
SDE.runAppAction = (menu, id) => {
      const shell = SDE._shell;
      const actions = {
        open_file: () => SDE.openFilePicker?.(),
        download_edited: () => SDE.downloadEdited?.(),
        export_wizard: () => SDE.showExportWizard(),
        undo: SDE.undo,
        redo: SDE.redo,
        left: () => shell.toggleLeftSidebar(),
        right: () => shell.toggleRightSidebar(),
        live_edit: SDE.toggleLiveEditMode,
        preview: SDE.togglePreview,
        properties: SDE.toggleProperties,
        wrap: SDE.toggleWrap,
        line_numbers: SDE.toggleLineNumbers,
        dark_preview: SDE.toggleDarkPreview,
        realtime: SDE.toggleRealtimePreview,
        theme: () => document.documentElement.setAttribute('data-theme',
          document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'),
        converter_outputs: () => { SDE.loadConversionTargets(true); SDE._refreshUI(); },
        refresh_preview: SDE.refreshDocumentPreview,
        about: () => {
          if (AppUI.components.Dialog) AppUI.components.Dialog.show({ title: 'SysDoc Editor', body: '<p>Unified document editor for Marp, DOCX, PPTX.</p><p>Supports live preview, schema-driven properties, and AI-assisted editing.</p>' });
          else alert('SysDoc Editor — Unified document editor');
        },
        shortcuts: () => {
          if (AppUI.components.Dialog) AppUI.components.Dialog.show({ title: 'Keyboard Shortcuts', body: '<table style="font-size:12px;border-spacing:0 4px"><tr><td style="padding-right:16px"><b>Ctrl+S</b></td><td>Save</td></tr><tr><td><b>Ctrl+Z</b></td><td>Undo</td></tr><tr><td><b>Ctrl+Y</b></td><td>Redo</td></tr><tr><td><b>Ctrl+Enter</b></td><td>New slide / page</td></tr><tr><td><b>F5</b></td><td>Refresh preview</td></tr></table>' });
          else alert('Ctrl+S Save | Ctrl+Z Undo | Ctrl+Y Redo | Ctrl+Enter New slide | F5 Refresh');
        },
      };
      (actions[id] || (() => {}))();
    };
