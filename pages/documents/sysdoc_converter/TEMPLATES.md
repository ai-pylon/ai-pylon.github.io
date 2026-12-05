# SysDoc template creation

`template.js` provides File > New from template in the unified SysDoc editor.
Open `/pages/documents/sysdoc_editor/markdown/?mode=template` to start with the template dialog.
Choose a template and a new `.marp.md` path. Creation loads the complete guide,
including existing slide content, layout comments and instructions, and refuses
to overwrite existing files. Preview and Office export retain the `template:`
binding, equivalent to the converter's `--template` argument.

The File menu opens the catalog and creation dialog. It uses the
shared Markdown editing surface in `markdown/editor.js`, including
outline, right-sidebar preview, slide tools, source saves, writing assistance
and version history.
`?path=...` opens an existing template-backed Markdown file in the same workspace.

Opening a native PPTX/DOCX file selects native editing in the same application.
