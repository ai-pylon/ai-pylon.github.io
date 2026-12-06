  // Shared byte-size formatter for this partial's preview/sync dialogs (#16: was
  // defined identically inside two dialog builders below).
  function fmtSize(n) { n = n || 0; return n < 1024 ? n + " B" : (n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB"); }

  function _maintenanceReady(dlg, ready) {
    var root = dlg && (dlg.el || dlg);
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("button").forEach(function (button) {
      if (/^(back up now|restore now|sync now)$/i.test(button.textContent.trim())) {
        button.disabled = !ready;
      }
    });
  }

