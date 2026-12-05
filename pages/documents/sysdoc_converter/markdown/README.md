# SysDoc Markdown authoring modules

This directory owns the Markdown/Marp source modules for the unified
`/pages/documents/sysdoc_editor/` application. Open `markdown/`
for a blank Markdown workspace. AppForge packages the same modules under
`editor/markdown/`; it has no separate Markdown implementation.

File > New from template creates a document from the complete Office guide.
The template dialog is a module of the same editor, available while writing.

The full Markdown file remains the source of truth. The outline navigates to
headings without splitting or rewriting the source. Save Markdown writes the
source file; Export Office saves first and converts with the template specified
in frontmatter. File, source, document and view actions live in the application
menu so the content area stays focused on the path and editor. Preview is a
right-sidebar tab beside AI and uses the same template. DOCX starts with current-section preview;
select a heading in the outline to preview another section, or choose Full
document for the complete render. Instructions remain in the
source and output until the author replaces or removes them. DOCX sources use
`template_mode: document` to regenerate the full document body; the converter's
existing NDS section-fill behavior remains the default for other callers.

The native `features/writing.js` facade separates selection edits, proposals,
review queues, intent, history, shortcuts, menus, and references under
`features/writing/`. AppUI supplies the context menu, text escaping, JSON
storage, and lifecycle scopes. Closing the workspace cancels writing requests
and releases shortcuts, proposal controls, and the review badge. Selection
snapshots guard both CodeMirror and fallback buffers against stale edits.

Markdown export may paginate long content into more slides than the original
template. Use the native editor when preserving the original slide geometry is
required.

For native DOCX/PPTX editing, use `/pages/documents/sysdoc_editor/`.

Example CLI equivalent (the output argument is a directory):

```powershell
py -3 apps/documents/sysdoc_converter/convert.py scope.marp.md -f pptx --template SD -o exports
```


The Markdown surface contains the consolidated document, Marp, blog and comparison
tools. Native Office editing is selected by opening an Office file through the
same editor URL. Read-only viewing uses the sibling `viewer/` page.

- Files opens Markdown folders; Outline navigates the current buffer.
- Documents opens database trees. Selecting a node edits only its own content;
  saving does not flatten or overwrite its children. Tools offers import, parse,
  rename, insert, move, delete, plugins, variations, translation, presentation
  generation and database export. Graph shows node/workspace relationships.
- Blog drafts opens cached posts. The same buffer contains their frontmatter and
  body. Saving writes the local draft. Image staging, sync, publication and GitHub
  push are explicit actions in Tools.
- Slides edits layout comments, speaker notes and frontmatter. Writing tools offer
  selection AI proposals, review queues, writing intent and an AI sidebar with source context; suggestions must be
  accepted before they change the buffer. Compare shows saved/current or uploaded
  text in side-by-side or unified form. Versions keeps the last ten opened/saved
  versions per source in browser storage and restores them as unsaved edits.

A configured database path uses `doc_structure.workspace_call` and a request-local
context, including translation generators. Source saves retain the database path
captured when the node was opened. Legacy workspace URL parameters are accepted.

Database nodes and blog drafts can be saved as Markdown copies and exported to
Office by entering a Markdown copy path. They continue saving to their original
provider until a file is opened. Large comparisons reject more than four million
line pairs to avoid blocking the browser.

Validation: `py -3 -m pytest tests/test_sysdoc_editor_workspace.py
 tests/test_appui_template_contract.py tests/test_doc_editor_modules.py
 tests/test_marp_editor_modules.py` (on one line),
`node --test tests/sysdoc_editor_md.test.cjs`, and
`py -3 tests/sysdoc_editor_browser_smoke.py` with the gateway and CDP app running.
The browser smoke mocks API writes; a separate local demo database was used to
verify real node save/reopen. AI generation and remote blog publication require
configured services and are not invoked by the smoke test.

The native `workspace.js` facade separates document and blog navigation, local files, tool dialogs, saving, translation, slide properties, views, and saved versions under `workspace/`. Each source request and list has an AppUI scope; switching sources cancels old reads and removes old row handlers. Workspace cleanup restores the global navigation handlers it installed and disposes writing bindings and dialogs. Prompts and confirmations use AppUI Dialog, and saved versions use AppUI Storage while retaining their existing keys. Translation uses the shared streamEvents parser with UTF-8 decoding and owned reader cleanup. The editor service accepts both request-option objects and its previous numeric retry argument.

The main editor is a native facade over `editor/` modules for document operations, outline updates, actions, exports, menus, and shell layout. AppUI lifecycle owns the mount, editor handlers, prompts, and pending reads. A new open cancels the previous read; saves and exports capture the document generation before awaiting work. Delayed completions cannot update a replacement buffer. Opening a path uses AppUI Dialog, and notifications use its public Toast API.
