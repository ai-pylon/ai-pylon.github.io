  // Wikitext preview is independent of archive caches and virtual file nodes.
  function _createWikiRenderer({esc}) {
  // ---------- MediaWiki wikitext → HTML (dependency-free, common subset) ------
  // Renders a fetched `.wiki` page (raw wikitext from the MediaWiki API) to a
  // readable HTML preview. SECURITY: the wikitext is UNTRUSTED remote content,
  // so everything is HTML-escaped FIRST; we then re-introduce only a known, safe
  // set of tags we generate ourselves (headings, lists, tables, <b>/<i>, links
  // with sanitized href, a dim template placeholder). No raw HTML from the
  // source survives — a `<script>` in the page body renders as visible text.
  // Covers: headings (== .. ==), bold/italic ('''/''), internal [[Page|text]] +
  // external [url text] links, bullet/numbered/definition lists, tables
  // ({| .. |}), <nowiki>, HTML comments, ---- rules, and paragraphs. Complex
  // templates/parser-functions are shown as a labeled placeholder (not expanded
  // — that needs the live wiki's action=parse).
  function _wikiLinkHref(target) {
    // Internal [[Page]] → the source wiki if we know the host (preview metadata
    // isn't available here, so emit a non-navigating anchor marked as a wiki
    // link); external [http...] → the real URL if http(s), else inert.
    var t = String(target || "").trim();
    if (/^https?:\/\//i.test(t)) return esc(t);
    return null;   // internal/relative → render as styled text, not a live link
  }
  // attribute-safe: the text is HTML-escaped already, but not its quotes
  function _q(v) { return String(v).replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function _wikitextToHtml(src) {
    var s = String(src || "");
    // 0) strip HTML comments + <nowiki> (keep nowiki CONTENT literal, unparsed).
    var nowiki = [];
    s = s.replace(/<nowiki>([\s\S]*?)<\/nowiki>/gi, function (_m, inner) {
      nowiki.push(inner); return "\u0000NOWIKI" + (nowiki.length - 1) + "\u0000";
    });
    s = s.replace(/<!--[\s\S]*?-->/g, "");
    // 1) ESCAPE everything (untrusted). All markup below operates on escaped text
    //    and only emits tags we control.
    s = esc(s);
    // 1b) the few HTML tags wikitext commonly carries as LAYOUT (<br>, <br/>) come
    //     back as real line breaks; everything else stays escaped text.
    s = s.replace(/&lt;br\s*\/?&gt;/gi, "<br>");
    // 1c) the HTML tags MediaWiki itself allows in wikitext come back as REAL tags, with every
    //     attribute dropped except a plain `class` (so mw-collapsible / wikitable still apply);
    //     style/on*/href never survive, any other tag stays visible text.
    var _WIKI_TAGS = /^(p|b|i|u|s|strike|del|ins|strong|em|code|tt|kbd|samp|var|pre|sub|sup|small|big|span|div|center|font|blockquote|cite|q|abbr|mark|hr|h[1-6]|table|caption|thead|tbody|tfoot|tr|td|th|ul|ol|li|dl|dt|dd|ruby|rt|rp|wbr)$/i;
    s = s.replace(/&lt;(\/?)([a-z][a-z0-9]*)((?:\s[^<>]*?)?)\s*(\/?)&gt;/gi, function (m, close, tag, attrs, self) {
      if (!_WIKI_TAGS.test(tag)) return m;
      var t = tag.toLowerCase();
      if (close) return "</" + t + ">";
      var cm = /\bclass\s*=\s*["']?([\w\s-]+)/i.exec(attrs || "");
      return "<" + t + (cm ? ' class="' + cm[1].trim() + '"' : "") + (self ? " /" : "") + ">";
    });
    // 2) templates {{...}} and parser funcs → a dim placeholder (not expanded).
    //    Handle simple (non-nested) first, then collapse any leftover braces.
    s = s.replace(/\{\{([^{}]*)\}\}/g, function (_m, body) {
      var nm = (body.split("|")[0] || "").trim() || "template";
      return '<span class="wiki-tmpl" title="template (not expanded)">{{' + nm + '}}</span>';
    });
    // 3) tables: {| ... |}  (one level; rows |-, headers !, cells |)
    s = s.replace(/^\{\|[^\n]*\n([\s\S]*?)^\|\}\s*$/gm, function (_m, body) {
      var rows = body.split(/^\|-[^\n]*\n?/m);
      var html = '<table class="wiki-table">';
      rows.forEach(function (r) {
        r = r.replace(/^\s+|\s+$/g, "");
        if (!r) return;
        html += "<tr>";
        r.split(/\n/).forEach(function (line) {
          var m;
          if ((m = /^!\s?(.*)$/.exec(line)) != null) {
            line.split("!!").forEach(function (c) { html += "<th>" + c.replace(/^!\s?/, "").trim() + "</th>"; });
          } else if ((m = /^\|\s?(.*)$/.exec(line)) != null) {
            m[1].split("||").forEach(function (c) {
              // drop a leading cell-attributes segment ("style=.. | content")
              var cc = c; var bar = cc.indexOf("|");
              if (bar >= 0 && /=/.test(cc.slice(0, bar))) cc = cc.slice(bar + 1);
              html += "<td>" + cc.trim() + "</td>";
            });
          }
        });
        html += "</tr>";
      });
      return html + "</table>";
    });
    // 4) headings ====== .. == (longest first)
    for (var level = 6; level >= 1; level--) {
      var eq = new RegExp("^={" + level + "}\\s*(.+?)\\s*={" + level + "}\\s*$", "gm");
      s = s.replace(eq, '<h' + Math.min(level + 1, 6) + ' class="wiki-h">$1</h' + Math.min(level + 1, 6) + '>');
    }
    // 5) horizontal rule
    s = s.replace(/^----+\s*$/gm, "<hr>");
    // 6) bold/italic ('''bold''', ''italic''). Bold first.
    s = s.replace(/'''(.+?)'''/g, "<b>$1</b>").replace(/''(.+?)''/g, "<i>$1</i>");
    // 7) links. External [url text] / [url]; internal [[Page|text]] / [[Page]].
    //    Files first: [[File:Name.ext|thumb|300px|caption]] (also Image:) -> an <img> the
    //    previewer points at <stem>_files/<Name> (where the wiki fetcher saves a page's images).
    s = s.replace(/\[\[\s*(?:File|Image)\s*:\s*([^\]|]+)((?:\|[^\]]*)?)\]\]/gi, function (_m, fname, rest) {
      var parts = String(rest || "").split("|").slice(1).map(function (p) { return p.trim(); });
      var width = "", caption = "", alt = "", thumb = false, align = "";
      parts.forEach(function (p) {
        var m;
        if (/^(thumb|thumbnail|frame|framed)$/i.test(p)) thumb = true;
        else if (/^(left|right|center|centre|none)$/i.test(p)) align = p.toLowerCase();
        else if ((m = /^(\d+)?(?:x(\d+))?px$/i.exec(p)) != null) width = m[1] || "";
        else if ((m = /^alt=(.*)$/i.exec(p)) != null) alt = m[1];
        else if (/^(frameless|border|upright(=.*)?|link=.*|page=.*|class=.*|lang=.*|baseline|sub|super|top|text-top|middle|bottom|text-bottom)$/i.test(p)) { /* layout-only */ }
        else if (p) caption = p;
      });
      // the wiki's canonical file name: spaces -> underscores, first letter upper-case
      var canon = fname.trim().replace(/\s+/g, "_");
      canon = canon.charAt(0).toUpperCase() + canon.slice(1);
      var img = '<img class="wiki-img" data-wiki-file="' + _q(canon) + '" alt="' + _q(alt || caption || fname.trim()) + '"' +
        ' style="max-width:100%;height:auto' + (width ? ";width:" + width + "px" : "") + '">';
      var fl = align === "left" ? "float:left;margin:4px 12px 8px 0" : (align === "center" || align === "centre")
        ? "margin:8px auto;display:table" : (thumb || align === "right") ? "float:right;margin:4px 0 8px 12px" : "";
      if (!thumb && !fl) return img;
      return '<span class="wiki-figure" style="display:' + (fl ? "block" : "inline-block") + ';' + fl + ';max-width:100%;' +
        (thumb ? "border:1px solid var(--border,#c8ccd1);padding:3px;background:var(--bg-elevated,#f8f9fa)" : "") + '">' + img +
        (caption && thumb ? '<span style="display:block;font-size:90%;padding:3px">' + caption + "</span>" : "") + "</span>";
    });
    s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, function (_m, target, text) {
      var label = (text || target).trim();
      return '<span class="wiki-link" title="wiki: ' + _q(esc(target.trim())) + '">' + label + "</span>";
    });
    s = s.replace(/\[((?:https?:)?\/\/[^\s\]]+)(?:\s+([^\]]+))?\]/g, function (_m, url, text) {
      var href = _wikiLinkHref(url);
      var label = (text || url).trim();
      return href ? '<a href="' + _q(href) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>"
                  : esc(label);
    });
    // bare URLs
    s = s.replace(/(^|[\s(])((?:https?:)\/\/[^\s<)]+)/g, function (_m, pre, url) {
      return pre + '<a href="' + _q(esc(url)) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>";
    });
    // 8) lists: group consecutive * / # / ; : lines. Simple one-level + nesting
    //    by marker length.
    var lines = s.split("\n"), out = [], i = 0;
    function _listBlock(startIdx) {
      var items = [], j = startIdx;
      while (j < lines.length && /^[*#]+\s?/.test(lines[j])) { items.push(lines[j]); j++; }
      // Render by depth using a simple stack.
      var htmlParts = [], stack = [];
      items.forEach(function (ln) {
        var m = /^([*#]+)\s?(.*)$/.exec(ln); var markers = m[1], txt = m[2];
        while (stack.length > markers.length) { htmlParts.push(stack.pop() === "#" ? "</ol>" : "</ul>"); }
        while (stack.length < markers.length) {
          var kind = markers.charAt(stack.length) === "#" ? "ol" : "ul";
          htmlParts.push("<" + kind + ' class="wiki-list">'); stack.push(markers.charAt(stack.length));
        }
        htmlParts.push("<li>" + txt + "</li>");
      });
      while (stack.length) { htmlParts.push(stack.pop() === "#" ? "</ol>" : "</ul>"); }
      return [htmlParts.join(""), j];
    }
    while (i < lines.length) {
      var ln = lines[i];
      if (/^[*#]+\s?/.test(ln)) { var r = _listBlock(i); out.push(r[0]); i = r[1]; continue; }
      if (/^[;:]\s?/.test(ln)) {   // definition list (;term :def) → simple dl rows
        out.push('<div class="wiki-dl">' + ln.replace(/^;\s?/, "<b>").replace(/^:\s?/, "&nbsp;&nbsp;") + "</div>");
        i++; continue;
      }
      out.push(ln); i++;
    }
    s = out.join("\n");
    // 9) paragraphs: blank-line-separated blocks that aren't already block HTML.
    var blocks = s.split(/\n{2,}/).map(function (b) {
      var t = b.trim();
      if (!t) return "";
      if (/^<(h\d|table|ul|ol|hr|div|p|pre|blockquote|dl|center)\b/i.test(t)) return t;   // already block
      return "<p>" + t.replace(/\n/g, "<br>") + "</p>";
    });
    s = blocks.join("\n");
    // restore nowiki literals (escaped)
    s = s.replace(/\u0000NOWIKI(\d+)\u0000/g, function (_m, n) { return esc(nowiki[+n] || ""); });
    return s;
  }

    return _wikitextToHtml;
  }

  var _wikitextToHtml = _createWikiRenderer({esc});
