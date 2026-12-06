/* ai/vrs - answer quality for the shared AppUIRetrievalChat (page AND sidebar): window.VrsQuality.hooks(host).
 *
 *   AppUIRetrievalChat.create({..., replyFooter: q.replyFooter, onReplyAction: q.onReplyAction})  with  q = VrsQuality.hooks({untick(uri), chatId()})
 *
 * After each final reply it asks ai/vrs `quality.annotate` (summary verification, de-duplicated linked sources with spec clause
 * + version warnings, untick suggestions) and `quality.followups` (2-3 next questions) and renders ONE footer block under the
 * reply (message.footer, re-rendered from message.quality, so a saved conversation shows it again after a reload):
 *   - sources: each distinct source once, linked (spec workspace viewer at the clause / 3GPP archive / Glean url / collection page),
 *     'TS 23.501 §5.15.5' clause links, a warning when a newer spec version exists
 *   - verification: every [C#] exists and each tagged sentence is supported by that collection's answer; unsupported sentences are
 *     listed with a warning; the passage backing every claim is in the folded "Evidence for each claim" row
 *   - follow-up questions (click = send), per-collection feedback (helpful / wrong, saved with the conversation, sent to
 *     quality.feedback), and "untick" suggestions for collections that keep contributing nothing for the topic.
 * Every call is optional: a host without these ops (or an offline model) just shows less. */
