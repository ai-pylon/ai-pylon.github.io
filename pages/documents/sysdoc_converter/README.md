# SysDoc Editor

`/pages/documents/sysdoc_editor/` is the landing page. Choose `live/`, `markdown/` or `viewer/`.
AppForge deploys the same source at the app prefix, with `live/`, `markdown/` and `viewer/` beneath it.

Opening Markdown uses the authoring workspace, with outline, preview, writing
tools, comparisons and history. Opening DOCX/PPTX uses native editing and saves
changes into the original Office package. The platform's `sysdoc_editor` service
must be running for native editing; AppForge runs the same engine in process.

File > New from template is available in both surfaces. Markdown creation loads
the complete template guide and binds Office export to that template. Native
creation copies the Office package. Neither creation flow overwrites files.
File > New Markdown document opens a blank Markdown workspace after saving changes.
New PPTX files open in live editing. Save writes slide edits back to the PPTX file.

`runtime.js` owns deployment URLs and format selection; `bootstrap.js` loads one
surface into the shared shell. All active editor source lives in this directory:
`viewer/` owns read-only conversion and preview, `live/` owns native Office creation and editing, `markdown/` owns Markdown authoring, and
`template.js` owns Markdown template creation. The old editor entry pages have
been removed. `?mode=view`, `?mode=md`, `?mode=template` and `?mode=live` are
supported; an explicit document path selects its matching surface.

AppForge's mirror packages these sources and canonical `pylon/appui` directly.
The AppForge pages directory contains deployment entry pages, not editor copies.
Platform-only database, blog and AI tools require their configured services.

Verification: `node --test tests/sysdoc_editor_runtime.test.cjs
tests/sysdoc_editor_md.test.cjs tests/sysdoc_editor_converter.test.cjs`;
`tests/sysdoc_editor_unified_browser_smoke.py` runs against both platform asset
paths and a prefixed AppForge deployment using temporary files and real APIs.

Use `viewer/` for read-only conversion, preview and downloads.

The three entry pages load one shared `shell.js`, `runtime.js` and `bootstrap.js`.
Old root URLs with document parameters redirect to the corresponding page.

Live state, paths, API requests, opening, text editing, conversion and saving
load as focused core modules. Preview positions, tabs, fitting and panes have
separate owners; standalone bundle lists follow the same bootstrap order.
Markdown outline, file sidebar and request adapters are separate modules using
AppUI Tree, declarative file-explorer tabs, shared request and lifecycle services.

Live app composition separates menu actions, layout configuration, route startup,
storage integration and AppUI-owned runtime listeners. Remounting disposes the
previous shortcuts, animation frame, dock and event subscriptions.

Markdown comparison mounts a separate scope per dialog, uses the optional AppUI
textDiff utility, and keeps render, toolbar and file inputs in focused modules.
Closing or remounting it disposes scroll listeners, file readers and timers.
Viewer navigation is split into paging, current-slide detection, movement,
visibility, annotations, layout and thumbnail preferences under
`viewer/modules/navigation/`. Deferred slide detection uses an AppUI view scope:
replacing the document, changing its generation or leaving cancels the frame.
The existing navigation facade and document layout behavior are preserved.

Thumbnail rail construction, sizing and snapshot scheduling live in
`viewer/modules/thumbnail-rail/`. AppUI view scopes own intersection observers
and resize timers; snapshot results check the current document and mounted
thumbnail before painting. Snapshot caching and rendering remain viewer services.

Rendering-gap report source resolution and document picking are separate modules
under `viewer/modules/reports/`. The picker uses AppUI view scopes to release
highlights and selection listeners when the document or report panel is replaced.

Viewer startup bindings are grouped under `viewer/modules/mount-ready/`;
the owning AppUI view scope cancels hand-off downloads and releases controls
on remount or removal. Find uses the public AppUI Dialog API with scoped search
debouncing; pending searches and numeric page jumps cannot target a new document.
