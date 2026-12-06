# TODO — Sidebar / Chat convergence + workspace context (improvements)

Captures follow-up improvements surfaced while converging the chat UIs, building
the page⇄sidebar duality, and wiring workspace context. Scope spans three areas:
the shared chat SURFACE (`appui/src/content/chat-surface.js`), the panel-app /
sidebar GALLERY pattern (`appui/src/content/panel-app.js` + the shim), and the
WORKSPACE app (`apps/documents/workspace`).

Legend: 🔴 open · 🟡 partial · ✅ done · 💡 idea · ⚠️ risk/cleanup

---

## A. Workspace context in chat (the "find in X workspace" line of work)

- ✅ Inject current workspace view (root / cwd / cwd-ls / selected file) into the
  system prompt; share at start + refresh on 📍 click (change-memoized).
- ✅ Inject the LIST of available workspaces so the model knows which exist
  (answers "can you see cpi workspace?" correctly instead of denying).
- ✅ Current-workspace indicator line (`📂 RRP/CSR · file.md`) above the button
  bar; updates on `workspace-changed` + idle poll, only while NOT streaming.
- 🔴 **Cross-workspace read (optional, bigger).** Today the chat only sees the
  CURRENT workspace's files; "what's in the Intent workspace" needs a switch.
  Consider a read-only cross-workspace browse (the context already names the
  other workspaces; the model could request a listing from one without
  switching). Backend: a `vfs` call scoped to another registered root.
- 💡 **Selected-file content**, not just its name, as optional context (capped),
  behind the 📍 button or a toggle — so "summarize this file" needs no attach.
- ✅ Emit `workspace-changed` from the authoritative selection point (inside
  `previewFile`, right where `state._lastPreviewPath` is committed) so the
  chat indicator + per-turn file context update INSTANTLY; the 4s idle poll
  stays only as a fallback (kept — some hosts update state without the event).

## B. Shared chat SURFACE (appui/src/content/chat-surface.js)

- ✅ Dialog resolution falls back to `AppUIDialog` (shim pages) not just
  `AppUI.components.Dialog`.
- ✅ Compact (sidebar) mode: icon-only buttons, single scrollable row.
- ✅ Jobs badge respects compact mode; elapsed-seconds ticker on the ⏳ bubble.
- ✅ kiro is the default backend; server default wins over a stale saved backend.
- 🟡 **Workspace transport option** — DONE behind a flag. The surface accepts a
  host `transport` factory + `serverHistoryProvider` (`_resolveTransport` /
  history routing, default = systemLlm). `renderChatUnified` now passes the
  workspace's `/v1/ws/chat/stream` transport (events chunk/tool/activity/done/
  error) + a `/v1/ws/chat/{save,list,load,delete}` history provider when
  `localStorage ws.chat.useWorkspaceTransport === '1'`. OFF by default (it
  re-points a live, backend-coupled feature); flip it on + verify a turn reaches
  the remote agent against a real session, then make it the default.
- 🟡 **Server-history capability for the workspace** — DONE (part of the above):
  `_wsChatHistoryProvider` maps the surface's save/list/load/delete onto the
  workspace's `/v1/ws/chat/*` store. Active only with the transport flag on.
- 💡 Persist per-host the last backend/model/scope selection (currently global).
- 💡 Stream coalescing / incremental markdown render for long replies (perf;
  the surface re-renders whole reply per 150ms tick).

## C. Panel-app + Sidebar GALLERY (appui/src/content/panel-app.js, shim)

- ✅ `AppUIPanelApp` page⇄sidebar duality (mount / mountPage / mountSidebar).
- ✅ Manifest `sidebar`/`sidebars` capability → `/v1/sidebars` gallery source.
- ✅ View ▸ Sidebar Gallery (shell + shim); adds a tab (never replaces page).
- ✅ × close on closable tabs; drag-to-reorder within a strip; cross-side
  left↔right move (drag + `moveTab`); single-source `WS_SIDEBARS`.
- ✅ Label dedupe so the gallery doesn't show same-named cards twice.
- ⚠️ **Gallery embed of a SHELL-type sidebar (`ai-sidebar`) on a SHIM page**
  lazy-loads the `shell` bundle — the path that WIPED the page before is now
  guarded (feedback app bootstraps only on its own page; panel-app types mount
  directly). Re-verify the `ai-sidebar` gallery embed on the workspace is safe
  before relying on it.
- 🔴 **Drag a tab to the OTHER window edge to pop it out / reposition** — only
  left↔right move is done; a floating/detached panel (sidebar-dock) is a later
  step.
