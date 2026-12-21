# Where AppUI code lives

Choose a directory by what an app reuses. Apps consume bundle names through
`AppUIAssets.load` or `AppUIAssets.mountPage`. The loader maps those names to
ordered source files. A folder move should not require an app API change.

| Reuse level | Directory | Example |
| --- | --- | --- |
| Shared infrastructure | [foundation](../src/foundation/) and [runtime](../src/runtime/) | Authentication, state, routing, services and workers |
| Shell layout | [shell](shell/) | Menubar, sidebars, lifecycle and [regions](shell/regions/) |
| Widget or reusable view | [components](components/) | [Tree](components/tree/), [layer browser](components/layer-browser/), [dialogs](components/dialogs/) |
| Multi-step interaction | [workflows](workflows/) | [Media](workflows/media/), [editor preview](workflows/editor-preview/), [API inspector](workflows/api-inspector/), [PylonDB](workflows/pylondb/) |
| Whole screen | [page-templates](page-templates/) | [Provider](page-templates/provider/) and [converter](page-templates/converter/) |
| App instance | [pages](../../pages/) | [Codex](../../pages/ai/codex/), [Kiro](../../pages/ai/kiro/) and [Antigravity](../../pages/ai/antigravity/) |

## Adding a family

- Put related widget files and their `.demo.js` examples in the same
  `components/<family>/` directory. Standalone components and existing
  directly imported files can live at the component root.
- Use `workflows/<family>/` when an interaction coordinates multiple
  controls and can run inside different screens. Load only its own bundle.
- Use `page-templates/<family>/` for a complete page composition. New
  factories register with [the registry](page-templates/registry.js).
  The older converter uses its existing `AppUIConverterPage.create` API.
- Keep provider IDs, API-specific options and links in the app's page.
  See [App patterns](../APP_PATTERNS.md) for the adapter contract.
- Declare scripts in [loader.js](../loader.js) in dependency order.
  Keep optional workflow and page bundles out of the base shell.

## Supporting directories

[template](template/) defines the nine-region DOM contract and legacy
attribute bootstrap. [features](features/) contains optional shell extensions
such as AI Sidebar and File Explorer. [content](content/) contains chat,
document renderers and the embeddable panel controllers. The public facade
is [index.js](../src/index.js).

[account](account/) and [portable-shim](portable-shim/) are ordered sources
for standalone distributions. Use the [artifact builder](../dev/build_artifacts.py)
and follow [the verification instructions](../AGENTS.md).
