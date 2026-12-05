export function createMenu(ctx) {return {
    File: [
      {id: 'open', label: 'Open\u2026 (or drop a file)', shortcut: 'Ctrl+O'},
      {id: 'save', label: 'Save / download Markdown', shortcut: 'Ctrl+S'},
      {id: 'download', label: 'Download Markdown (.md)'},
      {id: 'save_origin', label: 'Save to file storage', enabled: () => !!ctx.state.origin},
      {separator: true},
      {id: 'export', label: 'Export Office (download)\u2026'},
      {separator: true},
      {id: 'live_editor', label: 'Office editor (Live)'},
    ],
    Sources: [
      {id: 'files', label: 'Browse Markdown files...'},
      {id: 'documents', label: 'Database documents'},
      {id: 'blog', label: 'Blog drafts'},
    ],
    Edit: [
      {id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z'},
      {id: 'redo', label: 'Redo', shortcut: 'Ctrl+Y'},
    ],
    Document: [
      {id: 'writing_tools', label: 'Writing and document tools...'},
      {id: 'slides', label: 'Slide properties...'},
      {id: 'graph', label: 'Document graph...'},
      {id: 'compare', label: 'Compare with saved version...'},
      {id: 'versions', label: 'Saved versions...'},
    ],
    View: [
      {id: 'preview', label: 'Preview'},
      {id: 'refresh_preview', label: 'Refresh preview'},
      {id: 'left', label: 'Left sidebar'},
      {id: 'right', label: 'Right sidebar'},
    ],
    ...(ctx.options.menu || {}),
  };}
