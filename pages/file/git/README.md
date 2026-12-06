# Git page

The page waits for AppUI foundation/shell before calling operations.
`index.htm` loads these classic scripts in order:

- `git-actions.js`: confirmation dialog and push-result verification.
- `git-commit.js`: working-tree commit controls and status refresh.
- `git-views.js`: status, log, branch, recent-repository, and diff rendering.
- `git-push.js`: remote selection and push controls.
- `git.js`: shared state, API transport, page mounting, and view routing.

The first four scripts declare functions only. They share the page's global
scope and resolve state and helpers when called after `git.js` starts the page.
Keep the entrypoint last when adding or moving modules.

Push confirmation delegates to `AppUIDialog.confirmAsync` with the existing
Cancel/Push buttons and width. Dismissal resolves as cancellation; a native
confirmation fallback remains available when AppUI dialogs are unavailable.

Its `api()` wrapper uses shared `AppUIApi.requestResponse` transport while
retaining raw JSON payloads (including HTTP-error payloads) and rejected
transport/JSON errors. The default timeout is disabled for existing long git
operations. Confirmation and result interpretation stay in the page handlers.
