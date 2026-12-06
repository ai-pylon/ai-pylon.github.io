  // Group immediately; late index badges repaint existing rows without
  // replacing children, fetching another listing or reopening a collapsed node.
  function _groupWithIndexBadges(be, node, children, entries, group, badges, getExplorer) {
    var kids = children;
    try { kids = group(children, entries); } catch (e) {}
    var explorer = getExplorer && getExplorer();
    Promise.resolve().then(function () { return badges(be, node, children); }).then(function () {
      if (!explorer || !getExplorer || getExplorer() !== explorer) return;
      if (explorer.isDestroyed && explorer.isDestroyed()) return;
      if (explorer.refreshDecorations) explorer.refreshDecorations();
    }).catch(function () {});
    return kids;
  }