- 🔴 **Persist added gallery sidebars across reload** — DONE. A closable sidebar
  the user × closes is recorded in `localStorage ws.sidebar.closed` (via a shim
  `AppUIOnSidebarTabClose` hook); `_sidebarTabs` filters closed ones out on load,
  and re-adding from the gallery clears the mark. So the closed/open set survives
  reload. (Floating/detached pop-out is still the separate 🔴 below.)
- ✅ **Single source for workspace sidebars** — the JS `WS_SIDEBARS` (src/80_app.js)
  is now AUTHORITATIVE. Gallery-advertisable entries are marked `manifest: true`;
  `page/sync_manifest_sidebars.py` DERIVES the manifest `sidebars` array from them
  (type/label/icon from the JS, `local:true` + `description` kept from the
  manifest) via a surgical splice that leaves the rest of manifest.json
  byte-identical. `sync_manifest_sidebars.py --check` catches drift at commit
  time (mirror of `build_app_js.py --check`). Verified in sync (chat/memo/feedback).
- 💡 Gallery: group by app, show the app icon, and a search box when many.

## D. Workspace app adoption / cleanup

- 🟡 AI-chat + Feedback tabs now mount the unified surface via
  `renderChatUnified`/`renderFeedbackUnified` with bespoke FALLBACK; Memo stays
  bespoke (workspace-coupled) but is a declared `local` sidebar.
- ⚠️ **Confirm the unified chat actually reaches the right backend** in the
  workspace (see B — transport). If turns must hit the remote agent, do B first.
- 🔴 **Retire the bespoke chat dialogs** once the surface + hostActions cover
  them (MCP/Skills + Agent are wired as `hostActions`; verify parity, then drop
  the old `renderChat` path or keep ONLY as the fallback).
- 🔴 **Single source for workspace sidebars** — DONE. `WS_SIDEBARS` (JS) is the
  single source; the manifest `sidebars` is derived from the `manifest:true`
  entries by `page/sync_manifest_sidebars.py` (surgical splice; `--check` guards
  drift at commit, like `build_app_js.py`). So labels/icons can't drift.
- 💡 `appui-shim.js` grew a lot (tabs: add/remove/reorder/move, drag). Consider
  moving the tab engine into a shared appui component so the shim and the real
  shell share it (and the real shell gains move/close/reorder too).

## E. Framework / infra

- ✅ Loader uses the concatenated `/appui/bundle/<name>.js` (was ~120 serial
  per-file requests); bundler re-parses `loader.js` on mtime.
- ✅ `feedback.js` idempotent (guards double-declare); doubled `?v=&v=` fixed.
- ⚠️ **App discovery dropped `documents/workspace` after a restart once** (had to
  `admin/reload`). Investigate why discovery skipped it (timing? load order? a
  slow host_asgi import?). Flaky discovery is a latent risk.
- 💡 Add a live "rescan apps" admin route so a NEW app folder is discoverable
  without a full platform restart.
- 💡 `_restart.log` Tee didn't capture background-process output — fix so
  startup/discovery errors are inspectable.
- 💡 `index.html` for the workspace has pre-existing mojibake em-dashes (from an
  old bad edit); clean once, carefully (UTF-8 no-BOM), separate from features.

## F. Nice-to-haves (chat UX)

- 💡 Edit & resend / regenerate last turn; copy-per-message.
- 💡 Collapse long tool outputs by default.
- 💡 Keyboard map (Ctrl+Enter send, Esc stop, ↑/↓ recall — recall done).
- 💡 Slash commands in the composer (/new /tools /export /model).
- 💡 Token/throughput + cost estimate in the stats footer.

---

## G. PERFORMANCE (expanded)

> Grounded in things observed this session: 7s cold page loads, ~120 serial
> per-file script requests, multi-second latency on even `/health`, whole-reply
> re-renders per 150ms tick, 4s indicator polls, repeated `/v1/sidebars` +
> `workspace/list` fetches. Measure first (add client `performance.mark` +
> reuse the server `X-Process-Time`) so these are data-driven, not guesses.

### G1. Page / asset load (the 7s cold-load)
- ✅ Concatenated bundles (`/appui/bundle/<name>.js`) instead of ~120 serial
  `/appui/src/*.js` — DONE; keep it the default everywhere.
- 💡 **Preload critical bundles** with `<link rel="modulepreload">` / early
  `AppUIAssets.load` so foundation+shell+chatView fetch in parallel, not in a
  dependency waterfall.
- 💡 **HTTP/2 or keep-alive** for the asset origin so repeated bundle/API calls
  don't re-pay connection setup (several 1–3s spikes looked connection-bound).
- 💡 **Serve bundles gzip/br precompressed** + `immutable` (versioned URLs
  already immutable) so a warm reload is cache-only.
