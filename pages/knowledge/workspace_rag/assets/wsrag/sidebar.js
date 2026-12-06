// Left sidebar: every registered workspace as a checkable AppUITree list.
//   click a row  → make it the PRIMARY workspace (the one the page indexes and
//                  whose saved ws:// links set the default ask scope);
//   tick a box   → include that workspace in Search, Ask and the assistant.
// "Save as links" persists the ticked set as the primary's ws:// links.
import { esc } from "./utils.js";
import { S } from "./state.js";
import { selectWorkspace, setIncluded, saveLinks, scopeDiffersFromLinks } from "./workspaces.js";

var left = { el: null, tree: null, list: null, foot: null, sig: "" };

function fmtCount(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "k";
  return String(n);
}

export function mountLeft(el) {
  left.el = el;
  el.classList.add("wr-left");
  el.innerHTML =
    '<div class="wr-left-head">'
    + '<div class="wr-left-title">Workspaces</div>'
    + '<div class="wr-left-hint">Click a workspace to manage it. Tick others to ask across them.</div>'
    + '</div>'
    + '<div class="wr-left-list"></div>'
    + '<div class="wr-left-foot"></div>';
  left.list = el.querySelector(".wr-left-list");
  left.foot = el.querySelector(".wr-left-foot");
  left.foot.addEventListener("click", function (e) {
    if (e.target.closest('[data-act="save-links"]')) saveLinks();
  });
  if (!window.AppUITree) {
    left.list.innerHTML = '<div class="wr-empty">Tree component unavailable.</div>';
    return;
  }
  left.tree = window.AppUITree.create({
    container: left.list,
    storageKey: "wsrag:left",
    searchable: true,
    searchPlaceholder: "Filter workspaces…",
    checkable: true,
    onSelect: function (node) {
      if (node && node.path && node.path !== S.ws) selectWorkspace(node.path);
    },
    onCheck: function (node, checked) {
      if (!node) return;
      if (node.path === S.ws) { refreshLeft(true); return; }   // the primary is always in
      setIncluded(node.path, checked);
    },
    decorateRow: function (node, row) {
      var w = (node && node.data) || {};
      var old = row.querySelector(".wr-badge");
      if (old) old.remove();
      var b = document.createElement("span");
      b.className = "wr-badge";
      if (w.vectors == null) { b.textContent = "…"; b.title = "reading index state"; }
      else if (w.vectors > 0) { b.textContent = fmtCount(w.vectors); b.title = w.vectors + " vectors indexed"; b.classList.add("ok"); }
      else { b.textContent = w.documents ? "not embedded" : "not indexed"; b.title = "Select it and click Update index"; b.classList.add("off"); }
      row.appendChild(b);
    },
  });
  refreshLeft(true);
}

// Re-sync the tree with the page state. Rebuilds rows only when the list,
// primary or link set changed; otherwise just refreshes checks + badges.
export function refreshLeft(force) {
  if (!left.tree) return;
  var sig = [S.ws, (S.all || []).map(function (w) { return w.name; }).join("|"),
             S.linkedWs.join("|")].join("\u0001");
  if (force || sig !== left.sig) {
    left.sig = sig;
    left.tree.setRoots((S.all || []).map(function (w) {
      var linked = S.linkedWs.indexOf(w.name) >= 0;
      return { name: w.name + (w.name === S.ws ? "  (managing)" : ""), path: w.name,
               icon: w.name === S.ws ? "📂" : (linked ? "🔗" : "📁"),
               hasChildren: false, data: w };
    }));
  }
  var checked = S.ws ? [S.ws] : [];
  (S.all || []).forEach(function (w) { if (w.name !== S.ws && S.wsScope[w.name]) checked.push(w.name); });
  left.tree.setCheckedPaths(checked);
  if (S.ws) left.tree.setActive(S.ws);
  left.tree.refreshDecorations();
  var n = checked.length;
  left.foot.innerHTML =
    '<div class="wr-left-count">' + (n > 1 ? ("Asking across " + n + " workspaces") : "Asking one workspace") + '</div>'
    + (S.ws && scopeDiffersFromLinks()
      ? '<button class="wr-btn wr-mini" data-act="save-links" title="Write this selection as workspace links of “'
        + esc(S.ws) + '”, so every chat on it spans the same workspaces — here and in the Workspace app.">Save as links</button>'
      : "");
}
