# ChatSurface modules

Load `chatSurface` for the shared conversation surface, or `aiSidebar` for the
integrated sidebar. `aiSidebar` depends on `chatSurface`; it does not carry a
second copy of the chat engine or surface files.

`chat-surface.js` owns surface state, capability gating, request shaping,
transport integration, attachments, and mounting/cleanup. Controllers
receive explicit instance dependencies from core:

- `chat-surface-tools.js`: tool catalog tree, selection, prompt preview and apply.
- `chat-surface-prompts.js`: prompt library filtering, insertion and editing.
- `chat-surface-config.js`: backend/model/temperature settings and picker lifetime.
- `chat-surface-context.js`: custom system prompt and assembled/implicit context.
- `chat-surface-jobs.js`: job badge/dialog, result insertion and background turns.
- `chat-surface-history.js`: provider routing, filtered autosave, server sessions
  dialog and session loading. It reads the current chat engine through a getter;
  hosts retain their existing save/list/load/delete adapter contract.
- `chat-surface-location.js`: bounded workspace context, view-change detection,
  explicit share nudges and the current-workspace indicator. Engine and indicator
  getters follow replacements made during surface rendering.
- `chat-surface-preferences.js`: per-backend tool scope, model and temperature
  persistence, using the current engine through a getter.
- `chat-surface-dialogs.js`: details, engine history and transcript export.
  Export reports clipboard and popup failures and ignores late completion after
  surface destruction.
- `chat-surface-view.js`: capability-driven toolbar and view mounting, with owned
  button listeners and current-engine getters.
- `chat-surface-keyboard.js`: steering, shortcuts and slash submission. Destroy
  removes listeners and binding markers so detached inputs remain inert.
- `chat-surface-chips.js`: CONTEXT CHIPS (`CAP.contextChips`). ➕ Add context lists
  `ai/llm_server.context_providers` (apps declaring a manifest `chat_context` op),
  takes the provider's params and fetches `context_get` into a removable/refreshable
  chip; `addContextChip({uri,name,kind})` pins a file (named only). Chips are sent
  in every turn's system prompt and saved with the conversation (`meta.context_chips`).
  The two surfaces differ only in where context comes from: the AI SIDEBAR already
  sends its hosting page's live view (`context()` / `currentLocation`, shown as the
  fixed "📍 this page" chip, `contextChips.live`) plus the page DOM tools; the
  ai/llm_server PAGE has no host view, so the user adds apps' context with ➕.

The jobs controller reads the current badge button and attachments through
getters. It owns badge and dialog polling timers. Dialog close hooks stop their
polling, and surface destruction disposes all remaining jobs timers.

The public `AppUIChatSurface.create` API is unchanged. Chat/editor/backend
references that are assigned after module creation are supplied through getters.
Attachments reuse the foundation's `AppUIFileUtils.readBase64`.

## Structured requests (🧭 Request, `AppUIRequestDialog`)

A retrieval provider with a fixed question shape (FPT: program + Global Filters; code flow: function + direction) takes a
**structured request** that it answers as is, without an LLM (contract: `apps/ai/vrs/VRS.md`, "Structured requests"). The
chat form of one is a user message that is exactly

```json
{"vrs": "vrs://<provider>/<collection>", "request": {"program": "1570", "types": ["Main Requirement"]}}
```

