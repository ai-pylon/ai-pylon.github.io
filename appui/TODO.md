# framework/appui TODO
<!-- todo-next-id: 39 -->

## Continuous improvement
- [#32] [P3] the Workspace keeps a copy of the extension matcher (_wsExtMatchLen) - call AppUIPreviewers.extMatchLen and delete it
- [#31] [P3] the Workspace link-stub previewer shows its own card AND the shared preview's 'link to' bar with a second Open button - drop the duplicate (pass opts.hideLinkBar to AppUIAddressPreview)
- [#30] [P3] AppUIAddressPreview: a video / audio file with no app viewer -> a native player on the vfs url (Range) - the bytes already arrive in ranges through file/onedrive and vfs
- [#29] [P3] AppUIAddressPreview: csv / tsv with no app previewer -> AppUIDataTable (first 5 000 rows read in ranges), zip -> its member list; today they fall to plain text / 'binary file'
- [#28] [P2] AppUIPreviewers.load() is cached for the page's life: refresh it on the app_registry event (an app reloaded or a new previewer declared) instead of needing a page reload
- [#27] [P2] AppUIAddressPreview: an in-flight read is only ignored (a sequence number) when the node changes - pass an AbortController to the file/vfs calls so a fast click-through of a big file tree cancels the byte reads, and destroy() cancels them
- [#26] [P2] createApp ?embed=1&panes=... and content region navigation: true are verified only by hand on a live page - add a browser regression that mounts a real createApp page in qa_runtime (or a fixture page) and asserts the sidebars / regions that are built for panes=content, content,right and ...,navigation
- [#22] [P1] two theme controls for one setting (the menubar Theme item and the status-bar sun / moon toggle): keep one, or keep both visibly in sync
- [#21] [P1] assets/styles/ui-components.css hard-codes the legacy .ui-input / .ui-select / .ui-textarea / .ui-btn dark (#2a2a2a): map them to the theme tokens (var(--bg-primary), var(--text-primary), var(--border)) so the remaining users follow light / dark (apps-remote translator.js, server google/drive_gallery setup.html)
- [#1] [P2] [declarative-forms] Extend existing AppUI form schema and action helpers with validated URL prefill, safe confirmation, job progress and reusable settings UI; test multiple real apps.

## Performance
- [#36] [P3] GET /v1/previewers is fetched on every page load (one more request before a file preview can pick its viewer): answer 304 with an ETag from the fleet signature, or inline the list in the page shell
- [#35] [P3] the tree filter of the 'all bundles' qa fixture takes 0.57 s (treeFilterMs): profile _filterNodes / the re-render on every keystroke and debounce / virtualise it
- [#34] [P3] a link stub preview is three sequential calls (link_resolve, stat, read) - ask them in one file/vfs.batch call
- [#33] [P2] AppUIAddressPreview reads a text file with TWO sequential round trips (file/vfs.stat, then read_bytes): 4.2 s for a 2.6 KB file on remote (two ssh round trips) - call read_bytes first (its reply carries size / eof) and stat only for a directory or an unknown answer; start AppUIPreviewers.load() in create() so the extension lookup is already done
- [#16] [P3] AppUITree route restore expands the stored trail one level at a time (each level waits for its onExpand) - let a page supply route.prefetch(trail) to load independent levels in parallel; the pylon sidebar's 5-level remote links take one remote round trip per level
