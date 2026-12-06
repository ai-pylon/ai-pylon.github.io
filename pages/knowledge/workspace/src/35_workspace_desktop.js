  // Desktop-only tree actions: reveal, cloud hydration/fallback and open.
  function _appendDesktopTreeActions({ items, isSelfFs, kind, node, abs, jpost, status }) {
    // SELF-HOST desktop actions (reveal / run / cloud) — self-FS nodes only.
    if (isSelfFs) {
      items.push({ label: "🗔 Open in File Explorer", action: function () {
        jpost("/v1/vfs/reveal", { url: abs }).then(function (r) {
          status(r && r.j && r.j.ok ? "revealed in File Explorer" : "could not reveal: " + ((r.j && r.j.error) || r.status));
        }).catch(function (e) { status("reveal failed: " + e.message); });
      } });
      if (kind === "file" && node && node.data && node.data.cloud) {
        items.push({ label: "⬇ Download (force) then Run", action: function () {
          var _dl = function (dlUrl, triedAlt) {
            status("downloading " + ((node && node.name) || "file") + " from the cloud…");
            var _poll = function () {
              jpost("/v1/vfs/hydrate-status", { url: dlUrl }).then(function (s) {
                var st = (s && s.j) || {};
                if (st.state === "running") { status("downloading… " + (st.total ? Math.round(100 * (st.bytes || 0) / st.total) : 0) + "%"); setTimeout(_poll, 1000); }
                else if (st.state === "done") { status("downloaded — opening…"); jpost("/v1/vfs/run", { url: dlUrl }); try { if (node.data) node.data.cloud = false; } catch (e) {} }
                else if (st.state === "error") { if (st.alt_url && !triedAlt) { status("this copy can't download — trying your OneDrive copy…"); _dl(st.alt_url, true); } else { status("download failed: " + (st.error || "unknown")); } }
                else { status("download: " + (st.state || "idle")); }
              }).catch(function (e) { status("status failed: " + e.message); });
            };
            jpost("/v1/vfs/hydrate", { url: dlUrl }).then(function (r) {
              var j = (r && r.j) || {};
              if (j.state === "no_provider") { if (j.alt_url && !triedAlt) { status("this copy can't download — trying your OneDrive copy…"); _dl(j.alt_url, true); } else { status("can't download: " + (j.error || "no cloud provider for this path")); } }
              else if (j.state === "done" || j.already_local) { status("already downloaded — opening…"); jpost("/v1/vfs/run", { url: dlUrl }); }
              else if (j.ok) { _poll(); }
              else { status("download failed: " + (j.error || r.status)); }
            }).catch(function (e) { status("download failed: " + e.message); });
          };
          _dl(abs, false);
        } });
        items.push({ label: "☁ Open in OneDrive (web)", action: function () {
          jpost("/v1/vfs/open-cloud", { url: abs }).then(function (r) {
            status(r && r.j && r.j.ok ? "opening in OneDrive web…" : "could not open in OneDrive: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("open failed: " + e.message); });
        } });
      } else if (kind === "file") {
        items.push({ label: "▶ Run (open with default app)", action: function () {
          jpost("/v1/vfs/run", { url: abs }).then(function (r) {
            status(r && r.j && r.j.ok ? "opened with the default app" : "could not open: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("open failed: " + e.message); });
        } });
      }
    }
  }
