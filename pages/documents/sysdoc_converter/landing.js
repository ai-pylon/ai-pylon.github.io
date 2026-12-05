/* Landing: resolve the surface links against SysDocRuntime.editor, and preserve
   document handoffs made to the former single editor URL. */
if (SysDocRuntime.surface !== 'landing') {
  const target = new URL(SysDocRuntime.editor + SysDocRuntime.surface + '/', location.origin);
  target.search = location.search; target.hash = location.hash;
  location.replace(target.href);
} else {
  // The cards use plain relative hrefs (viewer/ markdown/ live/), which are
  // correct on ai-pylon (surfaces are siblings of index.html) but WRONG on
  // AppForge, where the editor tree is served under a /editor/ prefix (the
  // landing sits at the app root). Rewrite each card to the runtime-resolved
  // editor base so it works in both deployments.
  document.querySelectorAll('a.card[href]').forEach(function (a) {
    var surface = a.getAttribute('href').replace(/\/$/, '').replace(/^\.?\//, '');
    if (surface) a.href = SysDocRuntime.editor + surface + '/';
  });
}
