  // ===== PURPOSE-GROUPED SOURCE PICKERS =====================================
  // Two entry points that replace the flat row of per-source buttons, grouped by
  // INTENT: "⬇ Download a file" (fetch+cache a single file) vs "📁 Mount a
  // location" (browse a remote repo as a virtual folder). Each lists its options
  // and routes to the existing dialogs/actions — no behavior removed.

  // A small reusable chooser: renders a vertical list of {icon,label,desc,onPick}
  // rows into an AppUI dialog; clicking a row closes the dialog and runs onPick.
  function _choicePicker(title, subtitle, options) {
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    _dlgOpen({
      title: title, width: 460,
      render: function (body, dlg) {
        var html = subtitle ? ('<div class="ws-hint" style="margin-bottom:10px">' + subtitle + "</div>") : "";
        options.forEach(function (o, i) {
          var dis = o.disabled ? ";opacity:.5;cursor:not-allowed" : ";cursor:pointer";
          html += '<div class="cp-opt" data-i="' + i + '" style="display:flex;gap:10px;align-items:flex-start;' +
            'padding:9px 11px;border:1px solid var(--border,#3f4147);border-radius:7px;margin-bottom:6px' + dis + '">' +
            '<span style="font-size:19px;line-height:1.2;flex:0 0 auto">' + esc(o.icon || "•") + "</span>" +
            '<span style="min-width:0"><span style="font-weight:600;font-size:13px">' + esc(o.label) +
            (o.badge ? ' <span style="font-size:10px;font-weight:500;color:var(--text-muted,#9aa0a6);border:1px solid var(--border,#3f4147);border-radius:8px;padding:0 6px;margin-left:4px">' + esc(o.badge) + "</span>" : "") +
            '</span><br><span style="font-size:11px;color:var(--text-muted,#9aa0a6)">' + esc(o.desc || "") + "</span></span></div>";
        });
        body.innerHTML = html;
        [].forEach.call(body.querySelectorAll(".cp-opt"), function (el) {
          var o = options[+el.getAttribute("data-i")];
          if (o.disabled) return;
          el.onmouseenter = function () { el.style.background = "var(--bg-hover,#2a2c31)"; };
          el.onmouseleave = function () { el.style.background = ""; };
          el.onclick = function () {
            // Transfer ownership to the next dialog before this one closes.
            if (state._menuTarget) state._menuTarget = Object.assign({}, state._menuTarget);
            try { dlg.close(); } catch (e) {}
            // Defer onPick to the NEXT tick so the picker dialog finishes
            // tearing down its overlay BEFORE the action opens the next dialog
            // (e.g. SSH endpoint → signInDialog). Opening a new AppUIDialog in
            // the same tick as close() raced the single-dialog teardown, so the
            // connect dialog never appeared ("SSH connect not working"). The
            // try/catch no longer silently swallows a thrown onPick either.
            setTimeout(function () {
              try { o.onPick(); }
              catch (e) { state._menuTarget = null; try { status("couldn't open: " + (e && e.message || e)); } catch (x) {} }
            }, 0);
          };
        });
      },
      actions: [{ label: "Cancel" }]
    });
  }

  // 🔗 MOUNT — a dedicated dialog for LINKING a location into the tree. A mount
  // is a LINK (not a copy); its target can be a plain FOLDER/FILE or another
  // WORKSPACE (nested workspaces). The backend PROBES the target (/v1/ws/mount/
  // probe) to detect which, and the dialog routes accordingly:
  //   • workspace (has .pylon-ws/.kiro) → ADOPT as a nested workspace
  //     (/v1/ws/workspace/add with the active workspace as parent) → its OWN
  //     named root in the Workspace tree;
  //   • folder/file → create a same-host symlink (/v1/ws/add-source kind 'path')
  //     into the chosen workspace folder → a 🔗 entry inside that folder.
  // The user can override the detected routing (adopt ↔ link) via a checkbox.
