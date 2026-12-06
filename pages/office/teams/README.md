# Teams page

Message loading, cached/live response guards, paging, and gallery requests live in `assets/teams/messages.js`. Its `message-view.js` controller owns toolbar actions, message markup, filtering, selection, and scroll/highlight helpers. Both use the page-owned live state and explicit action callbacks.

`teams/export-folders.js` owns workspace discovery, VFS directory listings, path normalization and destination navigation. `teams/exports.js` retains filename/format policy, message selection and export requests.
