# workspace page — agent rules (READ FIRST)

> Layout note: this app is `apps/knowledge/workspace/` and runs under the
> **pylon-server host** (served at `/apps/knowledge/workspace/` via the
> `interfaces/web/host_asgi.py` ASGI mount). The old v1 path
> `pages/documents/remote_ws/` and the gateway-free `standalone.py` runner are
> legacy — commands below use the real `apps/knowledge/workspace/page/` paths.

## Generated portable shim

The Workspace chat is the shared AppUI AI sidebar (see `src/README.md`); the former generated
`chat-history.js` (history-src/) and `chat-inspect.js` (inspect-src/) modules were deleted with the legacy
chat (WORKSPACE_CHAT, 2026-11-19). Conversation history uses the workspace store through the host history
provider in `src/70_feedback_b_history.js`.

`sso-dialogs.js` is generated from `sso-src/*.js` and loads on a sign-in action
through AppUILazyFeature. Service seeds and the registry remain eager in
`src/40_sso.js`. The feature factory receives live service lookup and workspace
readiness hooks. Every dialog owns its timers, stream and remote session; closing
before startup finishes must stop the late session without resuming a fetch.
Build/check/precommit include this artifact. Bump its entry-point URL version
when its generated output changes.

`maintenance-dialogs.js` is generated from `maintenance-src/*.js`. Its small
entry points remain in `src/74_chat2.js`, alongside core chat history and sign-in
code. Backup/restore/sync actions stay disabled and guarded until a successful,
nonempty preview. Keep preview button updates scoped to the owning dialog.
Build/check/precommit include it; bump the feature URL when its output changes.

`preview-settings.js` is generated from `preview-settings-src/*.js` and loads
only when Previewers/Preferences or the advanced registry opens. Entry points
remain in `src/33_workspace_previewers.js` and `src/74_chat5_preview.js`.
Build/check/precommit include it. Registry and label getters keep later plugin
registrations visible; keep those live when changing the factory adapter.
Bump its entry-point URL version when the generated feature output changes.

