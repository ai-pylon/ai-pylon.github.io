# Workspace previewers — the recipe (eager match, lazy render)

A previewer renders a file into the preview pane. The workspace has two kinds:

- **Built-in** — a plugin registered eagerly in a `src/NN_*.js` partial with an
  inline `render(ctx)` function. Small, common renderers (markdown, json, raw, …)
  live here; they ship in `app.js`.
- **Lazy (specialized)** — a large/rarely-hit renderer (SQLite/PylonDB/Parquet/
  CellTrace, the video Explainer, …) whose BODY is split into its own
  `<name>-src/` → `<name>.js` artifact and loaded ON FIRST USE via the
  `renderUrl` seam. Only a tiny declaration (`match`/`sniff` + `renderUrl`) ships
  in `app.js`; the ~20–30 KB body never loads until someone opens such a file.

This is the recipe for a lazy previewer (follow it instead of reverse-engineering
`explainer.js` / `databases.js`).

## The registry + dispatch seam

- `window.RemoteWsPreviewers` (alias `RWP`) is the previewer registry. A plugin
  is `{id, label, match, sniff?, archive?, applies?, renderUrl?}` plus a render
  fn. `match` is `{ext:[…]}` or `function(name)→bool`; `sniffBytes(b64,name)` /
  `sniff(text,name)` let content (not just the filename) pick the previewer.
- `src/15_preview2c_dispatch.js` `_resolveRenderer(p)` resolves the render fn at
  dispatch time: an inline `p.render` wins; else `p.kind` aliases another
  previewer's renderer; else **`p.renderUrl`** lazy-loads that script (spinner
  shown), which must `RWP.register({id:<same>}, realFn)` to attach the real
  renderer IN PLACE, then the dispatcher re-dispatches. Load failure → `ctx.fail`.
- A render fn receives one `ctx`: `ctx.box` (the pane element — set
  `.innerHTML`), `ctx.api(path)` (build a workspace API url), `ctx.sshUrl(path)`
  (the file's vfs url), `ctx.path` / `ctx.name` (the opened file), and
  `ctx.fail(msg)`. `window.RemoteWsPreviewFile(name, url)` opens another file
  (e.g. a GPB twin). Shared data tables: `window.AppUIPreviewTable`
  (`tableHtml`/`mountTable`/`wireTable`) — don't hand-roll a table.

## Steps to add a lazy previewer `foo`

1. **Eager declaration** — in a `src/NN_preview*_foo.js` partial, register the
   previewer DECLARATIVELY (recognition eager, body lazy):

   ```js
   RWP.register({
     id: "foo", label: "Foo", archive: true,            // archive:true for a binary
     match: function (n) { return /\.foo$/i.test(String(n||"")); },
     sniffBytes: function (b64, n) { /* optional magic-byte sniff */ },
     renderUrl: "foo.js?v=1"                             // the lazy body artifact
   });
   ```
   Several ids may share ONE `renderUrl` (databases.js backs sqlite/pylondb/gpb/
   parquet) — the body registers all of them.

2. **Lazy body** — create `foo-src/` with ordered partials:
   - `00_head.js` — the IIFE guard + any helpers (`'use strict'`; grab
     `esc`/`AppUIPreviewTable` locals).
   - `NN_*.js` — the renderer(s).
   - `30_register.js` — `RWP.register({id:"foo"}, function (ctx) { … })` with the
     REAL render fn (self-registers over the declaration).
   - `99_foot.js` — close the IIFE.
   `build_app_js.py` concatenates `foo-src/*.js` → `foo.js` (add the pair to its
   `ARTIFACTS` list, next to `EXPLAINER`/`DATABASES`).

3. **Build + version** — `cd page; py -3 build_app_js.py` (regenerates `app.js`
   AND `foo.js`), then bump BOTH the `app.js?v=` (`py -3 bump_version.py`) and the
   `renderUrl: "foo.js?v=N"` version when `foo.js`'s output changes (it's served
   immutable under `?v=`). `py -3 build_app_js.py --check` gates drift.

4. **Reload** — `POST /v1/admin/reload/knowledge/workspace`, open a `.foo` file,
   confirm the spinner → render, and that `foo.js` loads only on that first open
   (Network tab).

## Rules
- The lazy body must be SELF-CONTAINED at load: it can read `window.AppUI*` +
  `window.RemoteWs*` globals (foundation/app.js are already loaded) but must not
  depend on a core-closure local — pass what it needs via `ctx` or a `window.`
  global. Reuse `AppUIPreviewTable` for tables, `RemoteWsPreviewFile` to open a
  sibling.
- A GENERAL widget belongs in AppUI (extend it); a lazy previewer is for an
  app-specific, heavy, rarely-hit renderer. See `page/AGENTS.md` for the
  `RemoteWs*` registry family and the build-artifact workflow.
