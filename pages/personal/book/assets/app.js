window.AppUIReady.then(() => {
  const API = "/v1/apps/personal/book/";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

  const _fetchedBooks = {};

  AppUICatalogView.createApp({
    id: "personal-book",
    title: "Book Catalog",
    icon: "📚",
    apiBase: API,
    sections: [{ id: "Book", label: "📚 Books" }],
    emptyText: "No books archived yet.",
    extraActions(item, d) {
      const cached = _fetchedBooks[item.source_id];
      if (cached) {
        return (
          (cached.cover ? '<img src="' + esc(cached.cover) + '" style="width:100%;max-height:180px;object-fit:contain;border-radius:6px;margin-bottom:4px">' : "") +
          (cached.authors && cached.authors.length ? '<div style="font-size:12px;color:var(--text-muted)">By: ' + esc(cached.authors.join(", ")) + "</div>" : "") +
          (cached.publisher ? '<div style="font-size:12px;color:var(--text-muted)">' + esc(cached.publisher) + (cached.year ? " · " + esc(cached.year) : "") + "</div>" : "") +
          (cached.subjects && cached.subjects.length ? '<div class="cv-chips" style="margin-top:4px">' + cached.subjects.map((s) => '<span class="cv-badge">' + esc(s) + "</span>").join("") + "</div>" : "") +
          (cached.description ? '<div class="cv-box" style="font-size:11.5px;color:var(--text-muted);max-height:100px;overflow-y:auto;line-height:1.5">' + esc(cached.description) + "</div>" : "") +
          '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-top:4px">' +
          '<span style="font-size:11px;color:var(--text-muted)">Re-fetch:</span>' +
          '<button type="button" class="cv-btn sm book-fetch-btn" data-provider="openlib">Open Library</button>' +
          '<button type="button" class="cv-btn sm book-fetch-btn" data-provider="google_books">Google Books</button>' +
          '</div>'
        );
      }
      return (
        '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">' +
        '<span style="font-size:11px;color:var(--text-muted)">🔍 Fetch:</span>' +
        '<button type="button" class="cv-btn sm book-fetch-btn" data-provider="openlib">Open Library</button>' +
        '<button type="button" class="cv-btn sm book-fetch-btn" data-provider="google_books">Google Books</button>' +
        '</div>'
      );
    },
    onDetailRendered(item, d, detailEl) {
      if (!detailEl) return;
      detailEl.querySelectorAll(".book-fetch-btn").forEach(function(btn) {
        btn.onclick = async function() {
          const provider = btn.dataset.provider || "openlib";
          const origText = btn.textContent;
          btn.disabled = true;
          btn.textContent = "⏳…";
          const title = String(d.title || item.title || "");
          const authors = Array.isArray(d.metadata && d.metadata.authors) ? d.metadata.authors : [];
          const isbn = Array.isArray(d.metadata && d.metadata.isbn) ? d.metadata.isbn[0] : "";
          const query = isbn ? "" : ([title].concat(authors.slice(0, 1)).join(" ").trim());
          try {
            const r = await post(API + "fetch_book_info", { query, isbn, provider, confirm: true });
            if (r.ok) {
              r._provider = provider;
              _fetchedBooks[item.source_id] = r;
              if (typeof window._bookApp !== "undefined" && window._bookApp.reselect) {
                window._bookApp.reselect(item);
              } else {
                btn.textContent = "✓ Done";
              }
            } else {
              btn.textContent = "✗ " + (r.error || "failed").slice(0, 40);
              btn.disabled = false;
              setTimeout(function() { btn.textContent = origText; }, 3000);
            }
          } catch (err) {
            btn.textContent = "✗ " + err.message.slice(0, 40);
            btn.disabled = false;
            setTimeout(function() { btn.textContent = origText; }, 3000);
          }
        };
      });
    },
  });
});
