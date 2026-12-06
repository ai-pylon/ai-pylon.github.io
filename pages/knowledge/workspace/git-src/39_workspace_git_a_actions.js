  function _gitDoCheckout(repoUrl, branch, create, opts) {
    opts = opts || {};
    var payload = { url: repoUrl };
    var label;
    if (opts.commit) {
      payload.commit = opts.commit;
      payload.detach = (opts.detach !== false);
      if (branch && create) { payload.branch = branch; payload.create = true; }
      label = (branch && create)
        ? ("creating " + branch + " at " + opts.commit)
        : ("checking out " + opts.commit);
    } else {
      payload.branch = branch;
      payload.create = !!create;
      label = (create ? "creating " : "checking out ") + branch;
    }
    status(label + "…");
    jpost("/v1/ws/git/checkout", payload).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        var where = j.detached ? ("detached @ " + (j.sha || "HEAD")) : (j.current || branch || "");
        status("🌿 now on " + where);
        // Refresh the trees so the switched working-tree content shows.
        refreshTrees();
      } else {
        status("checkout failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("checkout failed: " + (e && e.message)); });
  }

  // FETCH or PULL a repo. op = "fetch" | "pull". Fetch updates remote-tracking
  // refs (no working-tree change); pull is ff-only (a diverged branch errors
  // cleanly). On a successful pull, refresh the trees so switched content shows.
  function _gitFetchPull(repoUrl, op) {
    status((op === "pull" ? "pulling" : "fetching") + "…");
    return jpost("/v1/ws/git/" + op, { url: repoUrl }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        var msg = (j.message || "").split("\n").filter(Boolean).pop() || "done";
        if (op === "pull") {
          status("⬇ " + (j.current ? (j.current + ": ") : "") + msg);
          refreshTrees();
        } else {
          status("⟳ fetched: " + msg);
        }
      } else {
        status(op + " failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status(op + " failed: " + (e && e.message)); });
  }

  // Delete a LOCAL branch. force=true → git branch -D (danger-gated at the call
  // site). On success, refresh the Workspace/Endpoint trees + status.
  function _gitDeleteBranch(repoUrl, name, force, repoName) {
    if (!name) return;
    var ok = true;
    try {
      ok = window.confirm((force ? "FORCE-delete" : "Delete") + " local branch “" + name + "”?" +
        (force ? "\n(-D discards unmerged commits on this branch.)" : ""));
    } catch (e) { ok = true; }
    if (!ok) return;
    status("deleting " + name + "…");
    jpost("/v1/ws/git/branch-delete", { url: repoUrl, name: name, force: !!force }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        status("🗑 deleted " + name);
        try { gitBranchDialog(repoUrl, repoName); } catch (e) {}   // re-open refreshed
      } else {
        status("delete failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("delete failed: " + (e && e.message)); });
  }

  // Rename a local branch (prompts for the new name). Empty ``old`` would mean
  // the current branch, but here we always pass the clicked branch name.
  function _gitRenameBranch(repoUrl, oldName, repoName) {
    var nw = null;
    try { nw = window.prompt("Rename branch “" + oldName + "” to:", oldName); } catch (e) { nw = null; }
    nw = (nw || "").trim();
    if (!nw || nw === oldName) return;
    status("renaming " + oldName + " → " + nw + "…");
    jpost("/v1/ws/git/branch-rename", { url: repoUrl, old: oldName, new: nw }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        status("✎ renamed to " + nw);
        try { gitBranchDialog(repoUrl, repoName); } catch (e) {}
      } else {
        status("rename failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("rename failed: " + (e && e.message)); });
  }

  // Show a file's unified diff vs HEAD in a scrollable monospace dialog.
  // repoUrl = the file's directory vfs url; path = the bare filename.
