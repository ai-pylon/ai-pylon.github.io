  // Prepare workspace tree inputs once per request; only the latest host builds.
  function _createWorkspaceTreePreparation({state, refreshSources, jget, vfsStatus,
    getGitlabLinks, build, now = Date.now, schedule = setTimeout, unschedule = clearTimeout}) {
    var generation = 0, pendingGitlab = null;
    function cancel() {
      generation++;
      if (pendingGitlab) pendingGitlab();
    }
    async function prepare(host) {
      cancel();
      var version = generation;
      function current() { return version === generation; }
      try { await refreshSources(); } catch (_) {} // Source badges are best-effort.
      if (!current()) return;
      if (state.selfFs === undefined) {
        var status;
        try { status = await vfsStatus(); } catch (_) {}
        if (!current()) return;
        var data = (status && status.j) || {};
        state.selfFs = data.self_fs || {enabled: false};
        if (data.self_endpoint && !state.selfEndpoint) {
          state.selfEndpoint = String(data.self_endpoint);
          state.selfHost = state.selfEndpoint.replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase();
        }
      }
      if (!(state._wsRegistry != null && state._wsRegistryAt && now() - state._wsRegistryAt < 30000)) {
        var response, failed = false;
        try { response = await jget("/v1/ws/workspace/registry"); } catch (_) { failed = true; }
        if (!current()) return;
        state._wsRegistry = response && response.j && response.j.ok ? response.j.workspaces || [] : null;
        if (!failed) state._wsRegistryAt = now();
      }
      try {
        var links = getGitlabLinks();
        if (links && !links.loaded()) {
          await new Promise(function (resolve) {
            var done = false, timer = null;
            function finish() {
              if (done) return;
              done = true;
              if (timer !== null) unschedule(timer);
              if (pendingGitlab === finish) pendingGitlab = null;
              resolve();
            }
            pendingGitlab = finish;
            try {
              links.refresh(finish);
              if (!done) timer = schedule(finish, 1500);
            } catch (_) { finish(); }
          });
        }
      } catch (_) {}
      if (current()) return build(host);
    }
    return {prepare: prepare, cancel: cancel};
  }