- 💡 **Service-worker precache** of the versioned bundles → instant subsequent
  loads, offline-tolerant.
- 💡 **Investigate the per-request latency floor** — `/health` (zero IO) took
  2–5s intermittently. Something blocks the request loop (a sync call in an
  async handler? a shared lock? a daemon/CDP touch?). This is the biggest win:
  if every request pays seconds, nothing else matters. Profile the event loop.

### G2. Server event-loop / blocking (root-cause the latency floor)
- 💡 Audit async handlers for **sync blocking** (SSH/SFTP, subprocess, file IO,
  `vfs_selffs`/`ws_sources` calls) not dispatched to a thread pool — one blocking
  call stalls ALL concurrent requests on the single loop.
- 💡 **Bound/September the VFS/SSH pool** and ensure `workspace/list`,
  `set-workspace`, and preview-warm run off-loop (some already use `_VFS_POOL` —
  verify none slipped onto the loop).
- 💡 **Cache `workspace/list`** (changes rarely) with event-based invalidation
  instead of a fresh SFTP/registry read each call; the chat context + switcher
  + gallery all hit it.

### G3. Chat streaming / render
- 💡 **Incremental markdown render** — the stream view re-renders the WHOLE reply
  to HTML every 150ms tick → O(n²) over a long answer. Render only the growing
  tail, or render plain text while streaming + one markdown pass on done.
- 💡 **Coalesce SSE delta events** server-side (~50ms batches) so the client
  does far fewer parses/renders.
- 💡 **Virtualize long transcripts** (window to visible + buffer) so scroll/append
  stays O(1); collapse large tool-output `<pre>` with `content-visibility:auto`.
- 💡 **Warm the kiro backend on composer focus** so the first turn isn't a cold
  ACP spin-up (the elapsed ⏳ timer now makes that cost visible — hide it).
- 💡 **Don't resend the full transcript** to a stateful backend (kiro keeps its
  session) — send only the new turn; big win on long chats.

### G4. Context assembly (per-turn cost)
- 💡 The surface rebuilds the system prompt each turn (project docs + location +
  workspaces + tool preamble). **Cache the stable parts** (project docs, tool
  preamble) and only recompute the volatile bits (location/selection).
- 💡 **Debounce `refreshLocation`** — it runs on mount, before each send, on
  `workspace-changed`, AND a 4s poll. Collapse to event-driven + a single memo;
  drop the poll once `previewFile` emits the change event (see A).
- 💡 **Cache cwd listing** (`vfs/list`) per folder with a short TTL instead of
  re-listing on every location refresh.

### G5. Sidebar / gallery
- 💡 **Cache `/v1/sidebars`** client-side for the session (manifest-driven, rarely
  changes) — the gallery + any auto-embed re-fetch it.
- 💡 **Lazy-load a gallery sidebar's bundle only on first open**, not on gallery
  render (already mostly so — verify no eager `ensureSidebarAssets`).
- 💡 **Reuse one chat engine instance** when a sidebar tab is closed+reopened
  instead of re-mounting (re-fetching backends/config/models each time).

### G6. Redundant API calls (dedupe/batch)
- 💡 `bootstrap` already merges backends+config+models — ensure NOTHING calls
  the individual ops when bootstrap is available.
- 💡 **Share one `backends`/`models`/`config` cache** across the page AND every
  embedded sidebar instance (currently per-instance).
- 💡 **Batch the catalog `describe`/`scope`** calls the Tools dialog makes while
  the user expands nodes (coalesce rapid expansions).

### G7. Timers / lifecycle (don't leak work)
- 💡 Audit `setInterval`s: jobs badge (5s), ws-indicator poll (4s), tool elapsed
  ticker — ensure ALL are cleared on tab close / surface destroy (the elapsed
  ticker + jobs timer are; verify the ws-indicator poll is torn down when the
  chat tab is detached, not just on surface.destroy).
- ✅ **Pause polls when the tab/panel is hidden** — the jobs badge (5s) and
  ws-indicator (4s) intervals now early-return on `document.hidden`, so a
  background chat stops polling jobs/indicator until it's visible again.
- 💡 **Single shared rAF loop** for all elapsed/tool tickers instead of a timer
  each.

### G8. Measurement harness (do this FIRST)
- 💡 Client: `performance.mark` around send→first-byte→first-token→done; log
  p50/p95 so streaming regressions are caught.
- 💡 Server: log per-op `X-Process-Time` (scope/describe/workspace-list/stream
  setup) to find the real hotspots before optimizing.
- 💡 A `/health?deep=1` that times a trivial loop hop + a thread-pool round-trip,
  to tell event-loop stalls apart from handler cost.
