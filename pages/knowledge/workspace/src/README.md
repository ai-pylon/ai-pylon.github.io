# Workspace page sources

`build_app_js.py` concatenates these JavaScript partials in filename order into
`../app.js`. They share one closure. Keep initialization order intact and edit
the partials, then rebuild and run `bump_version.py`; do not edit `app.js`.

The same builder also assembles `../appui-shim.js` from `../shim-src/*.js`.
That portable file is a generated artifact too; its source guide is
`../shim-src/README.md`. `--check` verifies both outputs exactly.

Startup services are initialized in this order:

| Partial | Responsibility |
|---|---|
| `00_head.js` | Closure opening, folder names and plugin registries |
| `01_runtime.js` | Optional diagnostics, API base, dialogs, status and initial state |
| `02_prefetch.js` | Listing caches, tree refresh, document warming and hover prefetch |
| `03_tree_filters.js` | Tree filter/find widgets and collapsible filter bars |
| `04_tree_decoration.js` | Mount/source decoration and saved-tree sanitizing |
| `05_transport.js` | GET/POST helpers, credential notices and SSH session setup |
| `06_tree_state.js` | Cached/server-synchronized expansion state and client metrics |
| `07_vfs_transport.js` | FPT links, VFS writes and deduplicated requests |
| `08_vfs_urls.js` | Canonical VFS URLs, deep links and archive-member addressing |
| `09_state1_links.js` | Favorites, linked repositories, accounts and history caches |
| `09_state2_open.js` | Workspace readiness, file URL resolution and placeholder hydration |

These partials preserve startup statement order and share the enclosing closure.
Keep cache initialization ahead of consumers and URL initialization ahead of the
load-time deep-link handling. This source-only split does not change the bundle.

Legacy preview helpers and additional previewer registrations use these partials:

| Partial | Responsibility |
|---|---|
| `10_preview.js` | Table exports, editor/Markdown loading and data highlighting |
| `11_preview_zip.js` | ZIP preview helpers |
| `12_preview_levels.js` | Lazy folder list/tiles, thumbnails, sorting, expansion and exports |
| `12_preview_table_model.js` | Pure entry filtering, totals, exports and safe folder grouping |
| `12_preview_tables.js` | Grouped archive metadata tables and folder-view delegation |
| `13_preview_folders.js` | Folder summaries |
| `14_preview_archives.js` | Archive transport, caches, virtual trees and member previews |
| `14_preview_derived.js` | Server-marked and inferred converted-file groups, member ordering and original-file leaves |
| `14_preview_wiki.js` | Independent escaped wikitext renderer for the Wiki previewer |
| `15_preview2.js` | Core preview registry and matching contract |
| `15_preview2a_builtins.js` | Built-in renderer declarations and initial registration |
| `15_preview2b_public.js` | Public registration, manifest and option API |
| `15_preview2c_dispatch.js` | Renderer loading, selection, sniffing and saved preferences |
| `15_preview2d_uml_cache.js` | PlantUML requests and bounded memory/persistent render caches |
| `15_preview2e_diagrams.js` | Frontmatter, diagram registry and block/whole-file rendering |
| `15_preview2f_favorites.js` | Opened-file groups and favorites list interactions |
| `15_preview2g_endpoints.js` | Workspace state, linked-repository indexing and endpoint node helpers |
| `15_preview2h_watch.js` | Directory watch subscriptions and live preview refresh |
| `15_preview2i_derived.js` | Derived siblings discovered from rendered tree rows |
| `15_preview2j_workspace.js` | Workspace folder construction and explorer wiring |
| `15_preview2j_workspace_refs.js` | Injected reference-count, dead-link and reveal/open actions for Properties |
| `15_preview2k_backends.js` | SSH/instance, code-server and local-drive adapter factories |
| `15_preview2l_workspace_backend.js` | Writable workspace adapter, mount routing and link overlays |
| `15_preview2m_roots.js` | Endpoint root assembly, backend reuse and initial root expansion |
| `15_preview2n_expansion.js` | Browse expansion, derived/archive groups, watches and index badges |
| `15_preview2o_selection.js` | Browse file selection, repository fetches and owning-backend routing |
| `15_preview2p_navigation.js` | Folder selection, destination state and URL-to-root routing |
| `16_preview3.js` | Shared table/library helpers and registration sequence |
| `17_preview_text.js` | Delimited text, notebooks, configuration and structured text |
| `18_preview_databases.js` | SQLite, PylonDB, GPB and Parquet |
| `19_preview1_documents.js` | Rich text, fonts, PDF, spreadsheets and RAN configuration |
| `19_preview2_explainer.js` | Narrated slide player |
| `19_preview3_diagrams.js` | Mermaid and Graphviz |

