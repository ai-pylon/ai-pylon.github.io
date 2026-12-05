# SysDoc live Office editing

Open `/pages/documents/sysdoc_editor/live/`, or `<app-prefix>/editor/live/`
in AppForge. This directory owns native DOCX/PPTX editing, including its controller,
stylesheet, template creation, slide/page previews and live formatting tools.

File > New from template creates a real Office file without overwriting existing
files. New PPTX documents open in live editing. Open existing Office documents
from Files. Save or Ctrl+S writes edits into the original Office package.

The editor-owned session engine preserves the package and patches changed OOXML
content. Markdown authoring and read-only viewing use the same application entry
through the sibling `markdown/` and `viewer/` modules.

Template UI is split into ordered `templates-*.js` fragments, with `templates.js` retaining the existing SDE command aliases. Source startup and the standalone concatenated bundle use the same fragment order. AppUI owns the command palette, modal dialogs, API reads, and lifecycle cleanup. Template catalog replies and completed create/publish requests cannot update a dismissed or replaced dialog. Creating a document captures the selected template; publishing captures its document path. These operations retain their existing endpoints and payloads.

Live editing is split into ordered `live-edit-*.js` fragments. AppUI lifecycle scopes own each mounted surface, toolbar handlers, animation frames, and document reads. Replacing the surface invalidates old reads; restoring the regular Visual tab has its own scope. Formatting captures the editor session before flushing text changes, so a newly opened document cannot receive an old formatting action. OOXML operation names and parameters remain unchanged.

Native PPTX editing is split into ordered `core-pptx-*.js` fragments, with `core-pptx.js` preserving the public commands. The slide picker uses AppUI Tabs for selection and keyboard navigation. AppUI lifecycle scopes own document reads, slide handlers, and resize observers. Text edits and paragraph operations capture their source session and generation so delayed work cannot target a newly opened document.

Native DOCX editing uses ordered `core-docx-*.js` fragments and shares `core-native-lifecycle.js` with PPTX. AppUI owns editor handlers, document reads, link context menus, and URL prompts. Run edits record their source session and generation; a failed request cannot block later queued edits. Link changes capture their document before flushing text and ignore replies after a document switch.

The left sidebar uses ordered `sidebar-left-*.js` fragments. AppUI SidebarTabs
owns its tabs, FileExplorer owns folder navigation and filtering, and Tree owns
the page list. A page-owned `file.ls` adapter retains extension preferences and
document actions. Existing folder expansion preferences migrate to the shared
tree format. Replacing a sidebar or root cancels old listings and controls;
temporary roots still leave the user's chosen root unchanged. Canonical and
standalone module lists share all fragments.

The right sidebar delegates to property, frontmatter, AI and lifecycle modules.
AppUI SidebarTabs and the public AI sidebar feature own the shared controls.
Property changes use scoped listeners; filenames and frontmatter values render
literally, including a zero page count. AI responses capture the current editor
and open generation, so replies for a previous document cannot insert content
into the replacement document. The bootstrap module list also drives the
AppForge concatenated bundle.

Right sidebar validation: `node tests/js/sysdoc_live_right_sidebar.test.cjs`. Browser checks mock all backend operations.

AppUI view scopes now own template dialogs, sidebar widgets and live-edit
surfaces directly, including parent cancellation and removal observers. Sidebar
widgets remain alive while the dock feature moves their content into a floating
panel. The shell owns optional docking and the app lifetime owns shell cleanup.

Preview rendering is split into coordination, delta updates, direct conversion,
HTML application, and lifecycle modules (`core-preview-*.js`). AppUI scopes own
the current render and SSE timeout. Results capture the editor, path, and open
generation; stale responses cannot update the replacement document or start the
next conversion step. Submitted editor commands retain their original contract.
Both AppForge mirror bundles include these fragments in bootstrap order.
