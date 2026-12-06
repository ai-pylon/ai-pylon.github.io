// ------------------------------------------------- federated IE search ---
// Cross-spec IE lookup over the published per-spec IE .pylondb members (#7),
// via the 3gpp_message fed_search op (which proxies knowledge/federation).
async function renderFedSearch(host) {
  host.innerHTML =
    '<div class="g-bar" style="padding:8px">' +
      '<input id="fed-q" class="grow" placeholder="find an IE/message across all published specs…">' +
      '<button id="fed-go" class="primary">Search</button></div>' +
    '<div id="fed-results" class="g-list" style="padding:0 8px">' +
      '<div class="empty">Search the federated per-spec IE members. ' +
      'Publish a spec first with specs.ie_publish.</div></div>';
  var q = host.querySelector("#fed-q");
  var out = host.querySelector("#fed-results");
  async function run() {
    var query = q.value.trim();
    if (!query) { out.innerHTML = '<div class="empty">Enter a query.</div>'; return; }
    out.innerHTML = '<div class="empty">Searching…</div>';
    var r = await api("fed_search", { query: query, limit: 30 });
    if (!r || !r.ok) { out.innerHTML = '<div class="empty">' + esc((r && r._error) || "no federation / error") + '</div>'; return; }
    var rows = r.results || r.hits || [];
    if (!rows.length) { out.innerHTML = '<div class="empty">No matches for "' + esc(query) + '".</div>'; return; }
    out.innerHTML = rows.map(function (n) {
      var db = n.db || n.member || n.database || "";
      var title = n.title || n.name || n.key || "";
      var snip = n.snippet || n.content || "";
      return '<div class="g-searchrow">' +
        '<div class="g-row" style="cursor:default">' +
          '<span class="g-id">' + esc(db) + '</span>' +
          '<span class="g-main">' + esc(title) + '</span></div>' +
        (snip ? '<div class="g-snippet">' + esc(String(snip).slice(0, 300)) + '</div>' : '') + '</div>';
    }).join('');
  }
  host.querySelector("#fed-go").addEventListener("click", run);
  q.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
}

