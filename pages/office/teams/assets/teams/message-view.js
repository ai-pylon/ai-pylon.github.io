// Teams message presentation. Loading and paging remain in messages.js.
import { esc, localTs } from './helpers.js';

export function createMessageView({state, actions, fetchMore, toggleGallery}) {
  function renderBar() {
    var bar = state.contentEl.querySelector("#tm-bar");
    if (!state.curConv) { bar.innerHTML = ""; return; }
    var nsel = Object.keys(state.selected).length;
    var copySel = (state.selectMode && nsel) ?
      '<button id="b-copysel" class="on">Copy ' + nsel + ' selected</button>' +
      '<button id="b-expsel">Export ' + nsel + ' selected…</button>' : '';
    bar.innerHTML =
      '<span class="tm-bar-title">' + esc(state.curConv.topic || state.curConv.last_sender || "(chat)") + '</span>' +
      '<span class="tm-bar-sp"></span>' +
      '<input id="b-find" class="tm-find" placeholder="Find in chat…" spellcheck="false">' +
      '<button id="b-select" class="' + (state.selectMode ? "on" : "") + '">' + (state.selectMode ? "Selecting (" + nsel + ")" : "Select") + '</button>' +
      copySel +
      '<button id="b-more">Load older</button>' +
      '<button id="b-gallery">Gallery</button>' +
      '<button id="b-expfile">Export file</button>' +
      '<button id="b-dumpall" title="Fetch the whole history back to the first message and download it as one file">Dump all</button>' +
      '<button id="b-expvfs">Export → workspace</button>';
    bar.querySelector("#b-select").addEventListener("click", toggleSelect);
    bar.querySelector("#b-more").addEventListener("click", fetchMore);
    bar.querySelector("#b-gallery").addEventListener("click", toggleGallery);
    bar.querySelector("#b-expfile").addEventListener("click", actions.exportFile);
    bar.querySelector("#b-expvfs").addEventListener("click", actions.exportVfs);
    bar.querySelector("#b-dumpall").addEventListener("click", function () { actions.dumpAll(); });
    var cs = bar.querySelector("#b-copysel"); if (cs) cs.addEventListener("click", copySelected);
    var es = bar.querySelector("#b-expsel"); if (es) es.addEventListener("click", function () { actions.exportVfs(true); });
    var find = bar.querySelector("#b-find");
    if (find) { find.value = state.msgFilter;
      find.addEventListener("input", function () { state.msgFilter = this.value.toLowerCase(); applyFind(); }); }
  }

  function copySelected() {
    var idx = Object.keys(state.selected).map(Number).sort(function (a, b) { return a - b; });
    if (!idx.length) { state.app.setStatus("Nothing selected."); return; }
    var header = "From Teams · " + (state.curConv.topic || state.curConv.last_sender || "chat") + "\n" +
                 actions.deepLink(null) + "\n\n";
    var body = idx.map(function (i) { return actions.msgAsText(state.curMessages[i]); }).join("\n\n");
    actions.copyText(header + body, idx.length + " messages");
  }

  function isAtBottom() {
    var box = state.contentEl.querySelector("#tm-msgs");
    if (!box) return true;
    return (box.scrollHeight - box.scrollTop - box.clientHeight) < 80;
  }

  function setFetching(on) {
    var bar = state.contentEl.querySelector("#tm-bar");
    if (!bar) return;
    var ind = bar.querySelector("#tm-fetching");
    if (on && !ind) {
      ind = document.createElement("span"); ind.id = "tm-fetching"; ind.className = "tm-fetching";
      ind.innerHTML = '<span class="tm-spin"></span> fetching…';
      var title = bar.querySelector(".tm-bar-title");
      if (title && title.nextSibling) bar.insertBefore(ind, title.nextSibling); else bar.appendChild(ind);
    } else if (!on && ind) { ind.remove(); }
  }

  function highlightMessage(mid) {
    var row = state.contentEl.querySelector('[data-mid="' + (window.CSS && CSS.escape ? CSS.escape(mid) : mid) + '"]');
    if (!row) return false;
    row.scrollIntoView({ block: "center" });
    row.classList.add("tm-flash");
    setTimeout(function () { row.classList.remove("tm-flash"); }, 2500);
    return true;
  }

  function scrollToBottom() {
    var box = state.contentEl.querySelector("#tm-msgs");
    if (box) box.scrollTop = box.scrollHeight;
  }

  function renderMsgs() {
    var box = state.contentEl.querySelector("#tm-msgs");
    box.classList.toggle("selecting", state.selectMode);
    box.innerHTML = "";
    // "Load older" affordance at the TOP (older history loads above).
    var older = document.createElement("button");
    older.className = "tm-older"; older.id = "tm-older";
    older.textContent = state.backwardLink ? "↑ Load older messages" : "— beginning of loaded history —";
    older.disabled = !state.backwardLink;
    older.addEventListener("click", fetchMore);
    box.appendChild(older);
    if (!state.curMessages.length) {
      var e = document.createElement("div"); e.className = "tm-empty"; e.textContent = "No messages.";
      box.appendChild(e); return;
    }
    state.curMessages.forEach(function (m, i) {
      if (m.kind !== "text") {
        var sys = document.createElement("div"); sys.className = "tm-sys"; sys.dataset.i = i;
        if (m.id) sys.dataset.mid = m.id;
        sys.innerHTML = esc(m.content || "") + ' <span class="tm-sys-ts">' + esc(localTs(m.ts)) + '</span>' +
          actions.attachHtml(m.files);
        box.appendChild(sys); return;
      }
      var row = document.createElement("div"); row.className = "tm-msg"; row.dataset.i = i;
      if (m.id) row.dataset.mid = m.id;
      if (state.selected[i]) row.classList.add("sel");
      var cb = state.selectMode ? '<input type="checkbox" class="tm-sel" data-i="' + i + '"' + (state.selected[i]?" checked":"") + '>' : '';
      var subj = m.subject ? '<div class="tm-m-subject">' + esc(m.subject) + '</div>' : '';
      var reply = (m.reply && (m.reply.author || m.reply.preview))
        ? '<div class="tm-m-reply" data-reply="1"><span class="tm-reply-who">↩ ' + esc(m.reply.author || "") + '</span>' +
          '<span class="tm-reply-text">' + esc(m.reply.preview || "") + '</span></div>' : '';
      var flags = (m.edited ? '<span class="tm-m-flag">edited</span>' : '') +
                  (m.deleted ? '<span class="tm-m-flag del">deleted</span>' : '');
      var reactions = (m.reactions && m.reactions.length)
        ? '<div class="tm-m-rx">' + m.reactions.map(function (rx) {
            return '<span class="tm-rx" title="' + esc(rx.key) + '">' + esc(rx.glyph) +
                   (rx.count > 1 ? ' ' + rx.count : '') + '</span>'; }).join("") + '</div>' : '';
      // Body: prefer the server's SANITIZED HTML (keeps formatting + inline
      // images). Fall back to escaped plain text + separate image strip.
      var body = m.deleted
        ? '<div class="tm-m-body tm-deleted"><i>This message was deleted.</i></div>'
        : m.html
        ? '<div class="tm-m-body tm-rich">' + m.html + '</div>'
        : '<div class="tm-m-body">' + esc(m.content || "") + '</div>' + actions.imagesHtml(m.images);
      row.innerHTML = '<div class="tm-m-head">' + cb +
        '<span class="tm-m-sender">' + esc(m.sender || "(unknown)") + '</span>' +
        '<span class="tm-m-ts">' + esc(localTs(m.ts)) + '</span>' + flags +
        '<button class="tm-m-menu" title="Message actions" data-i="' + i + '">⋯</button></div>' +
        subj + reply + body + reactions + actions.attachHtml(m.files);
      box.appendChild(row);
    });
    actions.wireRowInteractions(box);
    actions.resolveImages(box);
    applyFind();
    actions.renderRight();
  }

  function applyFind() {
    var box = state.contentEl && state.contentEl.querySelector("#tm-msgs");
    if (!box) return;
    var q = state.msgFilter;
    var rows = box.querySelectorAll(".tm-msg, .tm-sys");
    var n = 0;
    rows.forEach(function (row) {
      if (!q) { row.classList.remove("tm-dim", "tm-hit"); return; }
      var i = +row.dataset.i; var m = state.curMessages[i] || {};
      var hay = ((m.content || "") + " " + (m.sender || "") + " " + (m.subject || "")).toLowerCase();
      var hit = hay.indexOf(q) >= 0;
      row.classList.toggle("tm-dim", !hit);
      row.classList.toggle("tm-hit", hit);
      if (hit) n++;
    });
    if (q) state.app.setStatus(n + " match(es) for “" + state.msgFilter + "”");
  }

  function toggleSelect() {
    state.selectMode = !state.selectMode; if (!state.selectMode) state.selected = {};
    var box = state.contentEl.querySelector("#tm-msgs");
    if (box) box.classList.toggle("selecting", state.selectMode);
    renderBar(); renderMsgs();
  }
  return { renderBar, copySelected, isAtBottom, setFetching, highlightMessage, scrollToBottom, renderMsgs, applyFind, toggleSelect };
}
