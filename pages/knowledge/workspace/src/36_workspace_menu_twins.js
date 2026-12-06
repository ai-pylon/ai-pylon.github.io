  // Twin actions of the tree context menu (WORKSPACE_TREE_TODO #11 / #12). Both write through the workspace ops
  // twin_preview / twin_group (framework.pylontree_io.record_metadata / record_group) and then re-list the folder.
  //   Preview with ...        a group's row: pick WHICH member opens on click (metadata.preview)
  //   Group these as twins    a plain file that has same-stem files but no index entry yet: record a twin group
  function _twinOp(op, body) {
    return fetch("/v1/apps/knowledge/workspace/workspace." + op, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ confirm: true }, body || {})) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) { return j || {}; });
  }
  // the file names a "Preview with ..." choice offers: the group's original + its members + recorded twins
  function _twinChoices(node, entry) {
    var names = [], seen = Object.create(null);
    function add(n) { if (n && typeof n === "string" && !seen[n]) { seen[n] = 1; names.push(n); } }
    var g = (node && node.data && node.data.pylonGroup) || {};
    add(g.original || (node && node.name));
    (g.members || []).forEach(add);
    ((node && node.data && node.data.derivedGroup) || []).forEach(function (m) {   // members loaded from a compact marker
      if (m && m.name && !/\(original\)\s*$/.test(m.name)) add(m.name);
    });
    Object.keys((entry && entry.twins) || {}).forEach(add);
    return names;
  }
  function _twinPreviewDialog(node, abs, deps) {
    var url = deps.sshUrl(abs);
    Promise.resolve(deps.twinInfo ? deps.twinInfo(node) : null).catch(function () { return null; }).then(function (entry) {
      var names = _twinChoices(node, entry);
      var current = null;
      try { current = _twinPreviewMember(entry, node.data.pylonGroup); } catch (e) {}
      var body = document.createElement("div");
      body.style.cssText = "display:flex;flex-direction:column;gap:6px;min-width:260px";
      var rows = [{ value: "", label: "Default (the rendered view, else the original)" }]
        .concat(names.map(function (n) {
          var role = entry && entry.twins && entry.twins[n] && entry.twins[n].role;
          return { value: n, label: n + (role ? "  \u00B7 " + role : "") };
        }));
      var explicit = (entry && entry.preview) || "";
      rows.forEach(function (r) {
        var lab = document.createElement("label");
        lab.style.cssText = "display:flex;gap:6px;align-items:center;cursor:pointer";
        var inp = document.createElement("input");
        inp.type = "radio"; inp.name = "twin-preview"; inp.value = r.value; inp.checked = (r.value === explicit);
        var span = document.createElement("span"); span.textContent = r.label;
        lab.appendChild(inp); lab.appendChild(span); body.appendChild(lab);
      });
      var hint = document.createElement("div");
      hint.style.cssText = "font-size:11px;color:var(--text-muted,#64748b)";
      hint.textContent = "Opens now: " + (current || "the original") + ". Saved in the folder's .metadata.pylon.json.";
      body.appendChild(hint);
      var apply = function () {
        var sel = body.querySelector("input[name=twin-preview]:checked");
        var member = sel ? sel.value : "";
        _twinOp("twin_preview", { url: url, member: member }).then(function (j) {
          deps.status(j.ok ? ("preview member: " + (member || "default")) : ("preview choice failed: " + (j._error || j.error || "?")));
          if (j.ok) { try { _dropTwinMetadataReads(); } catch (e) {} deps.refreshFolder(node); }
        }).catch(function (e) { deps.status("preview choice failed: " + (e && e.message)); });
      };
      if (window.AppUIDialog && AppUIDialog.show) {
        AppUIDialog.show({ title: "Preview with ...", body: body,
          buttons: [{ text: "Cancel" }, { text: "Use", primary: true, action: apply }] });
      } else { apply(); }
    });
  }
  function _twinGroupAction(node, abs, deps) {
    var url = deps.sshUrl(abs);
    _twinOp("twin_group", { url: url }).then(function (j) {
      deps.status(j.ok ? ("grouped " + ((j.members || []).length + 1) + " files as twins of " + j.original)
                       : ("group as twins failed: " + (j._error || j.error || "?")));
      if (j.ok) { try { _dropListingCaches(); } catch (e) {} deps.refreshFolder(node); }
    }).catch(function (e) { deps.status("group as twins failed: " + (e && e.message)); });
  }
  // items: the menu array; deps: { sshUrl, status, twinInfo?, refreshFolder(node) }
  // true when another SHOWN row of the same folder shares this file's stem (rec.mp4 + rec.vtt) - the only case a
  // twin group makes sense, so the menu item is not offered on every file
  function _hasStemSiblings(node) {
    try {
      var p = String(node.path || ""), i = p.lastIndexOf("/");
      var parent = i >= 0 ? p.slice(0, i + 1) : "", nm = String(node.name || p.slice(i + 1));
      var stem = nm.slice(0, nm.lastIndexOf("."));
      if (!stem) return false;
      var rows = document.querySelectorAll(".tree-row[data-path]");
      for (var k = 0; k < rows.length; k++) {
        var rp = rows[k].getAttribute("data-path") || "";
        if (rp === p || rp.indexOf(parent) !== 0) continue;
        var rest = rp.slice(parent.length);
        if (rest.indexOf("/") < 0 && rest.indexOf(stem + ".") === 0) return true;
      }
    } catch (e) {}
    return false;
  }
  function _appendTwinTreeActions(items, node, kind, abs, deps) {
    try {
      if (kind !== "file" || !node || !node.data || !abs || typeof deps.refreshFolder !== "function") return;
      var d = node.data;
      if (d.link || d.mount || d.ref || d.refKind || d.derivedTwin) return;
      if (d.twinMeta && d.pylonGroup) {
        items.push({ label: "Preview with ...", action: function () { _twinPreviewDialog(node, abs, deps); } });
      } else if (/\.[^.]+$/.test(String(node.name || "")) && _hasStemSiblings(node)) {
        items.push({ label: "Group these as twins", action: function () { _twinGroupAction(node, abs, deps); } });
      }
    } catch (e) {}
  }
