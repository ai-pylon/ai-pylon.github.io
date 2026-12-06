# 3GPP page

`index.htm` loads the embeddable sidebar, download/document/tree controllers,
then the page entrypoint. Controllers are constructed inside AppUI readiness
before the shell mounts.

`ThreeGppTrees.create(deps)` in `3gpp-trees.js` owns series/spec and
meeting/TDoc trees, their lazy expansion, filters, and selected-series state.
It receives shared element references, API/escaping, and document/download
callbacks. Both trees continue to use the shared AppUI tree component.

`ThreeGppDocuments.create(deps)` in `3gpp-documents.js` owns spec-version and
TDoc details, workspace acquisition controls, and the meeting-download view.
It receives API/escaping, tab switching, meeting-download dispatch, and a getter
for the current content element. The workspace list cache is private to this
controller and shared across document views.

`ThreeGppDownloads.create(deps)` in `3gpp-downloads.js` owns series/meeting
download dispatch, event formatting and job progress. It uses `AppUIPollRefresh`
at the existing 1.2-second interval with hidden-tab pausing disabled, so
background progress continues. Requests do not overlap; completion/errors stop
the observer, detached log views stop polling, and late responses are ignored.

`3gpp.js` retains search/graph views, content navigation and shell wiring.
Document views delegate job creation through the page callback. The separate
`3gpp-sidebar.js` remains independently
embeddable. Keep asset order and query versions current.

The page's operation wrapper uses `AppUIApi.requestResponse` with raw JSON and
no timeout. It retains `X-Confirm: true` only for an explicit boolean
`confirm: true` argument. The independently embeddable sidebar retains its
standalone transport.
