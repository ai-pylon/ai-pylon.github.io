# Manifest-default sidebars

Purpose: reuse the installed sidebar gallery from `sidebars_shown` without page-specific loading code.

The AppUI shell renders page content immediately, then reads its app metadata and mounts declared gallery providers as sidebar tabs. It derives the app ID from the authenticated page URL, falling back to the configured app ID. Each entry uses the existing `{type,position,config,host_hooks}` contract. Gallery `assets`, `bundle` and `needs_host` remain the provider contract. Existing page panes are kept; existing tab controllers receive additional tabs. A previously absent region gains resizing, View commands and compact-screen controls. Explicit `sidebar:false` opts out.

Defaults use a provider's label/position/width. An entry may set `id` (use unique IDs for two instances of the same type), `active:true`, `closable:true`, or `config.title/width`. Existing active panes are preserved unless `active` is requested. Missing metadata/providers do not prevent the main page from rendering. Generic `AppUIPanelApp.mountDeclaredSidebars` still supports direct hosts for legacy/manual consumers; the shell uses its `mountEntry` callback for managed tab placement.

Register named host hooks in content render before asynchronous sidebar mounting, and return the unregister function with content teardown. The shell owns mounted panels, late asset loads, refresh and destroy. New asynchronous provider mounts must check the supplied lifecycle guard before rendering; an obsolete response must never recreate a destroyed pane.

For files, declare `type:"vfs-files",position:"left"`, with optional extension filters. The `file/vfs` provider publishes the selection bus state and accepts optional `onFileSelect`/`onFolderSelect` hooks. The consuming application retains ownership of authorization, file validation, processing and writes. See `pylon-server/api/file/vfs/SIDEBAR.md` and the `file/video` manifest/page for a complete consumer.
