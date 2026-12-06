function renderStatus(out, d) {
  if (!d.ok) return err(out, d);
  if (d.clean) { out.innerHTML = '<div class="empty">Working tree clean.</div>'; return; }
  out.innerHTML = "";
  (d.files || []).forEach(function (f) {
    var el = document.createElement("div"); el.className = "frow";
    el.innerHTML = '<span class="code">' + esc(f.status) + '</span><span class="p">' + esc(f.path) + '</span>';
    out.appendChild(el);
  });
}

function renderLog(out, d) {
  if (!d.ok) return err(out, d);
  if (!(d.commits || []).length) { out.innerHTML = '<div class="empty">No commits.</div>'; return; }
  out.innerHTML = "";
  d.commits.forEach(function (c) {
    var el = document.createElement("div"); el.className = "commit";
    el.innerHTML = '<span class="h">' + esc((c.hash || "").slice(0,8)) + '</span>' +
      '<span class="s">' + esc(c.subject || "") + '</span>' +
      '<span class="a">' + esc(c.author || "") + '</span>' +
      '<span class="m">' + esc((c.date || "").slice(0,10)) + '</span>';
    out.appendChild(el);
  });
}

function renderBranch(out, d) {
  if (!d.ok) return err(out, d);
  out.innerHTML = "";
  (d.branches || []).forEach(function (b) {
    var el = document.createElement("div"); el.className = "brow" + (b.current ? " cur" : "");
    el.innerHTML = '<span class="n">' + (b.current ? "● " : "") + esc(b.name) + '</span>' +
      (b.upstream ? '<span class="up">→ ' + esc(b.upstream) + '</span>' : "") +
      (b.commit ? '<span class="c">' + esc(b.commit) + '</span>' : "");
    out.appendChild(el);
  });
}

function renderRecent(out, d) {
  if (!d.ok) return err(out, d);
  if (!(d.by_date || []).length) { out.innerHTML = '<div class="empty">No recent commits.</div>'; return; }
  out.innerHTML = "";
  d.by_date.forEach(function (g) {
    var day = document.createElement("div"); day.className = "day";
    var h = '<div class="d">' + esc(g.date) + ' · ' + (g.commits || []).length + '</div>';
    (g.commits || []).forEach(function (c) {
      h += '<div class="commit"><span class="h">' + esc(c.hash) + '</span>' +
           '<span class="s">' + esc(c.message) + '</span>' +
           '<span class="m">' + esc(c.time) + '</span></div>';
    });
    day.innerHTML = h; out.appendChild(day);
  });
}

function renderDiff(out, d) {
  if (!d.ok) return err(out, d);
  var pre = document.createElement("pre"); pre.className = "raw";
  pre.textContent = d.diff || "(no changes)";
  out.replaceChildren(pre);
}

function renderShow(out, d) {
  if (!d.ok) return err(out, d);
  var pre = document.createElement("pre"); pre.className = "raw";
  pre.textContent = d.content || "(no such commit)";
  out.replaceChildren(pre);
}

function err(out, d) {
  out.innerHTML = '<div class="empty">' + esc(d._error || d.error || "error") + '</div>';
}