Registration functions receive one shared helper instance explicitly. They are
called from `16_preview3.js` in the original order; function declarations in the
later partials are hoisted within the shared closure. Library promise caching
and table interactions remain shared across previewer groups.
Editor-mode scripts and preview libraries delegate loading to
`AppUIScriptLoader`, shared through AppUI foundation. Preview-specific library
URLs and expected global export names remain in their respective modules.
Markdown and server-declared renderer scripts use the same utility. Renderer
dispatch still checks the registry after loading and retains its existing
failure state, while Markdown retains retry behavior and its error message.
The `15_preview2*` services retain their original statement order and shared
closure. Built-ins register before the public API drains queued registrations;
the additional plugins in `16` through `19` register afterward.
Browse endpoint factories receive their transport, status, URL and write services
explicitly from the workspace builder. Adapter caches and connection retry state
remain private to each constructed backend; memoization across tree rebuilds
remains the builder's responsibility.
The active local-drive adapter uses `AppUIAsyncCache` with a four-second TTL.
Unavailable listings are excluded, and write completion clears pending as well
as completed entries so older requests cannot restore stale cached data.
The scoped workspace backend reads current links and destination indexes through
getters because these are replaced after asynchronous refreshes. Its ordinary
directory listings use the shared `AppUIAsyncCache` with a ten-second TTL;
unavailable roots are excluded, and writes clear pending and completed entries.
SSH and repository routing remain workspace-specific behavior.
Root assembly reads refreshed links, mounts and declared app surfaces through
getters. It retains backend instances in the host state's bounded memo and
chooses initial expansion from the last-used root or current file deep link.
Expansion and selection controllers receive their services explicitly. Explorer
and root getters resolve the current instances when an event runs, including
deferred derived-file highlighting after the tree rows render.

Page bootstrap services are separated while retaining their original order:

| Partial | Responsibility |
|---|---|
| `80_app.js` | Content regions and self-healing body access |
| `81_auth_connect.js` | Saved connection profiles and sign-in dialog |
| `82_identity.js` | Identity state, account controls, initial discovery and disconnect |
| `83_ssh_status.js` | SSH status indicator, dialog and polling request |
| `84_shell.js` | AppUI shell configuration and mount |
| `85_status_polling.js` | Status polling lifecycle |
| `86_server_manifests.js` | Server registry merge, preview overrides and closure ending |

The bootstrap split preserves bundle bytes. The final partial closes the shared
IIFE; keep shell initialization and trailing manifest/override calls in order.

`../sysdoc-html-assets.js` loads first and provides buffered-document asset
resolution and sanitization: dedup placeholders, URL rewriting and PDF DPR scale.
The separately loaded `../sysdoc-html.js` contains the buffered document
renderer and shared layout helpers. `../sysdoc-html-stream.js` loads afterward
and exports the incremental renderer. Both use one `_fitDocumentPage` helper for natural-size
caching, overflow-aware height and width fitting. Its explicit
`preserveDeclaredBox` argument keeps streaming slide-box measurement intact;
buffered pages retain normal measurement. Standalone pages require no extra
AppUI script for this shared layout behavior. The streaming module gets fitting
and fallback CSS scoping through `renderSysdocHtml._layout`; both loading paths
in `index.html` must load assets, buffered renderer, then streaming module.

The workspace tree and source management code is organized as follows:

| Partial | Responsibility |
|---|---|
| `30_workspace.js` | Workspace switching and remote workspace selection |
| `31_workspace_recent.js` | History and opened-file trees/groups |
| `32_workspace_health.js` | Health panel, polling and status rendering |
| `33_workspace_previewers.js` | Previewer manager |
| `34_workspace_routing.js` | Route cleanup, URL fields and file deep links |
| `35_workspace2.js` | Workspace identity, Git markers, creation and space management |
| `35_workspace_conversions.js` | Re-convert/remove actions, rendering options and shared twin-cache invalidation |
| `35_workspace_desktop.js` | Desktop tree actions: reveal, cloud hydration/alternate retry and default-app opening |
| `36_workspace_menu.js` | Tree background/file/folder menus and shared action helpers |
| `36_workspace_root_menu.js` | Root-specific workspace and endpoint management actions |
| `36_workspace_reveal.js` | Workspace ownership-aware file reveal and tree lifecycle notes |
| `37_workspace_backends.js` | Local, SSH, GitLab and self-filesystem adapters |
| `37_workspace_expansion.js` | Derived/archive groups, nested workspaces, watches and badges |
| `37_workspace_roots.js` | Registered workspace roots, nested metadata and SSH fallback |
| `37_workspace_selection.js` | File/folder opens and owning-root resolution |
| `37_workspace_tree.js` | Workspace rendering, root setup and tree construction |
| `38_workspace_links.js` | Chat attachments, sharing and workspace link dialogs |
| `39_workspace_git.js` | Branch, checkout, diff and history dialogs |
| `39_workspace_sources.js` | Source registration, credentials, refresh and guest storage |
| `39_workspace_upload.js` | Folder upload and tree drop integration |

Browser file traversal and base64 reading come from `AppUI.utils.files`.
Workspace keeps the remote/guest upload policy and destination selection.
Backend factories receive the current workspace services explicitly. GitLab and
self-filesystem listings delegate promise/TTL caching to `AppUIAsyncCache`;
workspace-specific prefetch and reference/SSH routing policy stays in the adapters.
Expansion and selection callbacks also receive explicit dependencies, including
the final root array and owning backend, rather than closing over tree construction.
The Workspace tab constructs only registered-workspace roots or the active SSH
workspace. Endpoint roots belong to the separate Browse/Endpoint builder;
constructing them here only to discard them is unnecessary. Backend factories
in `37_workspace_backends.js` therefore provide only remote and scoped workspace
adapters.
Remote workspace listings share a lazily opened `AppUIAsyncCache` across tree
rebuilds with a 500 ms TTL. Keys include the captured user and full VFS URL
(including host), preventing one connection from reusing another's listing.
Writes and mount refreshes invalidate the cache; existing prefetch results and
pending prefetch work feed the same cache.

Source discovery and first-visit behavior use these partials:

| Partial | Responsibility |
|---|---|
| `50_sources.js` | Choice/mount dialogs and SSH host/path pickers |
| `51_source_pickers.js` | Download, Outlook, mount-location and SSH-account pickers |
| `52_source_links.js` | Instance, Gerrit and GitLab source links |
| `53_source_credentials.js` | Site credentials UI |
| `53_source_edge_import.js` | Local Edge capture, workspace/guest persistence, sequential assets and tree reveal |
| `53_source_fields.js` | Source-kind field rendering, URL sniff/account hints and upload buffers |
| `53_source_submit.js` | Source validation/submission, guest/Edge routing, reveal/preview and credential recovery |
| `54_source_add.js` | Source dialog composition, destination selection and payload assembly |
| `55_source_manage.js` | Source management, chat attachment and loading markup |
| `56_source_restore.js` | Intro, deep links, workspace routing and last-visit restore |

Service authentication and viewing are kept separate from source registration:

| Partial | Responsibility |
|---|---|
| `40_sso.js` | SSO source seeds, work-email helper and lazy viewer entry point (`sso-src/`) |
| `41_source_registry.js` | Data-source registry and service descriptors |
| `42_source_fpt.js` | FPT item formatting, cache, fetching and dialogs |
| `42_source_fpt_estimates.js` | Estimate summary and competence-area/phase pivot, hierarchy and totals |
| `42_source_fpt_fields.js` | FPT additional-field labels, values, references and collapsed domain groups |
| `43_source_services.js` | Code and SSO service pickers, search matching |
| `44_source_folders.js` | VFS, local and remote folder pickers |
| `45_source_save.js` | Saving service results into a workspace |