(function () {
  "use strict";
  var APP = "ai/vrs";
  function once(op, body) {
    var ctl = window.AbortController ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, 45000) : 0;
    return fetch("/v1/apps/" + APP + "/" + op, { method: "POST", credentials: "same-origin", signal: ctl ? ctl.signal : undefined,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }).then(function (j) {
          // a non-200 (a 403 / 5xx from the gateway under load, a 404 while the app reloads) is TRANSIENT: marked so the caller may retry
          if (!r.ok) { j = (j && typeof j === "object") ? j : {}; if (j.ok !== true) { j.ok = false; j._transient = true; j._error = j._error || "HTTP " + r.status; } }
          return j;
        });
      })
      .catch(function (e) { return { ok: false, _transient: true, _error: String(e && e.message || e) }; })
      .then(function (j) { if (timer) clearTimeout(timer); return j; });
  }
  // The annotate / follow-up calls are read-only: a transient failure (network, HTTP error, timeout) is retried a few times
  // instead of silently leaving the reply without its sources / verification footer. A real answer (ok or ok:false from the op) is final.
  function call(op, body, retries) {
    var delays = [500, 1500, 3500], n = 0;
    return (function attempt() {
      return once(op, body).then(function (j) {
        if (j && j._transient && n < (retries || 0)) return new Promise(function (res) { setTimeout(res, delays[n++] || 3500); }).then(attempt);
        return j;
      });
    })();
  }
  function md(s) { return String(s == null ? "" : s).replace(/([\[\]\\`*_])/g, "\\$1").replace(/\s+/g, " ").trim(); }
  function href(u) { return String(u).replace(/\)/g, "%29").replace(/ /g, "%20"); }
  function short(s, n) { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "\u2026" : s; }
  function stripTags(s) { return String(s || "").replace(/^\s*[-*\u2022]\s*/, "").replace(/\[C\d+(?:\s*[,;]\s*C?\d+)*(?::[^\]]*)?\]/g, "").replace(/\s+/g, " ").trim(); }

  function sourceLine(c) {
    var tags = Object.keys(c.refs || {}).join(", "), name = md(c.title);
    var head = c.url ? "[" + name + "](" + href(c.url) + ")" : name;
    var bits = [];
    if (c.spec) bits.push("TS " + c.spec + (c.version ? " v" + c.version : "") + (c.release ? " (Rel-" + c.release + ")" : ""));
    if (c.link_kind && c.url) bits.push(c.link_kind);
    (c.clauses || []).forEach(function (k) {
      bits.push((k.url ? "[" + md(k.label) + "](" + href(k.url) + ")" : md(k.label)) + (k.title ? " " + md(short(k.title, 60)) : ""));
    });
    if (c.newer) bits.push("\u26a0 newer v" + c.newer.latest + " published" + (c.newer.local_has_newer ? " (v" + c.newer.local + " is in the Spec workspace)" : (c.newer.local ? " (Spec workspace has v" + c.newer.local + ")" : "")));
    return "- " + head + (bits.length ? " \u2014 " + bits.join(" \u00b7 ") : "") + (tags ? " \u00b7 cited by " + tags : "");
  }

  // an answer that walks through a message flow (>= 2 sentences with send / respond / request verbs): offer the sequence diagram (#54)
  function looksLikeFlow(text) {
    var n = 0; String(text || "").split(/(?<=[.!?])\s+|\n+/).forEach(function (s) { if (/\b(sends?|sent|responds?|replies|forwards?|returns?|notifies|requests?)\b/i.test(s)) n++; });
    return n >= 2;
  }
  function render(msg) {
    var q = msg.quality || {}, rid = msg.rid, out = [];
    var link = function (verb, arg, label) { return "[" + label + "](#vrs-do-" + rid + "-" + verb + "-" + encodeURIComponent(arg) + ")"; };
    var v = q.verification;
    if (v && v.counts) {
      var n = v.counts, tagged = n.supported + n.weak + n.unsupported;
      if (tagged || (v.unknown_tags || []).length) {
        var line = (n.unsupported || (v.unknown_tags || []).length ? "\u26a0 " : "\u2705 ") + "**Verified**: " + n.supported + "/" + tagged + " tagged claims are backed by the cited collection's answer";
        if (n.weak) line += ", " + n.weak + " only weakly";
        if ((v.unknown_tags || []).length) line += "; unknown tag " + v.unknown_tags.join(", ");
        out.push(line);
        (v.sentences || []).filter(function (s) { return s.status === "unsupported"; }).slice(0, 6).forEach(function (s) {
          out.push("- \u26a0 \u201c" + md(short(stripTags(s.text), 160)) + "\u201d \u2014 " + md(s.reason || "not supported by the cited answer"));
        });
        (v.sentences || []).filter(function (s) { return s.status === "weak"; }).slice(0, 3).forEach(function (s) {
          out.push("- ~ weak: \u201c" + md(short(stripTags(s.text), 140)) + "\u201d");
        });
      }
    }
    if (q.single && !q.single.ok) out.push("\u26a0 **Citations**: marker(s) [" + (q.single.bad_markers || []).join(", ") + "] have no matching source");
    var cites = q.citations || [];
    if (cites.length) {
      out.push("**Sources** (" + cites.length + ")");
      cites.slice(0, 12).forEach(function (c) { out.push(sourceLine(c)); });
      if (cites.length > 12) out.push("- \u2026 " + (cites.length - 12) + " more");
    }
    if (window.VrsExt && window.VrsExt.diagramDialog && looksLikeFlow(msg.content)) out.push("\ud83d\udcc8 " + link("diagram", "0", "Message-flow diagram"));
    if (q.annotateFailed) out.push("\u26a0 Sources and verification could not be loaded. " + link("annot", "0", "Retry"));
    if ((q.untick || []).length) {
      q.untick.forEach(function (u, i) {
        out.push("\ud83d\udca1 Consider unticking **" + md(u.title || u.uri) + "** \u2014 " + md(u.reason) + " " + link("untick", String(i), "Untick"));
      });
    }
    if ((q.followups || []).length) {
      out.push("\ud83d\udca1 **Follow-ups**: " + q.followups.map(function (f, i) { return link("ask", String(i), md(f)); }).join(" \u00b7 "));
    }
    if ((q.rated || []).length) {
      out.push("**Was it right?** " + q.rated.map(function (r, i) {
        var cur = (q.feedback || {})[r.uri];
        return md(short(r.title, 28)) + " " + (cur === "helpful" ? "**\ud83d\udc4d helpful**" : link("fb", "helpful|" + i, "\ud83d\udc4d")) + " " +
          (cur === "wrong" ? "**\ud83d\udc4e wrong**" : link("fb", "wrong|" + i, "\ud83d\udc4e"));
      }).join(" \u00b7 "));
    }
    return out.join("\n\n");
  }

  function evidenceDetail(v) {
    var rows = (v && v.sentences || []).filter(function (s) { return s.status !== "absence"; });
    if (!rows.length) return null;
    var icon = { supported: "\u2705", weak: "~", unsupported: "\u26a0", unchecked: "?" };
    return { title: "Evidence for each claim (" + rows.length + ")", content: rows.map(function (s) {
      return "- " + (icon[s.status] || "") + " " + md(short(stripTags(s.text), 220)) + "\n  - " +
        (s.passage ? "passage in " + (s.passage_tag || "") + ": \u201c" + md(short(s.passage, 280)) + "\u201d" : md(s.reason || "no matching passage")) +
        (s.missing && s.missing.length ? "\n  - not found in the answer: " + md(s.missing.join(", ")) : "");
    }).join("\n") };
  }

  function applyAnnotate(msg, r) {
    var q = msg.quality || (msg.quality = {});
    if (r && r.ok) {
      q.annotateFailed = false;
      q.citations = r.citations || []; q.verification = r.verification || null;
      q.single = r.single || null; q.untick = r.untick || [];
      var d = evidenceDetail(r.verification);
      if (d) { msg.details = (msg.details || []).filter(function (x) { return !/^Evidence for each claim/.test(x.title || ""); }).concat([d]); }
    } else if (r && r._transient) q.annotateFailed = true;     // never silent: the footer says so and offers a Retry
  }

  function hooks(host) {
    host = host || {};
    function replyFooter(info) {
      var msg = info.message, many = info.kind === "many", targets = info.targets || [], answers, summary = "";
      if (many) {
        answers = (info.answers || []).map(function (a, i) { return { uri: a.uri, title: a.title, ok: !!a.ok, answer: a.answer, citations: a.citations, url: (targets[i] || {}).url }; });
        summary = (info.summary && info.summary.summary) || "";
      } else {
        var r = info.result || {}, t = targets[0] || {};
        answers = [{ uri: t.uri, title: t.title, ok: !!r.ok, answer: r.answer, citations: r.citations, url: t.url }];
      }
      var oldFb = (msg.quality && msg.quality.feedback) || {};
      msg.quality = { feedback: oldFb, rated: answers.filter(function (a) { return a.ok && a.uri; }).map(function (a) { return { uri: a.uri, title: a.title }; }) };
      msg.footer = render(msg);
      var pending = 2, question = info.question;
      function settle() { if (--pending === 0 && info.save) info.save(); }
      function paint() { msg.footer = render(msg); if (info.repaint) info.repaint(); }
      call("quality.annotate", { question: question, summary: summary || undefined, answers: answers }, 3).then(function (r) {
        applyAnnotate(msg, r); paint();
      }).then(settle, settle);
      var basis = summary || (answers[0] && answers[0].answer) || "";
      call("quality.followups", { question: question, summary: String(basis).slice(0, 4000) }, 2).then(function (r) {
        if (r && r.ok && (r.questions || []).length) { msg.quality.followups = r.questions.slice(0, 3); paint(); }
      }).then(settle, settle);
      Object.defineProperty(msg.quality, "_ask", { value: { question: question, summary: summary || undefined, answers: answers }, enumerable: false, writable: true });   // for Retry; not saved with the chat
      return "";
    }
    function onReplyAction(verb, arg, ctx) {
      var msg = ctx.message, q = msg.quality || (msg.quality = {});
      function paint() { msg.footer = render(msg); ctx.repaint(); }
      if (verb === "diagram") {
        if (window.VrsExt) window.VrsExt.diagramDialog(String(msg.content || ""), (q.citations || []).map(function (c, i) { return { n: i + 1, title: c.title }; }));
      } else if (verb === "annot") {
        if (!q._ask) { if (window.VrsPage) window.VrsPage.status("Reload-safe retry is only available in the session that answered"); return; }
        q.annotateFailed = false; paint();
        call("quality.annotate", q._ask, 3).then(function (r) { applyAnnotate(msg, r); paint(); ctx.save(); });
      } else if (verb === "ask") {
        var text = (q.followups || [])[+arg];
        if (text) ctx.send(text);
      } else if (verb === "untick") {
        var u = (q.untick || [])[+arg];
        if (u && host.untick) { host.untick(u.uri); q.untick = q.untick.filter(function (x) { return x !== u; }); paint(); ctx.save(); }
      } else if (verb === "fb") {
        var p = String(arg).split("|"), r = (q.rated || [])[+p[1]];
        if (!r || (p[0] !== "helpful" && p[0] !== "wrong")) return;
        q.feedback = q.feedback || {};
        q.feedback[r.uri] = p[0];
        paint(); ctx.save();                                   // saved with the conversation (message.quality.feedback)
        var asked = null;
        for (var i = ctx.index() - 1; i >= 0; i--) { if (ctx.messages[i] && ctx.messages[i].role === "user") { asked = ctx.messages[i].content; break; } }
        call("quality.feedback", { uri: r.uri, title: r.title, value: p[0], question: asked || "", rid: msg.rid,
          chat_id: host.chatId ? host.chatId() || "" : "", confirm: true });
      }
    }
    return { replyFooter: replyFooter, onReplyAction: onReplyAction };
  }

  // ANSWER replies (an LLM wrote them from the retrieved passages): only the helpful / wrong row, one rating per collection that fed it - the
  // annotate / verify / follow-up steps are for the providers' own answers. The rating goes to quality.feedback like an Ask rating.
  function answerHooks(host) {
    var full = hooks(host);
    function replyFooter(info) {
      var msg = info.message, t = (info.targets || [])[0] || {}, r = info.result || {};
      var rated = (r.ok && r.answered && !r.fast ? (t._targets || []) : []).filter(function (c) { return c && c.uri; }).map(function (c) { return { uri: c.uri, title: c.title }; });
      msg.quality = { feedback: (msg.quality && msg.quality.feedback) || {}, rated: rated };
      return render(msg);
    }
    return { replyFooter: replyFooter, onReplyAction: full.onReplyAction };
  }

  window.VrsQuality = { hooks: hooks, answerHooks: answerHooks, render: render };
})();
