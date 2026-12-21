# AppUI architecture: layouts and shared app patterns

> purpose: Choose the shared presentation layer, compose similar apps through adapters, and separate UI libraries from service apps.

AppUI is the shared presentation library for Pylon applications. It covers visual
consistency, interaction and page composition as well as small UI components.
Similar apps should reuse a page pattern and supply their own data and actions.
A library feature loads inside its consumer; a service app runs behind the API
and owns an operational capability. The AppUI Guide is the discoverable reference
and working examples for both authors and agents.

## Layers and ownership

The [source directory map](ui/README.md) links each layer to its implementation.

| Layer | Owns | Existing entry points |
| --- | --- | --- |
| Foundation and visual system | Theme tokens, authenticated transport, lifecycle, accessible controls and dialogs | `foundationCore`, `foundation`, `AppUIApi`, `AppUIDialog` |
| Shell and layouts | Menus, toolbar, sidebar regions, content area, status, resizing and responsive composition | `shell`, `AppUI.createApp` |
| Shared views and navigation | Tree/list/gallery interactions, node selection, routes, menus and previews | `AppUITree`, `AppUINodeBehavior`, `AppUILayerBrowser`, file explorer |
| App patterns and feature compositions | Repeated workflows and presentation assembled from those components | `mediaWorkflow`, `AppUI.features.MediaWorkflow` |
| Page templates | Entire screen shared across apps, including the shell and feature interactions | `pageTemplates`, `AppUI.pages`, `AppUIAssets.mountPage` |
| App adapter | Identity, fields, capabilities, provider choices, rendering extensions and operation callbacks | Each consuming app's page module |
| Domain and service logic | Metadata rules, storage, credentials, downloads, filesystem access and long-running jobs | Owning app API, framework helpers, PikPak, Credentials and Work Runner |

A shared pattern owns the order and placement of its controls, loading/empty/error
states, keyboard behavior, selection and cleanup. The adapter supplies capabilities
and callbacks. Similar apps then change through one implementation rather than
copying HTML, CSS and event handlers into every app.

## Page templates

Use a page template when apps share the entire screen and its interactions.
Load the specific template bundle from an app's index.htm. The bundle brings
in the pageTemplates registry and the shell. A new page needs the versioned
meta tag, the AppUI loader, and a body with auto-init disabled.

```html
<meta name="app-template" content="1.1.0">
<script src="/appui/loader.js"></script>
<body data-auto-init="false">
  <script>
    AppUIAssets.mountPage('providerPage', 'provider', {
      appId: 'ai/codex', title: 'Codex',
      links: [['LLM Chat', '/apps/ai/llm_server/']]
    });
  </script>
</body>
```

The provider template owns the connection check, model field, prompt,
confirmation, response, copy action, and responsive layout. Its status
operation returns ok, installed, ready and detail. Its generate operation
receives prompt, optional model and confirm, and returns ok, content and
optional model. An error response includes error. Override statusOp and
generateOp to adapt operation names. See ai/kiro and ai/antigravity for
two more consumers. Provider authentication stays on the host.

To add a page family, declare a lazy bundle in loader.js with a dependency
on pageTemplates. Register a unique name with AppUI.pages.register(name,
factory). The factory receives the app options and returns a createApp
configuration, optionally asynchronously. It can load scoped styles with
AppUIAssets.loadStyle. The configuration can use shell sidebars, menus and
the same component bundles available to handwritten pages. Keep provider
identities and operations in the app options. Keep shared state inside
each render and clean up timers and subscriptions with the shell lifecycle.

AppUI.pages.mount(name, options) returns a promise for the app facade.
It creates the nine shell regions when the body has none and uses the
existing contract validator when the app supplies markup. AppUI.template
still owns DOM contract validation. AppUI.pages.names() lists registered
templates in loaded bundles. See tests/browser_provider_pages.py for an
isolated browser test using three adapters and no provider credentials.

## Library feature or a new app?

| Need | Place it in |
| --- | --- |
| A consistent tree, context menu, preview dialog or page layout | AppUI component, view or layout |
| The same catalog screens and workflow controls with different providers | Lazy AppUI app pattern plus per-app adapters |
| Pure server-side orchestration reused by multiple owning apps | Framework helper with domain callbacks |
| A capability with its own operations, persistent state, credentials or independent jobs | A service app with a manifest and tools |
| A private domain integration with no general UI responsibility | Its owning personal app |

A new service app is warranted by operational ownership. Sharing presentation
alone fits an AppUI library bundle. Keep domain features lazy so a simple page
does not inherit media/provider dependencies. Private app names, credentials and
host-specific paths must not become dependencies of the general shell or tree.

## Compose a shared page pattern