Content and preview code is organized separately:

| Partial | Responsibility |
|---|---|
| `59_content_scroll.js` | Per-file scroll memory, bounded async retries and stale-restore cancellation |
| `59_content_session.js` | Shared-tab links, working-context merge and session restoration |
| `59_content_tab_menu.js` | File-tab context actions and active-tab share-link options via live getters |
| `60_content.js` | Content tab state, tab UI and navigation |
| `61_content_compare.js` | Independent comparison controller, bounded line diff, word highlights and side-by-side fallback |
| `61_content_references.js` | Reference metadata badges, cache age and source refresh with stale-header protection |
| `61_content_tools.js` | Reference/comparison controller wiring, previewer sniffing and tree selection |
| `62_content_twins.js` | Conversion options, twin discovery and deep-link reveal |
| `63_preview_document.js` | Document/email/image rendering, assets and sheet tabs |
| `63_preview_buffered.js` | Buffered preview fetch, conditional cache, missing references and renderer routing |
| `63_preview_controls.js` | Layout selection, editing mode, saves and preview invalidation |
| `63_preview_editor.js` | Source buffer, editor setup, dirty state and live saving |
| `63_preview_header.js` | Per-file header actions, current source access, options refresh and pane resizing |
| `63_preview_helpers.js` | Image retry and print/email helpers |
| `63_preview_media.js` | Media player, size guard, transcript loading and transcription |
| `63_preview_reference.js` | Fetch-now recovery for undownloaded references and credential feedback |
| `63_preview_renderer.js` | Plugin dispatch, frontmatter arguments, context and raw fallback |
| `63_preview_selection.js` | File-kind precedence, applicable renderers, shared-link choices and layout preferences |
| `63_preview_slide_sync.js` | Slide navigation, source-editor sync and URL resume |
| `63_preview_stream.js` | SSE document lifecycle, incremental pages, progress, final cache and fallback |
| `63_preview_surface.js` | Header/body markup, renderer-option cache, live content host and fixed-region tab placement |
| `64_preview.js` | Preview orchestration, editor setup and renderer dispatch |

Preview controllers receive their dependencies explicitly. Slide sync
uses editor/source getters because those values change after asynchronous loads.
The tab-session controller receives tab operations and a late getter for
`AppUIFileUtils`. Its URL-safe UTF-8/base64 codec is shared with archive-text
decoding and captured-HTML encoding; session payloads retain their existing
format and bounds.
The stream controller returns whether it owns rendering. The caller retains the
buffered preview implementation; the controller invokes it for empty streams or
transport failures and preserves partial streamed pages when possible.
Buffered loading receives current renderer getters/setters so source sniffing
and bounded reads use the current selection after asynchronous requests. It also
owns conditional cache handling, fetchable-reference probes and editable source
loading for converted text documents.
Renderer dispatch reads source through a getter and receives a callback that
supersedes prior diagram requests. Layout and source editing stay in the caller;
recursive renderer switching uses the same controller and context contract.
Layout and editing controllers receive the current source-editor facade. Editing
reads the current previewer through a getter when saving, and successful saves
clear the matching preview cache before rendering the saved content again.
The source/preview divider delegates percentage dragging and removal cleanup to
`AppUIPointerGesture.bindPercentage`; Workspace retains the 15–85% limits and
split-state update. A mouse-handler fallback supports standalone vendored pages.

Preview actions and account management use separate partials:

| Partial | Responsibility |
|---|---|
| `65_content2.js` | Preview context-menu installation |
| `66_preview_lightbox.js` | Image eligibility, zoom and gallery navigation |
| `66_preview_links.js` | Link import and extraction |
| `67_credentials.js` | Unified credentials dialog and fallback dispatch |
| `67_credentials_accounts.js` | Account management |
| `67_credentials_master.js` | Shared master-account controls |
| `67_credentials_netrc.js` | Netrc and wiki credentials |
| `68_preview1_scrap.js` | Scrap document reads and appends |
| `68_preview2_download.js` | Binary downloads and format conversion |
| `69_open_with.js` | Open-with action registry and popup menu |

