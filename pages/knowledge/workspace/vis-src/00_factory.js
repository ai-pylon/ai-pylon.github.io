// NEXT4 #18: the on-demand half of src/16_vis_endpoints.js (VIS search
// renderer, copy-as md/json, link-into-workspace, fallback typed-field preview).
// Loaded through AppUILazyFeature by the stubs in 16_vis_endpoints.js; every
// page dependency arrives through ``host`` (live closures, not copies).
export function createVisExtras(host) {
  const { esc, status, _visPost, _visUri, providerOf, contentHost, refreshTree } = host;
  // a vis:// uri in its canonical spelling (vis://<p>://<path>); a host without the hook keeps the uri as given
  const _visCanon = host._visCanon || function (u) { return String(u || ""); };
  const _visPreviewInPane = function (name, uri) { return host.preview(name, uri); };
