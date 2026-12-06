# 3GPP message page modules

`index.htm` loads `3gpp-ie.js`, then these classic scripts in order, then
`../messages.js`, the only entry point that mounts after `AppUIReady`:

- `state.js`: API helper, spec lists, and shared state.
- `tree.js`: interface-spec tree.
- `content.js`: content shell and IE controller setup.
- `search.js`: federated IE search.
- `nrm-tree.js`: NRM tree loading, caching, and reveal.
- `nrm-detail.js`: IOC attributes, cross-links, original clauses, and copy.
- `navigation.js`: query routing and NRM tab activation.

These preserve the page's existing shared scope; feature calls happen after
all scripts load. Clipboard feedback uses `AppUICopyButton` from foundation.