(optionally in a ```` ```json ```` fence). ai/llm_server's stream endpoint answers such a turn through `ai/vrs.ask {uri,
request}` directly (`done.model = "structured request (no LLM)"`); the VRS page / sidebar send `request` to the collection it
names and the request's `question` (if any) to the other ticked collections.

`AppUIRequestDialog` (bundle `dialog`, `components/request-dialog.js`) FORMS that message by walking the provider's dialog
(`ai/vrs.dialog`): what is still missing (`need`, `question`, `choices`), then the optional fields with their real values and
counts. API:

- `open({uri?, request?, title?, doneLabel?, onDone(text, {uri, request, complete})})` - `uri` preselects a collection (the other
  dialog-capable ones stay selectable); `request` PREFILLS it, so editing a sent request is one change.
- `attach(chatViewContainer, {uri, onStatus?})` - adds the 🧭 *Form a request* button to an AppUIChatView composer; it opens
  prefilled with the request in the composer, else the last one formed there, else the chat's last sent one.
- `targets()` / `supports(uri)` - the dialog-capable collections (read in parallel, kept 60 s per tab).
- `parse(text)` - `{vrs, request}` of a message / composer text, or `null`.

The chat surface's 🧭 **Request** button (`chat-surface-view.js`, `openRequestDialog` in `chat-surface-prompts.js`) delegates
to it and puts the JSON in the composer; the user sends it. A long choice list gets a filter box; only the newest dialog
step paints (a quick second click aborts the older fetch).

### What a provider's dialog step may say (`ai/vrs.dialog` reply)

A step is either `{need, field?, question, choices, kind?, display?, filter?, version?}` (something is still to choose) or
`{need: null, complete, showing?, showing_text?, live?, recount?, detail?, optional_fields: [...]}`. Every key below is
optional; a provider that says nothing gets the plain form.

| key | where | what the dialog does |
|---|---|---|
| `kind` | field / need step | `text` (default), `one`, `multi`, `number`, `date`. A `multi` need step with `display: 'tree'` gets a tick box per row + *Continue with the N ticked* (a name still picks one) |
| `display` | field / need step | `'dropdown'`: an "All (N)" button over a filter box + checkbox rows; `'tree'`: the same over a folded tree of `choice.parent` (the FPT Programs). Without it: pills up to 10 choices, a dropdown above |
| `choices[]` | field | `{value, label?, count?, title?, parent?, group?}` - `title` = the long name behind a short code (MR = Main Requirement), `parent` = its tree parent's value, `group: true` = a GROUP row of a tree (no value of its own: it picks / clears every value below it and shows all / some / none picked; FPT's More columns use the item page's own groups) |
| `group` | field | a heading row ("Filters", "Columns of the answer") before the first field of each group, in the given order |
| `required` | field | the primary field: its own box, not a removable tag; a change asks the whole dialog again |
| `suggested` | field | values shown as "often:" quick-pick pills under a long list |
| `orderable` | field | a multi field whose ORDER matters (FPT's More columns = the column order): its tag shows each value with ‹ › to move it |
| `note` | field | a muted line under the control |
| `live` + `showing_text` | complete step | the dialog asks again (quietly, debounced) as the optional fields change; `showing_text` ("Showing 38 Items") is the count line, like the provider's own page |
| `recount` | complete step | the provider answers a COUNT-ONLY step: a filter click sends `request._dialog.count_only = true` and gets just `{ok, count_only: true, showing, showing_text}` - only the count line repaints ("counting..." meanwhile, the old number kept), open lists stay open, focus stays |
| `reask` | field | a change of THIS field (e.g. Programs: other filter values) asks the whole dialog again instead of the count |
| `version` | field / need step | the dialog keeps the choices and echoes `request._dialog.versions = {field: version}`; the provider may leave that field's `choices` out while its version is unchanged (FPT: the 823-program tree + the columns are sent once - a step 64 KB -> 6.5 KB) |

`request._dialog` is only sent to a provider that used `version` / `recount`; it never stays in the formed request. Keys: arrows
/ Home / End move in an open list, Space / Enter pick, Esc closes an open list before the dialog, Ctrl+Enter applies.

A page PREFILLS the dialog with what it has set for a collection: `window.AppUIRequestContext[uri] = () => request` (the FPT
page: its Global Filters panel) - the dialog opens on that collection with that request. The demo
(`components/request-dialog.demo.js`) shows a tree, groups, a dropdown, pills and a live count with a stub provider.

## Page action modules

The `aiSidebar` bundle also supplies `AppUIPageActions`. Its public factory and
action API remain unchanged; the loader includes these private helpers first:

- `page-capture.js`: screenshot capture, sizing and page signatures. The shared
  script loader coalesces html2canvas loads and permits retries after failure.
- `page-actions-see.js`: screenshot/vision caching and invalidation.
- `page-actions-recording.js`: recording, saved cases and replay through the
  owning controller's guarded action dispatcher.

`page-actions.js` retains DOM scope checks, confirmation and action dispatch.
Consumers should load the bundle instead of loading individual source files.
