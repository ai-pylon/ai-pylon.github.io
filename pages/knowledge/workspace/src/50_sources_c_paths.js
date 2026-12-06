  function _remotePathPickerDialog(sshHost, startPath, cb) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open)) || typeof _remotePathPicker !== "function") {
      var v = window.prompt("Absolute path on " + sshHost, startPath || "/"); if (v != null) cb(String(v).trim()); return;
    }
    var body = document.createElement("div");
    var holder = document.createElement("div"); body.appendChild(holder);
    var _pick = null;
    try { _pick = _remotePathPicker(holder, sshHost, startPath || undefined); } catch (e) { holder.innerHTML = '<div class="ws-hint">(folder browser unavailable — type a path)</div>'; }
    var _fn = window.AppUIDialog.show || AppUIDialog.open;
    _fn.call(AppUIDialog, {
      title: "Select a folder on " + (sshHost || "the host"), width: "560px", body: body,
      onClose: function () { if (_pick && _pick.destroy) _pick.destroy(); },
      buttons: [
        { text: "Use this folder", action: function () { if (_pick) { try { cb(_pick.get()); } catch (e) {} } } },
        { text: "Cancel" }
      ]
    });
  }

  // SUB-DIALOG: browse ANY saved SSH host's folders over the CONNECTION app's
  // SFTP (connection.list), so a host that isn't the currently-connected
  // workspace host can still be browsed (it connects on demand). Mirrors the
  // "New workspace" folder-picker UX: a path input + a lazy, expandable tree,
  // each level fetched with one shallow SFTP listing. Returns via ``cb(path)``.
  function _connPathPickerDialog(sshHost, startPath, cb) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) {
      var v = window.prompt("Absolute path on " + sshHost, startPath || "/"); if (v != null) cb(String(v).trim()); return;
    }
    var body = document.createElement("div");
    var holder = document.createElement("div"); body.appendChild(holder);
    var _pick = _connPathPicker(holder, sshHost, startPath || "/");
    var _fn = window.AppUIDialog.show || AppUIDialog.open;
    _fn.call(AppUIDialog, {
      title: "Select a folder on " + (sshHost || "the host"), width: "560px", body: body,
      onClose: function () { _pick.destroy(); },
      buttons: [
        { text: "Use this folder", action: function () { if (_pick) { try { cb(_pick.get()); } catch (e) {} } } },
        { text: "Cancel" }
      ]
    });
  }

  // A lazy remote folder TREE backed by connection.list (SFTP). Each directory
  // expands on click with a single shallow listing. A path <input> lets the user
  // type/paste an absolute path (used directly, and as a new browse root). The
  // chosen folder is shown and returned by get(). ``sshHost`` may be a saved
  // alias or an FQDN — connection.list resolves aliases and connects on demand.
  function _connPathPicker(holder, sshHost, startPath) {
    return AppUIFolderPicker.create({container: holder, startPath: startPath, sourceLabel: sshHost,
      listDirectories: function (path) {
        return fetch("/v1/apps/platform/auth_ssh/list", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({host: sshHost, path: path})
        }).then(function (response) { return response.json(); }).then(function (result) {
          if (!result || result.ok === false) throw new Error((result && result.error) || "list failed");
          return (result.entries || []).filter(function (entry) {
            return entry.is_dir && String(entry.name).charAt(0) !== ".";
          }).map(function (entry) { return entry.name; });
        });
      }
    });
  }

  // ⬇ DOWNLOAD A FILE — pick a source that fetches + caches a single file into
  // the workspace. FPT / Mimer / PLM-WS / Gerrit-change / Jenkins go through the
  // Code & Trackers dialog (codeServicePicker, preselected); document store / HTTP /
  // Wiki go through addSourceDialog(kind). SharePoint/Glean/etc. via the SSO
  // picker.
