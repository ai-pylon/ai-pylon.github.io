# Remote Workspace — Plugin Framework

The Remote Workspace UI is **data-driven**: previewers, data sources, mount
kinds, open-with actions, diagram renderers, table export formats, and table
columns are all **plugin registries**. Adding or overriding one is a single
`register()` call — no edits to dispatch logic, dropdowns, or menus.

This document is the contract. It covers the shared registry factory, the seven
`window.RemoteWs*` globals, the previewer manifest fields, a copy-paste
"add a previewer" example, and the server-side declaration convention.

---

## 1. The shared registry factory

All registries are built by `makeRegistry(opts)` (in `src/00_head.js`). Each gives
the same surface:

| Method | Purpose |
| --- | --- |
| `register(manifest[, impl][, opts])` | Add/override an entry. Re-registering the same `id` replaces it **in place** (so a plugin or server manifest can override a built-in). |
| `registerAll(array)` | Bulk register (preserves order). |
| `get(id)` | The live entry (with compiled fns) or `null`. |
| `list()` | The live ordered array. |
| `ranked()` | Entries ordered by `priority` DESC, registration order as a stable tiebreak. |
| `find(pred)` | First entry where `pred(entry)` is truthy. |
| `resolve(entry, fnField, loadScript)` | Resolve an executable fn: live fn → `kind` alias → lazy-load `renderUrl`. Returns `Promise<fn|null>`. |
| `manifest()` | JSON view (fn fields stripped, `has<Fn>` booleans added, RegExp matchers dropped so it round-trips). |

`makeRegistry(opts)`:
- `opts.fnFields` — manifest keys that are **functions** (kept live, not serialized). Default `["render"]`.
- `opts.required` — required manifest keys. Default `["id"]`.

Every manifest automatically gets:
- `priority` (default `0`) — higher wins in `ranked()`.
- `source` (default `"builtin"`) — provenance tag (`builtin` | `server` | `user`).

---

## 2. The seven registries (`window.RemoteWs*`)