1. Choose a shell layout and shared views before writing app-specific markup.
2. Supply an adapter: stable identity, field definitions, supported capabilities,
   data loaders, provider choices, domain actions and optional rendering slots.
3. Have the pattern render its toolbar, navigation, content and detail/preview
   regions. Omit unavailable capabilities rather than maintaining a second page.
4. Use `AppUINodeBehavior` for shared node routing and context actions on tree,
   list and gallery surfaces. Supply identity, asynchronous reveal and app actions;
   let the common behavior handle URL/history and menu mechanics. Selection must
   restore after refresh, including nodes fetched on later pages.
5. Use lifecycle scopes to dispose listeners, subscriptions, previews and pending
   requests. Ignore stale asynchronous responses after navigation or unmount.
6. Keep authentication in shared API transport and provider/credentials services.
   Submit expensive domain actions to Work Runner with progress and cancellation.
7. Verify the same pattern with multiple adapters, keyboard navigation, narrow
   screens, cold URL restoration and failure states. Use fixtures for mutations.

The adapter shape above is an architectural contract, not a new exported
`CatalogLayout` API. Introduce a concrete reusable layout when consumers share
the screen structure; migrate those consumers to it in the same change.

## Current example: AMovie and AVideo

Both catalogs load the optional `mediaWorkflow` bundle. Its public entry is
`AppUI.features.MediaWorkflow` (`AppUIMediaWorkflow` is also available).
They share recipe dialogs, single-item Auto-Enrich, pipeline controls, selective
PikPak download dialogs, pending torrent choices and existing-folder import.
`framework.media_workflow` shares backend recipe fallbacks, torrent selection,
pipeline execution and cloud queue mechanics. Each app retains its own metadata,
provider recipes, naming, receipts, local catalog and retention policy.

```javascript
await AppUIAssets.load('foundation', 'shell', 'mediaWorkflow');
const workflow = AppUI.features.MediaWorkflow;
const adapter = {
  appId: 'group/catalog',
  label: 'Catalog',
  api: catalogApi,
  torrentSources: [{id: 'provider', label: 'Provider'}],
  tell: showStatus,
  onDone: refreshCatalog,
};
workflow.openAutoPipeline(adapter);
workflow.openEnrichment({...adapter, item, category, providers});
workflow.autoEnrich({...adapter, item, category});
workflow.openPikPak({...adapter, item, magnet, naming});
workflow.openFolderImport(adapter);
```

`naming` and provider choices come from the owning catalog. Service operations
continue to run under the user's authenticated host. The defaults in the media
workflow are specific to that feature and do not define universal AppUI defaults.

The two apps currently share workflows and dialogs; their full catalog page
composition is still separate. A complete shared catalog page is the next level
of reuse: one toolbar/sidebar/grid/detail composition with movie/video adapters.
Do not describe the current implementation as an already unified page layout.

### Comparing and replacing local files

`mediaWorkflow` also provides `renderFileTools(host, {...adapter, item, file})`
and `openFileComparison({...adapter, item})`. The catalog supplies
`item.matched_files`, each file's `is_mapped`, `temporary`, optional
`thumbnail_url`, and `item.file_library_folder`. `onDone` refreshes the catalog's
local file presentation after an explicitly confirmed operation.

The shared controls show cached four-frame contact sheets or generate them in
isolated Work Runner jobs. Recycle-primary and promote-from-temporary actions
first call `file_action_preview`, show exact source/destination paths, and only
then run `file_action_execute` with the reviewed plan ID and digest. Editing the
destination invalidates the preview. The backend uses `framework.media_file_ops`
and private per-app journals, and independently validates associations, source
versions, library roots, no-overwrite copies and Recycle Bin behavior.

The app adapter distinguishes a movie wrapper folder (recognized sidefiles move
with the movie) from a single-file video layout (matching or explicitly staged
sidefiles only). It also retains the catalog's original filename policy.
`file_thumbnails` returns private cache URLs, not video bytes in tool results.
See `qa_media_workflow.js` for fixture-only interaction/parity examples and
`test_media_file_ops.py` for disposable-disk failure and replacement acceptance.

## Finding and extending the reference

Use the Guide's **Layouts & patterns** section for this architecture and an
interactive fixture example. **Components** provides co-located demos;
**Catalog** shows actual bundle and source coverage; **Sidebars** shows declared
integrations; **Scaffold** creates app/component starters; **Docs** discovers the
canonical Markdown including this document. These inventories remain derived
from the actual framework instead of maintaining a second component registry.

Document a new app pattern beside its source, register its lazy bundle and public
entry, and add a co-located demo plus adapter parity tests. Promote only generic
interaction mechanics into lower layers. Keep this architecture, the runtime
README and Guide linked so new apps reuse established patterns.
