// NEXT4 #18: the on-demand half of src/16_vis_endpoints.js (VIS search
// renderer, copy-as md/json, link-into-workspace, fallback typed-field preview).
// Loaded through AppUILazyFeature by the stubs in 16_vis_endpoints.js; every
// page dependency arrives through ``host`` (live closures, not copies).
export function createVisExtras(host) {
  const { esc, status, _visPost, _visUri, providerOf, contentHost, refreshTree } = host;
  // a vis:// uri in its canonical spelling (vis://<p>://<path>); a host without the hook keeps the uri as given
  const _visCanon = host._visCanon || function (u) { return String(u || ""); };
  const _visPreviewInPane = function (name, uri) { return host.preview(name, uri); };
  // VIS_WORKSPACE #5: search a VIS provider (or a subtree) and render the hits
  // as clickable rows in the content pane (each previews the hit node). `under`
  // is a provider name OR a vis:// uri (confines to a subtree) — the server's
  // vis.search `under` param. This is the workspace entry point for a provider's
  // has_search; check_vis_provider --live proves the op returns resolvable uris.
  function _visSearch(query, under) {
    var q = String(query || "").trim();
    if (!q) return;
    var host = contentHost();
    if (!host) { try { status("open a preview pane first"); } catch (e) {} return; }
    host.innerHTML = '<div class="ws-hint" style="padding:12px">Searching ' +
      (under ? esc(String(under)) + " " : "") + 'for “' + esc(q) + '”…</div>';
    _visPost("search", { query: q, under: under || undefined, limit: 50 }).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) {
        host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Search failed: ' + esc(j.error || "unknown") + '</div>';
        return;
      }
      var hits = j.hits || [];
      var parts = ['<div class="vis-preview" style="padding:12px 16px;max-width:900px;overflow:auto">'];
      parts.push('<div style="font-size:15px;font-weight:600;margin-bottom:2px">Search: “' + esc(q) + '”' +
        (j.provider ? ' <span style="font-size:11px;font-weight:400;color:var(--text-muted)">in ' + esc(j.provider) + '</span>' : '') + '</div>');
      parts.push('<div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">' + hits.length + ' hit(s)</div>');
      if (!hits.length) parts.push('<div style="color:var(--text-muted)">No matches.</div>');
      hits.forEach(function (h) {
        var hu = h.uri || "";
        parts.push('<div class="vis-link" data-uri="' + esc(hu) + '" style="padding:5px 8px;cursor:pointer;border-bottom:1px solid var(--border)">' +
          '<b>' + esc(h.title || h.path || hu) + '</b>' +
          (h.kind ? ' <span style="font-size:10px;color:var(--text-muted);border:1px solid var(--border);border-radius:3px;padding:0 4px">' + esc(h.kind) + '</span>' : '') +
          (h.description ? '<div style="color:var(--text-muted);font-size:11px">' + esc(h.description) + '</div>' : '') +
          '<div style="color:var(--text-dim);font-size:10px">' + esc(hu) + '</div></div>');
      });
      parts.push('</div>');
      host.innerHTML = parts.join("");
      // clicking a hit previews that node (reuse the delegated vis-link handler)
      try {
        host.addEventListener("click", function (ev) {
          var el = ev.target;
          while (el && el !== host && !(el.classList && el.classList.contains("vis-link"))) el = el.parentNode;
          if (el && el !== host) { var u = el.getAttribute("data-uri"); if (u) { ev.preventDefault(); _visPreviewInPane(u, u); } }
        });
      } catch (e) {}
    }).catch(function (e) {
      host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Search error: ' + esc(e && e.message) + '</div>';
    });
  }
  // Steering: every VIS node should be exportable as MARKDOWN / JSON so an LLM
  // can consume it easily. Fetch vis.open with the structured `format` and copy
  // the result to the clipboard (md → the `markdown` field; json → the whole
  // node as pretty JSON). Uses the bare host-root _visPost (NOT jpost — which
  // would BASE-prefix to the workspace mount + 405). Exposed on state for the
  // context menu. Returns a Promise<bool>.
  function _visCopyAs(visUri, fmt) {
    var uri = _visCanon(String(visUri || "").replace(/^__root\d+\//, ""));
    if (uri.indexOf("vis://") !== 0) return Promise.resolve(false);
    fmt = (fmt === "json") ? "json" : "md";
    return _visPost("open", { uri: uri, format: fmt }).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) { try { status("VIS export failed: " + (j.error || "?")); } catch (e) {} return false; }
      var text;
      if (fmt === "md") {
        text = j.markdown || ("# " + (j.title || uri) + "\n\n" + (j.description || "") + "\n");
      } else {
        // a clean JSON node — drop the bulky `rendered`/`markdown` helpers.
        var node = {}; Object.keys(j).forEach(function (k) { if (k !== "rendered" && k !== "markdown") node[k] = j[k]; });
        text = JSON.stringify(node, null, 2);
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
        else window.prompt((fmt === "md" ? "Markdown" : "JSON") + " (copy):", text.slice(0, 2000));
        status("copied " + (fmt === "md" ? "Markdown" : "JSON") + " for " + (j.title || uri));
      } catch (e) {
        try { window.prompt((fmt === "md" ? "Markdown" : "JSON") + " (copy):", text.slice(0, 2000)); } catch (e2) {}
      }
      return true;
    }).catch(function (e) { try { status("VIS export error: " + (e && e.message)); } catch (e2) {} return false; });
  }
  // Resolve a vis:// uri (validate + label) then write it into the CURRENT
  // workspace's .index.pylon.json as a link entry. Used by the leaf context
  // action "Link into workspace…". Returns a Promise<bool>.
  function _visLinkIntoWorkspace(visUri, destDir) {
    return _visPost("resolve", { uri: visUri })
      .then(function (r) {
        var d = (r && r.j) || {};
        if (!d.ok) { try { status("VIS resolve failed: " + (d.error || "?")); } catch (e) {} return false; }
        if (d.exists === false) { try { status("VIS node not found: " + visUri); } catch (e) {} return false; }
        // Write a link entry via /v1/ws/link-to-workspace (it accepts an
        // explicit kind + target url + name/ref and writes into the ACTIVE
        // workspace's .pylon-ws DB). kind=vis marks it a VIS citation link.
        // Same writer as every other link (window._wsLinkWrite, 38_workspace_links):
        // the canonical .index.pylon.json entry for a local workspace.
        var _o = {
          destDir: String(destDir || "").replace(/^\/+|\/+$/g, ""),
          target: visUri, kind: "vis",
          name: (d.title || d.path || visUri),
          notes: (d.description || "").slice(0, 400),
          ref: visUri
        };
        return window._wsLinkWrite(_o)
          .then(function (rr) {
            var ok = !!(rr && rr.ok);
            try { status(ok ? ("Linked " + (d.title || visUri) + " into workspace") : ("Link failed: " + ((rr && rr.error) || "?"))); } catch (e) {}
            if (ok) { try { refreshTree(); } catch (e) {} }
            return ok;
          })
          .catch(function (e) { try { status("Link failed: " + (e && e.message)); } catch (e2) {} return false; });
      })
      .catch(function (e) { try { status("VIS resolve error: " + (e && e.message)); } catch (e2) {} return false; });
  }

  // ---- rich preview renderers (provider-page parity, VIS_WORKSPACE #3/#4/#8) --
  // A VIS node's open() payload carries typed fields (ancestors, attributes,
  // links, children) BESIDES the plaintext `rendered`/`content`. We build a
  // PROVIDER-PAGE-LIKE view from those typed fields — a breadcrumb, description,
  // a leaf's attribute KEY/VALUE table (type/mandatory/readOnly/key/enum/range),
  // a parent's child list, and related LINKS — instead of dumping the plaintext
  // blob. This matches what each provider's own page shows (a MOM MOC with its
  // attribute table, a node with its children) and keeps everything themed with
  // the shell CSS vars (no hardcoded colors). Falls back to the plaintext
  // content when a provider returns no typed fields.

  // breadcrumb from ancestors [{title|path,uri}] + the node itself
  function _visBreadcrumb(provider, ancestors, title, uri) {
    var crumbs = [];
    (ancestors || []).forEach(function (a) {
      var au = a.uri || _visUri(provider, a.path);
      crumbs.push('<a class="vis-link" data-uri="' + esc(au) + '" style="color:var(--text-muted);cursor:pointer">' +
        esc(a.title || a.path || provider) + '</a>');
    });
    crumbs.push('<span style="color:var(--text-normal,inherit);font-weight:600">' + esc(title || uri) + '</span>');
    return '<div style="font-size:11px;color:var(--text-muted);margin-bottom:8px">' +
      crumbs.join('<span style="opacity:.5"> / </span>') + '</div>';
  }

  // a leaf's structured attributes as key/value tables — MIRRORS the VIS page's
  // renderLeafView so the workspace preview matches the bench (VIS_WORKSPACE #8).
  // Renders, in order: a PARAMS table (a tool's `params` schema / a record's
  // param map), the SCALAR attributes (type/mandatory/readOnly/key for a MOM
  // attribute; safety/app_id/op for a tool; etc.), then any OTHER object-valued
  // attributes as pretty JSON. Skips `description` (shown separately) + empty.
  function _visKvRows(obj) {
    var rows = [];
    Object.keys(obj || {}).forEach(function (k) {
      var v = obj[k];
      if (v == null) return;
      if (typeof v === "object") v = JSON.stringify(v);
      rows.push('<tr><td style="padding:2px 12px 2px 0;color:var(--text-muted);white-space:nowrap;vertical-align:top;font-family:ui-monospace,monospace;font-size:12px">' +
        esc(k) + '</td><td style="padding:2px 0;font-size:12px">' + esc(String(v)) + '</td></tr>');
    });
    return rows;
  }
  function _visAttrTable(attrs) {
    if (!attrs || typeof attrs !== "object") return "";
    var html = [];
    // 1) a PARAMS object (tool param schema / record param map) → its own table.
    var params = attrs.params;
    if (params && typeof params === "object" && Object.keys(params).length) {
      var prows = _visKvRows(params);
      if (prows.length) {
        html.push('<div style="margin:8px 0 2px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">Parameters</div>');
        html.push('<table style="border-collapse:collapse;margin:0 0 10px">' + prows.join("") + '</table>');
      }
    } else if (String(attrs.op || "") || attrs.safety) {
      // a tool with no params → say so (matches the bench's "none").
      html.push('<div style="margin:8px 0 2px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">Parameters</div>');
      html.push('<div style="color:var(--text-muted);font-size:12px;margin-bottom:10px">none</div>');
    }
    // 2) SCALAR attributes (skip description + the params object + bulky nested
    //    objects we render separately below). Covers BOTH a MOM attribute
    //    (type/mandatory/readOnly/key/…) AND a tool (safety/app_id/op).
    var scalars = {};
    Object.keys(attrs).forEach(function (k) {
      if (k === "description" || k === "params") return;
      var v = attrs[k];
      if (v == null) return;
      if (typeof v === "object" && !Array.isArray(v)) return;   // nested → JSON block below
      scalars[k] = Array.isArray(v) ? v.join(", ") : v;
    });
    var srows = _visKvRows(scalars);
    if (srows.length) html.push('<table style="border-collapse:collapse;margin:0 0 10px">' + srows.join("") + '</table>');
    // 3) OTHER nested object attributes (e.g. a tool's `invoke`) → pretty JSON.
    Object.keys(attrs).forEach(function (k) {
      if (k === "params" || k === "description") return;
      var v = attrs[k];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        html.push('<div style="margin:6px 0 2px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">' + esc(k) + '</div>');
        html.push('<pre style="white-space:pre-wrap;font:11px/1.5 ui-monospace,monospace;background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;padding:8px;margin:0 0 10px">' + esc(JSON.stringify(v, null, 2)) + '</pre>');
      }
    });
    return html.join("");
  }

  // a related-links block [{title,uri,rel}] (MOM moRef targets, OBS cross-kind)
  function _visLinksBlock(provider, links) {
    if (!links || !links.length) return "";
    var items = links.slice(0, 60).map(function (l) {
      var lu = l.uri || _visUri(provider, l.path || l.target || "");
      return '<div style="padding:2px 0"><a class="vis-link" data-uri="' + esc(lu) +
        '" style="color:var(--text-link,#00a8ff);cursor:pointer">' + esc(l.title || l.label || lu) + '</a>' +
        (l.rel ? ' <span style="color:var(--text-muted);font-size:11px">(' + esc(l.rel) + ')</span>' : '') + '</div>';
    });
    return '<div style="margin-top:12px"><div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">Related (' +
      links.length + ')</div>' + items.join("") + '</div>';
  }

  // the child list (a parent node's "what's under here"), clickable
  function _visChildList(provider, kids, parentUri) {
    if (!kids || !kids.length) return "";
    var rows = kids.slice(0, 300).map(function (c) {
      var curi = c.uri || _visUri(provider, c.path);
      var kindBadge = c.kind ? '<span style="font-size:10px;color:var(--text-muted);border:1px solid var(--border);border-radius:3px;padding:0 4px;margin-left:6px">' + esc(c.kind) + '</span>' : '';
      var cnt = (c.child_count && c.child_count > 0) ? '<span style="float:right;color:var(--text-muted);font-size:11px">' + c.child_count + '</span>' : '';
      return '<div class="vis-link" data-uri="' + esc(curi) + '" style="padding:5px 8px;cursor:pointer;border-bottom:1px solid var(--border)">' +
        cnt + '<b>' + esc(c.title || c.path) + '</b>' + kindBadge +
        (c.description ? '<div style="color:var(--text-muted);font-size:11px;margin-top:1px">' + esc(c.description) + '</div>' : '') +
        '</div>';
    });
    var more = (kids.length > 300) ? '<div style="padding:4px 8px;color:var(--text-muted);font-size:11px">… ' + (kids.length - 300) + ' more (expand in the tree)</div>' : '';
    return '<div style="margin-top:12px"><div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">' +
      kids.length + ' child node(s)</div>' + rows.join("") + more + '</div>';
  }

  // Fallback: a plain typed-field card (used only if AppUIVisExplorer can't load)
  // — the same renderers that previously WERE the preview, kept as a safety net.
  function _visPreviewFallback(name, uri, host) {
    var provider = providerOf(uri);
    host.innerHTML = '<div class="ws-hint" style="padding:12px">Opening ' +
      esc(name || uri) + '…</div>';
    _visPost("open", { uri: uri, render: true }).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) {
        host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">' +
          'Could not open ' + esc(uri) + ': ' + esc(j.error || "unknown") + '</div>';
        return;
      }
      var kids = j.children || [];
      var attrs = j.attributes || null;
      var _hasKids = !!(kids.length || j.has_children || (j.child_total && j.child_total > 0));
      var isLeaf = !_hasKids;
      var parts = [];
      parts.push('<div class="vis-preview" style="padding:12px 16px;max-width:900px;overflow:auto">');
      parts.push(_visBreadcrumb(provider, j.ancestors, j.title || name, uri));
      parts.push('<div style="font-size:18px;font-weight:600;margin-bottom:2px">' +
        esc(j.title || name || uri) +
        (j.kind ? ' <span style="font-size:11px;font-weight:400;color:var(--text-muted);border:1px solid var(--border);border-radius:3px;padding:1px 5px;vertical-align:middle">' + esc(j.kind) + '</span>' : '') +
        '</div>');
      if (isLeaf) {
        var ad = (attrs && attrs.description) || j.description;
        if (ad) parts.push('<div style="margin:6px 0 8px;white-space:pre-wrap">' + esc(ad) + '</div>');
        parts.push(_visAttrTable(attrs));
        if (j.content && j.content !== ad && j.content !== j.description) {
          parts.push('<div style="margin:6px 0 2px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted)">Detail' + (j.trimmed ? ' (trimmed)' : '') + '</div>');
          parts.push('<pre style="white-space:pre-wrap;font:12px/1.5 ui-monospace,monospace;background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;padding:10px;margin:0">' + esc(j.content) + '</pre>');
        }
      } else {
        if (j.description) parts.push('<div style="margin:6px 0 2px;white-space:pre-wrap">' + esc(j.description) + '</div>');
        if (attrs && attrs.attribute_count != null) {
          parts.push('<div style="font-size:11px;color:var(--text-muted)">' +
            (attrs.mim ? ('MIM ' + esc(attrs.mim) + ' · ') : '') +
            attrs.attribute_count + ' attribute(s)</div>');
        }
      }
      parts.push(_visLinksBlock(provider, j.links));
      parts.push(_visChildList(provider, kids, uri));
      parts.push('<div style="margin-top:14px;font-size:11px;color:var(--text-dim)">— ' + esc(uri) + '</div>');
      parts.push('</div>');
      host.innerHTML = parts.join("");
      try {
        host.addEventListener("click", function (ev) {
          var el = ev.target;
          while (el && el !== host && !(el.classList && el.classList.contains("vis-link"))) el = el.parentNode;
          if (el && el !== host) {
            var u = el.getAttribute("data-uri");
            if (u) { ev.preventDefault(); _visPreviewInPane(u, u); }
          }
        });
      } catch (e) {}
    }).catch(function (e) {
      host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">VIS open error: ' + esc(e && e.message) + '</div>';
    });
  }

  return { search: _visSearch, copyAs: _visCopyAs, linkIntoWorkspace: _visLinkIntoWorkspace,
           previewFallback: _visPreviewFallback };
}