| Global | Factory fnFields | Entry shape | Drives |
| --- | --- | --- | --- |
| `RemoteWsPreviewers` | (custom) | see §3 | the file preview dispatcher + dropdown |
| `RemoteWsExports` | `serialize` | `{id,label,ext,mime,serialize(rows,meta)[,serializeChunks]}` | the folder/archive table Export buttons |
| `RemoteWsDiagrams` | `render` | `{id,label,langs:[],render(src,macro)->Promise<{svg}|{png_base64}>}` | fenced ` ```lang ` code-block rendering + whole-file diagram previewers |
| `RemoteWsOpenWith` | `applies,action` | `{id,label,applies(ctx),action(ctx)}` | the file "Open with ▾" menu |
| `RemoteWsMounts` | `listTree,fetch` | `{id,label,icon[,mountable][,listTree][,fetch]}` | mount-kind icons/labels + per-kind resolvers |
| `RemoteWsSources` | — | `{id,kind,label[,start_url][,urlMatch]}` + `sniffUrl(url)` | the SSO sign-in list + code/tracker picker + paste-URL detection |
| `RemoteWsColumns` | `value` | `{id,label,scope,value(entry)[,align]}` + `forScope(scope)` | extra columns in the folder/archive table |

> Note: `RemoteWsPreviewers` and `RemoteWsSources` are thin **wrappers** (expose a
> subset: `register`/`get`/`list`/plus their own helpers). `RemoteWsMounts`,
> `RemoteWsDiagrams`, `RemoteWsExports`, and `RemoteWsColumns` are the full factory
> object (so they also expose `ranked`/`resolve`/`manifest`).

---

## 3. Previewer manifest fields

A previewer = a JSON-serializable **manifest** + a **render** function.

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | unique key (dropdown value + session key) — **required** |
| `label` | string | dropdown label — **required** |
| `match` | JSON \| RegExp \| fn(name) | default-for-this-file predicate |
| `applies` | JSON \| RegExp \| fn(name) | offered-in-dropdown predicate (optional) |
| `scoped` | bool | `true` → `applies` defaults to `match` (format plugins don't repeat the ext list) |
| `office` | bool | applies only to office/pdf binaries |
| `archive` | bool | binary archive / preview-only (not offered for text) |
| `options` | array | per-previewer ⚙ dialog options |
| `frontmatterArgs` | string[] | keys to parse from the file's YAML frontmatter → exposed to `render` as `ctx.fmArgs` |
| `sniff` | fn(text,name)->bool | CONTENT signature over decoded text (content beats filename) |
| `sniffBytes` | fn(headB64,name)->bool | CONTENT signature over the first bytes (base64) — for binaries (magic numbers) |
| `priority` | number | higher wins when two previewers claim the same file |
| `render` | fn(ctx) | the renderer — attached at `register()`, NOT in the JSON manifest |

### Matcher JSON forms (compiled to `fn(name)->bool`)
```js
{ ext: ["md","markdown"] }      // extension allow-list (case-insensitive, Set-backed)
{ re: "\\.wiki$", flags: "i" }  // a RegExp source + flags
"*" | true                       // match anything (the Raw fallback)
<RegExp> | <fn(name)>            // passed through (JS-only; not server-serializable)
```

### The `ctx` passed to `render(ctx)`
`src`, `name`, `path`, `box` (the preview element), `fmArgs` (parsed frontmatter
per `frontmatterArgs`), and helpers: `showDocHtml`, `fail`, `api(path)`,
`sshUrl(path)`, `loadMarked()`, `mdToHtmlUml(src)`, `renderPlantumlBlocks(el)`,
`switchTo(id)`.

---

## 4. Add a previewer in 10 lines

From any later `src/NN_*.js` partial, a vendored lib, or an injected `<script>`:

```js
window.RemoteWsPreviewers.register({
  id: "csv",
  label: "CSV table",
  match: { ext: ["csv", "tsv"] },   // JSON matcher
  scoped: true                       // applies === match (only offered for csv/tsv)
}, function (ctx) {
  // ctx.src is the file text; ctx.box is the preview element.
  ctx.box.innerHTML = renderCsvToHtml(ctx.src);
});
```

Everything downstream (`_defaultPreviewer` / `_applicablePreviewers` / the
dropdown / labels) derives from the registry, so that one call is enough. Use
`before:"data"` / `after:"raw"` in a third arg to anchor ordering, or `priority`
to outrank a built-in.

### Add a diagram language
```js
window.RemoteWsDiagrams.register({
  id: "graphviz", label: "Graphviz (DOT)", langs: ["dot", "graphviz"],
  render: function (src) { return renderDot(src).then(svg => ({ svg })); }
});
// → ```dot fenced blocks in markdown now render, and a .dot file can preview.
```

### Add an export format
```js
window.RemoteWsExports.register({
  id: "tsv", label: "TSV", ext: "tsv", mime: "text/tab-separated-values",
  serialize: function (rows) { return rows.map(r => [r.path, r.size].join("\t")).join("\n"); }
});
```

### Add a table column
```js
window.RemoteWsColumns.register(
  { id: "moclass", label: "MO class", scope: "folder" },  // scope: "folder"|"zip"|"csv"|"*"
  function (entry) { return deriveMoClass(entry.name); }
);
```

---

## 5. Server-declared plugins (`<name>_manifest.py`)

A plugin can be declared **server-side** with no front-end rebuild. Drop a module
named `<registry>_manifest.py` next to `core.py` exposing an `items()` function
that returns a list of JSON manifest records. The FE merges them over its
built-ins on load.

| Module | Registry | records |
| --- | --- | --- |
| `preview_manifest.py` | Previewers | (exposes `previewers()`) |
| `sources_manifest.py` | Sources | `{id,kind,label,start_url?,urlMatch?}` |
| `mounts_manifest.py` | Mounts | `{id,label,icon,mountable?}` |
| `openwith_manifest.py` | OpenWith | `{id,label,appliesKind?/appliesExt?,kind?}` |
| `diagrams_manifest.py` | Diagrams | `{id,label,langs:[],kind?\|renderUrl?}` |
| `exports_manifest.py` | Exports | `{id,label,ext,mime,kind?}` |

See `diagrams_manifest.py` for the **reference implementation** (inert by default;
flip `REMOTE_WS_DIAGRAMS_MANIFEST=1` to emit an example Graphviz entry).

Executable logic (render/serialize) is **not** shipped from the server — a server
entry binds its impl on the FE by `id` via either:
- `kind` — alias an existing built-in renderer, or
- `renderUrl` — a script the FE lazy-loads (`registry.resolve(...)`) which calls
  `register({id:<same>}, fn)` to attach the real fn, replacing the declaration.

### The aggregated endpoint
The FE fetches **one** endpoint on load:

```
GET /v1/plugins/manifest
→ { ok, previewers:[…], sources:[…], mounts:[…], actions:[…], diagrams:[…], exports:[…] }
```

If absent (older server), it falls back to the per-registry endpoints
(`/v1/{preview,sources,mounts,openwith,diagrams,exports}/manifest`).

---

## 6. Build / dev notes

- Edit `src/NN_*.js` partials — **never** `app.js` directly. `build_app_js.py`
  concatenates the partials (sorted) into `app.js`; `--check` verifies sync.
- Bump `app.js?v=N` in `index.html` on every change (use the file-write tools,
  not PowerShell `Set-Content`, to avoid a BOM).
- `tests/registry_unit.test.js` is the regression guard for the registries —
  run `node tests/registry_unit.test.js`.
