// OneNote — AppUI page. Served at /apps/office/onenote/.
// Left: notebooks → sections tree. Content: pages in the picked section (or
// recent), click a page to read its text. API dispatch at /v1/apps/<app_id>/<op>.
var APP = "office/onenote";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

async function callOp(op, body) {
  try {
    var r = await fetch("/v1/apps/" + APP + "/" + op, {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify(body || {}) });
    var data = await r.json();
    if (!r.ok && !data.error) data.error = "HTTP " + r.status;
    return data;
  } catch (e) { return { error: String(e) }; }
}

window.AppUIReady.then(function () {
  var leftEl = null, contentEl = null, app = null;
  var notebooks = [], sections = [], curSection = null;

  app = AppUI.createApp({
    id: "office-onenote", title: "OneNote",
    menu: { View: [ { id: "reload", label: "Reload notebooks" }, { id: "recent", label: "Recent pages" } ] },
    onAction: function (_m, id) {
      if (id === "reload") loadTree();
      else if (id === "recent") showPages(null, "Recent pages");
    },
    leftSidebar: { width: 280, render: function (el) { leftEl = el; renderLeft(); } },
    content: { render: function (el) { contentEl = el; el.classList.add("on-content");
      el.innerHTML = '<div class="on-hint">Pick a section on the left, or View ▸ Recent pages.</div>';
    } },
    statusbar: {},
  });

  // ---- left: notebooks -> sections -------------------------------------
  function renderLeft() {
    if (!leftEl) return;
    leftEl.innerHTML =
      '<div class="on-h">Notebooks <button id="on-refresh" class="on-refresh" title="Reload">↻</button></div>' +
      '<input id="on-search" class="on-search" placeholder="filter sections…" spellcheck="false">' +
      '<div class="on-tree" id="on-tree"><div class="on-empty">loading…</div></div>';
    leftEl.querySelector("#on-refresh").addEventListener("click", function () { loadTree(); });
    leftEl.querySelector("#on-search").addEventListener("input", renderTree);
    renderTree();
  }

  function renderTree() {
    var box = leftEl && leftEl.querySelector("#on-tree");
    if (!box) return;
    if (!sections.length) { box.innerHTML = '<div class="on-empty">no sections</div>'; return; }
    var f = (leftEl.querySelector("#on-search").value || "").trim().toLowerCase();
    // group sections by notebook
    var byNb = {}, order = [];
    sections.forEach(function (s) {
      if (f && s.name.toLowerCase().indexOf(f) < 0 && (s.notebook||"").toLowerCase().indexOf(f) < 0) return;
      var k = s.notebook || "(notebook)";
      if (!(k in byNb)) { byNb[k] = []; order.push(k); }
      byNb[k].push(s);
    });
    box.innerHTML = order.map(function (nb) {
      return '<div class="on-nb">' + esc(nb) + '</div>' +
        byNb[nb].map(function (s) {
          var active = curSection && s.id === curSection.id;
          return '<button class="on-sec' + (active ? " active" : "") + '" data-id="' + esc(s.id) + '" title="' + esc(s.name) + '">' +
            esc(s.name) + '</button>';
        }).join("");
    }).join("") || '<div class="on-empty">no match</div>';
    box.querySelectorAll(".on-sec").forEach(function (b) {
      b.addEventListener("click", function () {
        curSection = sections.filter(function (s) { return s.id === b.dataset.id; })[0] || null;
        renderTree();
        if (curSection) showPages(curSection.id, curSection.notebook + " ▸ " + curSection.name);
      });
    });
  }

  async function loadTree() {
    app.setStatus("Loading notebooks…");
    var nb = await callOp("notebooks", {});
    if (nb.error) { app.setStatus("Notebooks: " + nb.error); setEmpty(nb.error); showError(nb); return; }
    notebooks = nb.notebooks || [];
    var sc = await callOp("sections", {});
    sections = (sc && sc.sections) || [];
    app.setStatus(notebooks.length + " notebook(s), " + sections.length + " section(s)" +
                  (nb.source ? " · via " + nb.source : ""));
    if (!notebooks.length && !sections.length) {
      contentEl.innerHTML = '<div class="on-hint">No OneNote notebooks found for the signed-in account.</div>';
    }
    renderTree();
  }

  // Actionable error in the CONTENT area — a 401/auth means "no graph token in
  // the managed browser", so tell the user exactly how to fix it rather than
  // just echoing an HTTP code.
  function showError(r) {
    var msg = (r && r.error) || "Could not load OneNote.";
    var isAuth = /401|403|sign in|token/i.test(msg);
    var body;
    if (isAuth) {
      body = '<div class="on-err-card">' +
        '<div class="on-err-h">OneNote needs a Microsoft sign-in</div>' +
        '<p>No Microsoft Graph token is available in the managed browser, so your ' +
        'notebooks can\u2019t be fetched yet.</p>' +
        '<p><b>To fix:</b> open the managed browser and sign in to ' +
        '<b>office.com</b> or the <b>OneNote web app</b>, let it finish loading, ' +
        'then click <b>Reload</b> here.</p>' +
        (r && r.detail ? '<div class="on-err-detail">' + esc(r.detail) + '</div>' : '') +
        '<button id="on-retry" class="on-retry">Reload</button></div>';
    } else {
      body = '<div class="on-err-card"><div class="on-err-h">Couldn\u2019t load OneNote</div>' +
        '<p>' + esc(msg) + '</p><button id="on-retry" class="on-retry">Reload</button></div>';
    }
    contentEl.innerHTML = body;
    var b = contentEl.querySelector("#on-retry");
    if (b) b.addEventListener("click", function () { loadTree(); });
  }

  function setEmpty(msg) {
    var box = leftEl && leftEl.querySelector("#on-tree");
    if (box) box.innerHTML = '<div class="on-empty err">' + esc(msg) + '</div>';
  }

  // ---- content: pages list + page reader -------------------------------
  async function showPages(sectionId, title) {
    var view = contentEl;
    view.innerHTML = '<div class="on-hint">Loading ' + esc(title || "pages") + ' …</div>';
    app.setStatus("Loading pages…");
    var body = sectionId ? { section: sectionId, top: 100 } : { top: 50 };
    var r = await callOp("pages", body);
    if (r.error) { view.innerHTML = '<div class="on-hint err">' + esc(r.error) + '</div>'; app.setStatus(r.error); return; }
    var pages = r.pages || [];
    app.setStatus(pages.length + " page(s)");
    var html = '<div class="on-head"><span class="on-title">' + esc(title || "Recent pages") + '</span>' +
      '<span class="on-count">' + pages.length + ' page(s)</span></div>' +
      '<div class="on-cols"><div class="on-list" id="on-list"></div>' +
      '<div class="on-page" id="on-page"><div class="on-hint">Select a page to read it.</div></div></div>';
    view.innerHTML = html;
    var list = view.querySelector("#on-list");
    if (!pages.length) { list.innerHTML = '<div class="on-empty">no pages</div>'; return; }
    list.innerHTML = pages.map(function (p, i) {
      return '<button class="on-pitem" data-id="' + esc(p.id) + '" data-i="' + i + '">' +
        '<span class="on-pt">' + esc(p.title) + '</span>' +
        '<span class="on-pm">' + esc((p.section || "") + " · " + fmtDate(p.modified)) + '</span>' +
        '</button>';
    }).join("");
    list.querySelectorAll(".on-pitem").forEach(function (b) {
      b.addEventListener("click", function () {
        list.querySelectorAll(".on-pitem").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        openPage(pages[+b.dataset.i]);
      });
    });
  }

  async function openPage(p) {
    var host = contentEl.querySelector("#on-page");
    if (!host) return;
    host.innerHTML = '<div class="on-hint">Loading “' + esc(p.title) + '” …</div>';
    app.setStatus("Loading page…");
    var r = await callOp("page", { id: p.id });
    if (r.error) { host.innerHTML = '<div class="on-hint err">' + esc(r.error) + '</div>'; app.setStatus(r.error); return; }
    app.setStatus("Loaded “" + p.title + "”");
    host.innerHTML =
      '<div class="on-phead"><span class="on-ptitle">' + esc(p.title) + '</span>' +
      (p.web_url ? ' <a class="on-plink" href="' + esc(p.web_url) + '" target="_blank" rel="noopener">open in OneNote ↗</a>' : '') +
      '</div>' +
      '<div class="on-pbody">' + esc(r.text || "(empty page)").replace(/\n/g, "<br>") + '</div>';
  }

  function fmtDate(s) { var m = /(\d{4}-\d{2}-\d{2})/.exec(String(s||"")); return m ? m[1] : ""; }

  loadTree();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
