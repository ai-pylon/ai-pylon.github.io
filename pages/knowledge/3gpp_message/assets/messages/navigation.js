// ----------------------------------------------------- deeplink routing ---
// ---------------------------------------------------- deeplink (AppUI) ---
// Uses AppUI's QUERY-param router (app.getRoute/setRoute) with SHORT ALIASES —
// the same mechanism the shared file-explorer uses for deep-linkable, refresh-
// surviving tree selection. One path-shaped param per view carries the whole
// tree path, so the URL IS the tree state:
//   ?nrm=28.541/GNBDUFunction/RRMPolicyRatio   (spec / containment path)
//   ?ie=38.413/9.2.1.1                         (spec / clause section)
//   ?ie=38.331/@RRCSetup                       (spec / @ASN.1-name)
// setRoute writes the alias (replace:true, silent — we drive the view directly);
// applyRoute reads it on load + popstate (wired via AppUIRouter's own listeners).
var _app = null;
var _applyingRoute = false;
var _router = null;         // dedicated AppUIRouter for the query-param deep link

function _ensureRouter() {
  if (_router || typeof AppUIRouter === "undefined" || !AppUIRouter.create) return _router;
  // short aliases so the address bar shows ?nrm= / ?ie=, not ?appui.<id>.nrm=
  try { if (AppUIRouter.alias) { AppUIRouter.alias(APP_ID, "nrm", "nrm"); AppUIRouter.alias(APP_ID, "ie", "ie"); } } catch (_e) {}
  _router = AppUIRouter.create(APP_ID, function () { applyRoute(); });
  return _router;
}

function setDeeplink(kind, spec, key, byName) {
  if (_applyingRoute) return;
  var r = _ensureRouter(); if (!r) return;
  // write ONE param for the active view, clear the other so the URL is unambiguous.
  if (kind === "nrm") {
    r.set("ie", "", { replace: true, silent: true });
    r.set("nrm", spec + "/" + key, { replace: true, silent: true });
  } else {
    r.set("nrm", "", { replace: true, silent: true });
    r.set("ie", spec + "/" + (byName ? "@" + key : key), { replace: true, silent: true });
  }
}

function deeplinkUrl() { return location.href; }

// Switch the LEFT sidebar to the NRM tab. AppUI ships two implementations with
// different tab-activation APIs (TODO #2): the shim exposes app.activateLeftTab,
// the modern shell exposes app.activateSidebarTab('left', id) and app.sidebars.
// activate('left', id). Call whichever exists so a ?nrm= deep link actually
// reveals the NRM tree instead of silently no-opping.
function activateNrmTab() {
  if (!_app) return;
  try {
    if (typeof _app.activateSidebarTab === "function") { _app.activateSidebarTab("left", "nrm"); return; }
    if (_app.sidebars && typeof _app.sidebars.activate === "function") { _app.sidebars.activate("left", "nrm"); return; }
    if (typeof _app.activateLeftTab === "function") { _app.activateLeftTab("nrm"); return; }
  } catch (_e) {}
}

async function applyRoute() {
  var r = _ensureRouter(); if (!r) return;
  var nrm = r.get("nrm");
  var ie_ = r.get("ie");
  if (!nrm && !ie_) return;
  _applyingRoute = true;
  try {
    if (nrm) {
      // nrm = "<spec>/<containment path>", e.g. 28.541/GNBDUFunction/RRMPolicyRatio
      var np = String(nrm).split("/");
      var nspec = np.shift();
      var iocpath = np.join("/");
      var leaf = np.length ? np[np.length - 1] : "";
      activateNrmTab();
      if (nspec && leaf) {
        revealNrm(nspec, iocpath);                 // auto-expand + highlight + scroll the tree
        await showIoc(nspec, leaf, null, iocpath);  // open the detail
      }
    } else if (ie_) {
      // ie = "<spec>/<section>" or "<spec>/@<asn1 name>"
      var ip = String(ie_).split("/");
      var ispec = ip.shift();
      var rest = ip.join("/");
      var sel = _els.content && _els.content.querySelector("#ie-spec");
      if (sel) sel.value = ispec;
      if (ie) {
        if (rest.charAt(0) === "@" && ie.openByName) await ie.openByName(ispec, rest.slice(1));
        else if (rest && ie.openSection) await ie.openSection(ispec, rest, true);
      }
    }
  } finally {
    _applyingRoute = false;
  }
}