The MCP / skills dialog is the shared AppUI `AppUIToolWiring` (platform/tool_kiro, tool_cask,
tool_runner) with no Workspace host tab (the built-ins tab went with routes_ws_mcp); its entry points are in
`src/74_chat3_mcp.js`. The former `mcp-src/` -> `mcp-dialogs.js` lazy module was retired
(TOOL_PLATFORM #5, 2026-11-19).

`vis-extras.js` is generated from `vis-src/*.js` (NEXT4 #18) and loads on the
first VIS search, copy-as md/json, link-into-workspace, or fallback VIS preview.
The stubs with the original names (`_visSearch`, `_visCopyAs`,
`_visLinkIntoWorkspace`, `_visPreviewFallback`) stay in `src/16_vis_endpoints.js`;
the factory receives live hooks (preview, content host, tree refresh). Bump its
`vis-extras.js?v=N` in that partial when its output changes.

Git and MCP use the shared `AppUILazyFeature` runtime (foundation). The portable
shim builder includes that same runtime source; never copy its implementation
into an app partial.

`health.js` and `source-restore.js` are generated from `health-src/*.js` and
`source-restore-src/*.js`. Config loads Health on opening its tab; location
restoration loads on the first deep link or remembered file. Keep first-visit
intro bookkeeping eager in `src/56_source_restore.js`. Dependencies arrive as
live host hooks; the entry stub rejects superseded or aborted loads. Build/check
include both artifacts. Bump their entry URLs when generated modules change.

`git-dialogs.js` is a generated native module assembled from `git-src/*.js`.
The tiny `src/39_workspace_git.js` entry points load it only on a Git action.
Normal build/check/precommit cover this artifact too. Edit its partials, rebuild,
and bump the feature URL version in the entry points when its output changes.
The host builds/minifies it through `manifest.json` `page_assets`; the generated
file also supports portable pages without the host asset service.

`sysdoc-html.js` is generated from ordered `sysdoc-src/*.js` partials. Edit those
sources and run `build_app_js.py`; normal build, `--check` and `--precommit`
cover the renderer along with `app.js` and `appui-shim.js`. Never edit the
generated renderer directly. Bump its URL version only when its output changes.

`appui-shim.js` is generated from ordered `shim-src/*.js` partials. Edit those
partials, then run `build_app_js.py`; do not edit the shim artifact directly.
The builder's normal, `--check`, and `--precommit` modes cover both `app.js` and
`appui-shim.js`. The shim remains one self-contained file for vendored pages.
When its generated output changes, bump the shim URL version in `index.html`.

## ⚠️ `app.js` is a BUILD ARTIFACT — NEVER edit it directly

`apps/knowledge/workspace/page/app.js` is **generated** by concatenating the
ordered source partials in `page/src/NN_*.js` (≈152 partials today). Editing
`app.js` by hand is a trap: it works until the next rebuild, then your edit
silently **disappears** when `build_app_js.py` regenerates it from `src/`.

### The correct workflow

1. Edit the relevant partial in `page/src/` (NOT `app.js`). The partials are
   numbered in load order; find the right one by grepping `src/` for a function
   name rather than by a fixed list (the grouping has grown well past the
   original 00/10/.../80 banners — e.g. the RAG tab is `src/77_rag.js`, git is
   `src/39_workspace_git.js`, VFS URL helpers are `src/08_vfs_urls.js`).
2. Rebuild from inside `page/`: `py -3 build_app_js.py`
3. Bump the cache-buster `app.js?v=N` in `index.html` with
   `py -3 bump_version.py` (bumps N→N+1; `--set N` for an explicit value,
   `--check` to print the current one). It rewrites ONLY the version digits,
   byte-for-byte, BOM-free. Do NOT hand-edit with PowerShell
   `Set-Content -Encoding UTF8` (injects a BOM) or a .NET `WriteAllText`
   round-trip (corrupts em-dashes/arrows); a write/editor tool is fine too, but
   the helper is the safe default.
4. Pick up the change on the running host with
   `POST /v1/admin/reload/knowledge/workspace` (NOT a `standalone.py` restart).
   A reload can drop open Workspace sessions / SSH connections, so prefer it when
   no one is mid-session, and a hard framework restart only when necessary.

   **Reload vs restart — sibling route modules are sys.modules-cached.** A reload
   re-imports `impl/core.py` (so op + route-handler edits land), but it does NOT
   re-import the extracted `impl/routes_*.py` modules — those are already in
   `sys.modules` and stay cached. So an edit to a route module, OR a newly-added
   observability stat in `routes_metrics.py` (the `/v1/ws/metrics` pool /
   `exec_worker` block, WORKSPACE_IMPROVEMENTS_NEXT #12), takes effect only after
   a **framework restart**, not a reload. If a metrics field looks missing or
   stale after a reload, restart the framework before concluding the stat is
   broken.

### Guards

- `py -3 build_app_js.py --check` → exits 1 if `app.js` is out of sync with
  `src/`. Run it (plus `node --check app.js`) after every page edit.
- `--split` is a ONE-TIME re-slice of the current `app.js` into `src/` (verifies a
  byte-identical round-trip); you should not normally need it.
- `py -3 sync_manifest_sidebars.py --check` → exits 1 if `manifest.json`'s
  `sidebars` array has drifted from the `WS_SIDEBARS` entries marked
  `manifest: true` in `src/80_app.js`. **`WS_SIDEBARS` (the JS) is the single
  source of truth** for the workspace's sidebar panels; after editing it, run
  `py -3 sync_manifest_sidebars.py` to regenerate the manifest array (a surgical
  splice — the rest of the manifest is byte-stable).
- `node page/tests/registry_unit.test.js` — the partial-registry unit test.

## Dialogs / file-explorer node contracts

See `apps/knowledge/workspace/impl/FE_CONTRACTS.md` for the LIVE AppUI dialog +
`node.data` contracts (the shared `/appui` providers win at runtime).

## The `RemoteWs*` window-global registries (cross-app extension seam)

The workspace page exposes a family of `window.RemoteWs*` registries so other
pages/bundles can EXTEND the workspace surface without editing its source. Each
is a small registry object attached to `window` by a `src/` partial; a consumer
calls `.register(...)` once at load. Use these instead of inventing a new global
or patching the workspace page directly.

| global | `register(...)` shape | what it adds | defined in |
|---|---|---|---|
| `RemoteWsPreviewers` | `register({id,label,match:{ext:[…]},kind?}, fn)` | a file PREVIEWER for an extension set (`fn` renders into the preview pane; lazy previewers attach via the `renderUrl` seam — see `src/15_preview2c_dispatch.js`) | `src/15_preview2b_public.js` |
| `RemoteWsMounts` | `register({id,label,icon})` | a workspace MOUNT (a root in the tree) | `src/00_head.js` (`MountRegistry`) |
| `RemoteWsColumns` | `register({id,label,scope}, valueFn)` | a derived COLUMN for a table family (`valueFn(row)→cell`) | `src/00_head.js` (`ColumnRegistry`) |
| `RemoteWsExports` | `register({…})` | an EXPORT action (download/convert) | `src/10_preview.js` (`ExportRegistry`) |
| `RemoteWsOpenWith` | `register({id,label,applies,action})` | an "Open with…" entry (`applies(node)→bool`, `action(node)`) | `src/69_open_with.js` |
| `RemoteWsPreviewFile` | a FUNCTION `previewFile(node,…)` (not a registry) | the canonical "preview this file" entry a sibling bundle can call | `src/16_preview3.js` |

Rules:
- Register at load behind a `try{…}catch{}` (the global may be absent if the
  workspace page isn't mounted) — mirror the existing partials.
- A previewer that needs app↔app data uses the SYNC localhost bridge
  (`impl/vfs_bridge._post`, or the framework-level `framework.sync_appcall` for a
  new sync-thread consumer): a SYNCHRONOUS same-origin localhost POST to the
  target op. **Do NOT invent an async-appcall-to-the-loop bridge** — that was
  tried and found fragile from worker threads (see the header of
  `impl/vfs_bridge.py`); the sync localhost POST is the deliberate, robust seam.
- A genuinely general widget belongs in AppUI (reuse or EXTEND it), not a
  one-off here — these registries are for workspace-SPECIFIC extension points.
