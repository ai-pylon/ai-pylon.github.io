// Teams interactions feature. Shared state and cross-feature actions are page-owned.
import { esc, localTs } from './helpers.js';

export function createInteractions({state, actions}) {
  // Keyboard navigation (TODO UX [P2]): j/k or ↑/↓ move a cursor row, Enter
  // opens its menu, x toggles select. Ignored while typing in an input.
  var _navI = -1;
  function navMove(delta) {
    var box = state.contentEl.querySelector("#tm-msgs");
    var rows = Array.prototype.slice.call(box.querySelectorAll(".tm-msg, .tm-sys"))
      .filter(function (r) { return !r.classList.contains("tm-dim"); });
    if (!rows.length) return;
    _navI = Math.max(0, Math.min(rows.length - 1, _navI + delta));
    rows.forEach(function (r) { r.classList.remove("tm-cursor"); });
    var cur = rows[_navI]; cur.classList.add("tm-cursor");
    cur.scrollIntoView({ block: "nearest" });
    return cur;
  }
  document.addEventListener("keydown", function (e) {
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (!state.curConv) return;
    if (e.key === "j" || e.key === "ArrowDown") { navMove(1); e.preventDefault(); }
    else if (e.key === "k" || e.key === "ArrowUp") { navMove(-1); e.preventDefault(); }
    else if (e.key === "x") {
      var box = state.contentEl.querySelector("#tm-msgs");
      var cur = box.querySelector(".tm-cursor");
      if (cur && cur.dataset.i != null) { if (!state.selectMode) actions.toggleSelect(); toggleOne(+cur.dataset.i); }
    } else if ((e.key === "Enter" || e.key === "ContextMenu") ) {
      var box2 = state.contentEl.querySelector("#tm-msgs");
      var cur2 = box2.querySelector(".tm-cursor");
      if (cur2 && cur2.dataset.i != null) { var i = +cur2.dataset.i;
        var rect = cur2.getBoundingClientRect();
        messageMenu({ preventDefault: function () {}, stopPropagation: function () {},
          clientX: rect.left + 40, clientY: rect.top + 16 }, state.curMessages[i], i); }
    }
  });

  // --- per-message context menu + deep link + copy -----------------------
  function deepLink(m) {
    var u = new URL(location.href);
    u.searchParams.set("c", state.curConv.id);
    if (m && m.id) u.searchParams.set("m", m.id); else u.searchParams.delete("m");
    return u.href;
  }

  function msgAsText(m) {
    var who = m.sender || "(unknown)";
    var ts = localTs(m.ts);
    var head = who + " · " + ts;
    var lines = [head];
    if (m.subject) lines.push("[" + m.subject + "]");
    if (m.reply && (m.reply.author || m.reply.preview))
      lines.push("↩ " + (m.reply.author || "") + ": " + (m.reply.preview || ""));
    lines.push(m.content || "");
    (m.files || []).forEach(function (f) { lines.push("📎 " + (f.name || "attachment") + (f.url ? " " + f.url : "")); });
    return lines.join("\n");
  }

  function msgAsQuote(m) {
    // A markdown-ish block good for sharing a specific message with context.
    var who = m.sender || "(unknown)";
    var ts = localTs(m.ts);
    return "> **" + who + "** · " + ts + "\n> " + (m.content || "").replace(/\n/g, "\n> ") +
           "\n>\n> " + deepLink(m);
  }

  async function copyText(text, label) {
    try {
      await AppUI.utils.core.copyText(text, {fallbackOnError: true});
      state.app.setStatus("Copied " + (label || "to clipboard"));
    } catch (e) {
      state.app.setStatus("Copy failed ? select the text manually");
    }
  }

  function messageMenu(ev, m, i) {
    var items = [
      { label: "🔗 Copy deep link", action: function () { copyText(deepLink(m), "deep link"); } },
      { label: "📋 Copy message text", action: function () { copyText(msgAsText(m), "message"); } },
      { label: "❝ Copy as quote (for sharing)", action: function () { copyText(msgAsQuote(m), "quote"); } },
      { label: "🔍 Details (raw data)…", action: function () { showDetails(m); } },
      { separator: true },
      { label: state.selected[i] ? "☑ Deselect" : "☐ Select this message",
        action: function () { toggleOne(i); } },
      { label: "Select mode " + (state.selectMode ? "off" : "on"),
        action: function () { actions.toggleSelect(); } },
    ];
    if (window.AppUIContextMenu && AppUIContextMenu.show) AppUIContextMenu.show(ev, items);
  }

  function showDetails(m) {
    var json = JSON.stringify(m, null, 2);
    var body = document.createElement("div");
    body.className = "tm-details";
    body.innerHTML =
      '<div class="tm-det-row"><b>id</b> <code>' + esc(m.id || "") + '</code> ' +
        '<button id="det-cid" class="tm-link">copy id</button></div>' +
      '<div class="tm-det-row"><b>deep link</b> <button id="det-link" class="tm-link">copy</button></div>' +
      '<pre class="tm-det-json">' + esc(json) + '</pre>';
    if (window.AppUIDialog && AppUIDialog.show) {
      var ov = AppUIDialog.show({ title: "Message details", body: body, width: "600px",
        buttons: [ { text: "Copy JSON", primary: true, action: function () { copyText(json, "raw JSON"); } },
                   { text: "Close" } ] });
      body.querySelector("#det-cid").addEventListener("click", function () { copyText(m.id || "", "id"); });
      body.querySelector("#det-link").addEventListener("click", function () { copyText(deepLink(m), "deep link"); });
    } else {
      state.app.setStatus("details: " + json.slice(0, 200));
    }
  }

  function toggleOne(i) {
    if (state.selected[i]) delete state.selected[i]; else state.selected[i] = true;
    var row = state.contentEl.querySelector('.tm-msg[data-i="' + i + '"]');
    if (row) { row.classList.toggle("sel", !!state.selected[i]);
      var cbx = row.querySelector(".tm-sel"); if (cbx) cbx.checked = !!state.selected[i]; }
    actions.renderBar();
  }

  var _drag = { on: false, mode: true };
  function wireRowInteractions(box) {
    box.querySelectorAll(".tm-m-menu").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        var i = +b.dataset.i; messageMenu(e, state.curMessages[i], i);
      });
    });
    box.querySelectorAll(".tm-msg, .tm-sys").forEach(function (row) {
      row.addEventListener("contextmenu", function (e) {
        var i = +row.dataset.i; if (isNaN(i)) return;
        messageMenu(e, state.curMessages[i], i);
      });
    });
    box.querySelectorAll(".tm-sel").forEach(function (c) {
      c.addEventListener("change", function () { toggleOne(+c.dataset.i); });
    });
    // Click a reply/quote block → scroll to + flash the referenced message
    // (best-effort: match by author + preview text among loaded messages;
    // TODO Rendering [P3]).
    box.querySelectorAll(".tm-m-reply[data-reply]").forEach(function (rep) {
      rep.style.cursor = "pointer";
      rep.addEventListener("click", function () {
        var who = (rep.querySelector(".tm-reply-who") || {}).textContent || "";
        who = who.replace(/^↩\s*/, "").trim();
        var txt = (rep.querySelector(".tm-reply-text") || {}).textContent || "";
        var hit = state.curMessages.find(function (m) {
          return (m.sender || "") === who && (m.content || "").indexOf(txt.slice(0, 24)) >= 0;
        });
        if (hit && hit.id) actions.highlightMessage(hit.id);
        else state.app.setStatus("Referenced message not loaded — try Load older.");
      });
    });
    // Drag-to-select (only in selection mode): mousedown on a row sets the
    // target state, dragging over rows applies it.
    box.querySelectorAll(".tm-msg").forEach(function (row) {
      row.addEventListener("mousedown", function (e) {
        if (!state.selectMode || e.button !== 0 || e.target.closest(".tm-m-menu, a, img, input")) return;
        var i = +row.dataset.i;
        _drag.on = true; _drag.mode = !state.selected[i];   // paint to the opposite of current
        applyDrag(i);
        e.preventDefault();   // avoid text selection while drag-selecting
      });
      row.addEventListener("mouseenter", function () {
        if (_drag.on) applyDrag(+row.dataset.i);
      });
    });
  }

  function applyDrag(i) {
    var want = _drag.mode;
    if ((!!state.selected[i]) === want) return;
    if (want) state.selected[i] = true; else delete state.selected[i];
    var row = state.contentEl.querySelector('.tm-msg[data-i="' + i + '"]');
    if (row) { row.classList.toggle("sel", want);
      var cbx = row.querySelector(".tm-sel"); if (cbx) cbx.checked = want; }
    actions.renderBar();
  }

  // End drag-select anywhere the mouse is released.
  window.addEventListener("mouseup", function () { _drag.on = false; });
  return { deepLink, msgAsText, copyText, wireRowInteractions };
}
