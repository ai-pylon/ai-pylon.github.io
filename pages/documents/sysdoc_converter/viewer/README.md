# SysDoc Viewer frontend

The shared `bootstrap.js` waits for `AppUIReady`, then imports `viewer/app.js`.
The entry point configures the AppUI shell and UI actions. Native ES modules
work in both platform and packaged deployments without a build step. The
publisher mirrors the complete canonical editor tree, including `modules/`.

Feature modules separate file storage and fleet integration, rendering-gap
reports, document state, document sanitization, navigation, thumbnail generation
and scheduling, zoom, search, bundle import/export, clipboard, dialogs, print,
details, outline, annotations, streaming, DOCX layout, rendering, conversion,
side text, opening documents, region rendering, comments, and shell controls.
The shell entry delegates its menu, actions, content mounting, and startup to
`menu.js`, `on-action.js`, `content-body.js`, and `mount-ready.js`. AppUI lifecycle
scopes own mounted control listeners, global shortcuts, timers, and fleet fetches.
Remounting startup releases its previous resources; completed downloads cannot
open documents after their owning scope closes.

The Files sidebar delegates session history, storage reads, URL resume, explorer
setup, and fallback rendering to `modules/files/`. It uses the public AppUI
FileExplorer, FileBackend, router, and lifecycle APIs. Replacing the sidebar
destroys its previous explorer; pending reads and resume retries cannot open
files after an account change, another document open, or page disposal.

`modules/thumbnails/` separates cache eviction, image encoding, snapshot
scheduling, and optional server PNG jobs. AppUI lifecycle scopes own deferred
renders and polling waits. Reset settles queued snapshots, and late work cannot
populate the next document's cache or clear its replacement job promise.

`state.js` shares mutable values used by several features. Private caches and
timers remain in their owning modules. Modules import the functions and caches
they need explicitly. Keep cross-module calls inside functions to avoid reading
circular imports during initialization.

Conversion cancellation, stale-generation guards, object URL cleanup, content
sanitization, and consent dialogs retain their existing behavior. The packaged
deployment harness checks that the entry point and conversion module are served.

Run the module smoke test from the repository root:

```powershell
node --experimental-vm-modules tests/js/sysdoc_viewer_modules.test.cjs
node --experimental-vm-modules tests/js/sysdoc_viewer_lifecycle.test.cjs
```