Downloads reuse `AppUI.utils.files.blobFromBase64`; caller-owned status messages,
filenames and object-URL lifetime remain with each application.

The Workspace chat IS the shared AppUI AI sidebar (AppUIChatSurface on the ai/llm_server stream; kiro turns
use the `ws-kiro` backend -> `workspace.kiro_turn`). The bespoke legacy chat (`72_chat*` render/send/tool
partials, `75_chat_*`, the `/v1/ws/chat/stream` transport, history-src/inspect-src) was deleted
(WORKSPACE_CHAT, 2026-11-19). What the page still adds:

| Partial | Responsibility |
|---|---|
| `70_feedback_b_history.js` | The workspace-store history provider (`/v1/ws/chat/{save,list,load,delete}`) and the manifest chat profile fetch |
| `70_feedback_c_surface.js` | Mounts the shared surface: backend, profile scope, `currentLocation`, `turnScope`, 🔗/📌 host actions |
| `70_feedback_d_chat_context.js` | Current-view context, the shown viewer's tool ids (turnScope), 🔗 link-to-folder |
| `72_chat5_config.js` | Agent / backend / model preferences (`infoDialog`, `activeBackend`) |
| `72_chat5_config_a_info.js` | Agent dialog body: Workspace kiro session + vendor LLM sign-in |
| `72_chat5_config_b_workspace.js` | Workspace selection |
| `72_chat6_session.js` | Session panel, agent log and metrics |
| `74_chat2.js` | vendor LLM login and lazy `../maintenance-src/` entry points |
| `74_chat3_mcp.js` | MCP/skills entry points: the shared AppUIToolWiring dialog |
| `74_chat4_document.js` | Document properties and metadata |
| `74_chat5_preview.js` | Lazy entry point for `../preview-settings-src/` settings and registry |

Pinned chat context (📌, `state._chatContextUris`) lives in `38_workspace_links.js`; it rides in every turn's
`currentLocation().context_uris` and the shared surface names the pins in the page context.

`37_workspace_preparation.js` owns the pre-build sources/status/registry/GitLab
sequence used by `37_workspace_tree.js`. Its injected reads and builder keep
startup ordering testable without a live filesystem. Only the newest prepare
request can update resolved inputs or invoke the builder. Registry TTL and the
GitLab 1.5-second fallback remain intact; completed/canceled GitLab waits release
their timer. A failed source-manifest read degrades to building without badges.

`37_workspace_reveal.js` owns delayed workspace-tree reveals for build/reuse/swap.
Its bounded retry checks only the current tree's rows and recomputes the target
leaf from the current preview path. Replacement, detachment, empty teardown and
explicit cancellation stop old retry work. Pending deep links retain their
60-ms reveal and four-second build expiry; repeated renders reuse outstanding
work, and stale replies cannot clear a newer pending path.

`42_source_fpt_program_picker.js` owns FPT program loading, hierarchy labels,
filter suggestions and selected-program chips for Code & Trackers. Its loader
and matcher are injected; `getSelected()` supplies the search request's program
IDs. Closing the dialog destroys listeners and makes late replies inert. Parent
maps accept reserved keys, and ancestor tracking bounds cyclic input. The
`_dlgOpen` show-adapter forwards `onClose` so controller cleanup runs with either
dialog API.

`18_preview_explainer_deck.js` owns converter slide cloning, relative image
rewriting, slide fitting and paragraph motion for the Explainer player. Playback
and cue selection stay in `19_preview2_explainer.js`. The deck's view scope
releases its resize observer and pending highlight timers when removed; expired
highlight timers leave its tracking set so long playback stays bounded.

`18_preview_explainer_playback.js` owns the active cue's Audio object and timed
fallback. Cue generations suppress stale ended/rejection/timer callbacks; stop
and destroy release both resources. The player's view scope owns playback, the
deck, its auto-hide timer, and keyboard/fullscreen/pointer/wheel listeners, so
removing the preview stops narration and releases document-level handlers.
