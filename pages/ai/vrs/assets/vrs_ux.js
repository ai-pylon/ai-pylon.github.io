/* ai/vrs - page UX helpers (VRS_TODO #55 #56 #57 #65 #78 #79): window.VrsUx.
 *
 *   VrsUx.t(key, params)            localized UI string (English / Korean; AppUII18n, remembered in localStorage vrs.uiLocale)
 *   VrsUx.localeItem()              a toolbar select {type:'select'} that switches the UI language
 *   VrsUx.onLocale(fn)              fn() after the language changed (the page re-renders)
 *   VrsUx.templates(host, api)      the AppUIRetrievalChat `templates` slot: question templates with {{placeholders}}, saved per user
 *   VrsUx.detail(targets)           collection detail on demand (sources count / titles / spec versions / link to the provider page)
 *   VrsUx.headItems(targets)        toolbar items: details, pin the last reply, compare pinned replies
 *   VrsUx.decorateRow(node, row)    AppUITree decorateRow: "tick all" on a provider row, detail on a collection row
 *   VrsUx.exportDocx(id)            export a saved conversation as .docx (footnoted [C#] attribution) into the workspace
 * Everything goes through the ai/vrs ops; the page hooks are window.VrsPage (vrs.js).
 */
(function () {
  "use strict";
  if (window.VrsUx) return;
  var APP = "ai/vrs";
  function op(name, body) {
    return fetch("/v1/apps/" + APP + "/" + name, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function el(tag, text, css) { var e = document.createElement(tag); if (text != null && text !== "") e.textContent = text; if (css) e.style.cssText = css; return e; }
  function status(m) { try { if (window.VrsPage) window.VrsPage.status(m); } catch (e) { /* page not ready */ } }
  function errOf(r) { return (r && (r._error || r.error)) || "failed"; }

  // ---- #79 UI strings -----------------------------------------------------------------------------------------------
  var MSG = {
    en: {
      "title": "Retrieval Services", "subtitle_none": "select a collection - or tick several to ask them all at once",
      "merged": "answers are merged into one summary", "new_conv": "New conversation",
      "sum_auto": "Summary: automatic", "sum_en": "Summary: English", "sum_ko": "Summary: 한국어", "sum_lang": "Summary language", "ui_lang": "Interface language",
      "n_collections": "{n} collections", "flow_q": "Question \u2192 {dest}", "flow_sum": "; collection answers \u2192 summary model (synthesis order).",
      "history": "History", "hist_scope": "History scope", "this_provider": "This provider", "all_providers": "All providers", "refresh": "Refresh",
      "reask": "Re-ask", "copy_md": "Copy Markdown", "export_ws": "Export to workspace", "export_docx": "Export .docx", "rename": "Rename",
      "retention": "Retention", "delete_all": "Delete all", "delete": "Delete", "select_first": "Select a conversation first",
      "tpl": "Templates", "tpl_pick": "Template\u2026", "tpl_save": "Save input as template", "tpl_delete": "Delete template",
      "tpl_fill": "Fill in the template", "tpl_use": "Use", "tpl_cancel": "Cancel", "tpl_name": "Template name ({{placeholders}} in the input become fields)",
      "tpl_empty": "Type a question first (use {{name}} for fields)", "tpl_saved": "Saved template {name}", "tpl_deleted": "Deleted template {name}",
      "tpl_confirm_del": "Delete the template \"{name}\"?", "tpl_unavailable": "Templates unavailable",
      "detail": "Details", "detail_title": "Collection details", "detail_loading": "Loading\u2026", "sources": "{n} sources", "versions": "Versions",
      "data_version": "Data version", "filter_sources": "Filter sources\u2026", "open_provider": "Open the provider page", "no_sources": "No source list for this provider",
      "pin": "Pin", "pin_title": "Pin the latest reply to compare it with another", "pinned": "Pinned ({n})", "compare": "Compare",
      "compare_title": "Compare two pinned replies side by side", "nothing_to_pin": "No reply to pin yet", "need_two": "Pin two replies first (\ud83d\udccc Pin on a reply)",
      "pin_left": "Left", "pin_right": "Right", "unpin": "Remove", "close": "Close", "pin_done": "Pinned the latest reply ({n} pinned)",
      "tick_all": "Tick all collections of this provider", "untick_all": "Untick all collections of this provider", "ticked_n": "{n} collections ticked",
      "exp_confirm": "Save this conversation as a .docx in the active workspace?\n{url}\n({n} footnotes)", "exp_done": "Saved in the active workspace: {url}",
      "exp_none": "Open or select a saved conversation first",
      "upkeep": "Upkeep", "upkeep_title": "Collection health, FAQ, watched questions ...",
      "filter_collections": "Filter collections\u2026", "find_conversation": "Find conversation", "tab_collections": "Collections", "family_title": "Also pick the overflow notebooks ('\u2026 (2)') of the ticked collections", "save_preset_title": "Keep the ticked collections as a named preset", "route_aria": "Question to route", "hist_all_n": "all {n} conversations", "hist_some_n": "{n} of {total} conversations \u00b7 provider: {names}", "outdated": "outdated", "preset": "Preset\u2026", "preset_aria": "Selection preset", "family": "+ family", "save_preset": "Save as preset", "suggest": "Suggest collections", "route_ph": "Not sure which? Type the question\u2026",
      "rc.stop": "Stop", "rc.stop_all": "Stop all", "rc.retry": "Retry", "rc.waiting": "waiting", "rc.asking": "asking", "rc.answered_in": "answered in",
      "rc.n_answered": "{n}/{total} answered", "rc.n_sources": "{n} sources", "rc.no_answer": "no answer", "rc.none_answered": "No collection answered",
      "rc.summary_of": "Summary of {n}/{total} collections", "rc.asking_n": "Asking {n} collections",
      "rc.ask_all": "Ask all {n} collections\u2026", "rc.ask_one": "Ask {title}\u2026",
      "rc.empty_many": "The question goes to every ticked collection; an LLM merges the answers (each point tagged [C1], [C2]\u2026).",
      "rc.empty_one": "Answers come only from this collection.", "stop_asks": "Stopped the running asks (Esc)"
    },
    ko: {
      "title": "검색 서비스", "subtitle_none": "컬렉션을 선택하거나 여러 개를 체크해 한 번에 질문하세요",
      "merged": "답변이 하나의 요약으로 통합됩니다", "new_conv": "새 대화",
      "sum_auto": "요약: 자동", "sum_en": "요약: English", "sum_ko": "요약: 한국어", "sum_lang": "요약 언어", "ui_lang": "화면 언어",
      "n_collections": "컬렉션 {n}개", "flow_q": "질문 \u2192 {dest}", "flow_sum": "; 컬렉션 답변 \u2192 요약 모델 (합성 순서).",
      "history": "기록", "hist_scope": "기록 범위", "this_provider": "이 제공자", "all_providers": "모든 제공자", "refresh": "새로고침",
      "reask": "다시 질문", "copy_md": "Markdown 복사", "export_ws": "워크스페이스로 내보내기", "export_docx": ".docx 내보내기", "rename": "이름 변경",
      "retention": "보관 기간", "delete_all": "모두 삭제", "delete": "삭제", "select_first": "먼저 대화를 선택하세요",
      "tpl": "템플릿", "tpl_pick": "템플릿\u2026", "tpl_save": "입력을 템플릿으로 저장", "tpl_delete": "템플릿 삭제",
      "tpl_fill": "템플릿 채우기", "tpl_use": "사용", "tpl_cancel": "취소", "tpl_name": "템플릿 이름 (입력의 {{자리표시자}}가 입력 칸이 됩니다)",
      "tpl_empty": "먼저 질문을 입력하세요 (입력 칸은 {{이름}} 형식)", "tpl_saved": "템플릿 저장됨: {name}", "tpl_deleted": "템플릿 삭제됨: {name}",
      "tpl_confirm_del": "템플릿 \"{name}\"을(를) 삭제할까요?", "tpl_unavailable": "템플릿을 사용할 수 없습니다",
      "detail": "상세", "detail_title": "컬렉션 상세", "detail_loading": "불러오는 중\u2026", "sources": "소스 {n}개", "versions": "버전",
      "data_version": "데이터 버전", "filter_sources": "소스 필터\u2026", "open_provider": "제공자 페이지 열기", "no_sources": "이 제공자는 소스 목록이 없습니다",
      "pin": "고정", "pin_title": "최근 답변을 고정해 다른 답변과 비교", "pinned": "고정됨 ({n})", "compare": "비교",
      "compare_title": "고정한 두 답변을 나란히 비교", "nothing_to_pin": "고정할 답변이 아직 없습니다", "need_two": "먼저 답변 두 개를 고정하세요 (\ud83d\udccc 고정)",
      "pin_left": "왼쪽", "pin_right": "오른쪽", "unpin": "제거", "close": "닫기", "pin_done": "최근 답변을 고정했습니다 ({n}개)",
      "tick_all": "이 제공자의 모든 컬렉션 체크", "untick_all": "이 제공자의 모든 컬렉션 체크 해제", "ticked_n": "컬렉션 {n}개 체크됨",
      "exp_confirm": "이 대화를 활성 워크스페이스에 .docx로 저장할까요?\n{url}\n(각주 {n}개)", "exp_done": "활성 워크스페이스에 저장됨: {url}",
      "exp_none": "먼저 저장된 대화를 열거나 선택하세요",
      "upkeep": "관리", "upkeep_title": "컬렉션 상태, FAQ, 관심 질문 ...",
      "filter_collections": "컬렉션 필터\u2026", "find_conversation": "대화 찾기", "tab_collections": "컬렉션", "family_title": "체크한 컬렉션의 나머지 노트북('\u2026 (2)')도 함께 선택", "save_preset_title": "체크한 컬렉션을 이름 붙인 프리셋으로 저장", "route_aria": "추천받을 질문", "hist_all_n": "대화 {n}개 전체", "hist_some_n": "대화 {total}개 중 {n}개 \u00b7 제공자: {names}", "outdated": "오래됨", "preset": "프리셋\u2026", "preset_aria": "선택 프리셋", "family": "+ 패밀리", "save_preset": "프리셋으로 저장", "suggest": "컬렉션 추천", "route_ph": "어디에 물어볼지 모르겠다면 질문을 입력하세요\u2026",
      "rc.stop": "중지", "rc.stop_all": "모두 중지", "rc.retry": "재시도", "rc.waiting": "대기 중", "rc.asking": "질문 중", "rc.answered_in": "응답 시간",
      "rc.n_answered": "{n}/{total} 응답", "rc.n_sources": "소스 {n}개", "rc.no_answer": "응답 없음", "rc.none_answered": "응답한 컬렉션이 없습니다",
      "rc.summary_of": "{n}/{total}개 컬렉션 요약", "rc.asking_n": "컬렉션 {n}개에 질문 중",
      "rc.ask_all": "컬렉션 {n}개 모두에 질문\u2026", "rc.ask_one": "{title}에 질문\u2026",
      "rc.empty_many": "질문은 체크한 모든 컬렉션으로 전달되고 LLM이 답변을 통합합니다 (각 항목에 [C1], [C2]\u2026 표시).",
      "rc.empty_one": "답변은 이 컬렉션에서만 나옵니다.", "stop_asks": "진행 중인 질문을 중지했습니다 (Esc)"
    }
  };
  var i18n = null, listeners = [];
  function I() {
    if (!i18n && window.AppUII18n) i18n = AppUII18n.create({ messages: MSG, storageKey: "vrs.uiLocale" });
    return i18n;
  }
  function t(key, params) {
    var i = I();
    if (i) return i.t(key, params);
    var s = MSG.en[key]; if (s == null) return key;
    return String(s).replace(/\{(\w+)\}/g, function (m, n) { return params && params[n] != null ? params[n] : m; });
  }
  function localeItem() {
    var i = I(); if (!i) return null;
    return { type: "select", ariaLabel: t("ui_lang"), value: i.locale(), options: [{ value: "en", label: "EN" }, { value: "ko", label: "한국어" }],
      onChange: function (v) { i.setLocale(v); } };
  }
  // the AppUII18n change event (any setLocale, from the toolbar select or elsewhere) reaches every subscriber
  function onLocale(fn) { var i = I(); if (i && i.onChange) i.onChange(fn); else listeners.push(fn); }
  // re-label what is already drawn and not rebuilt by the page: the tree rows' action buttons (their tooltip / aria-label)
  function relabel(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(".vrs-row-act[data-k]"), function (b) {
      var k = b.getAttribute("data-k"), n = b.getAttribute("data-n") || "";
      b.title = t(k); b.setAttribute("aria-label", t(k) + ": " + n);
    });
  }

  // ---- #55 question templates ---------------------------------------------------------------------------------------
  function fieldsOf(text) {
    var seen = [], re = /\{\{\s*([A-Za-z_][A-Za-z0-9_ -]{0,39}?)\s*\}\}/g, m;
    while ((m = re.exec(text))) if (seen.indexOf(m[1]) < 0) seen.push(m[1]);
    return seen;
  }
  function fillText(text, values) {
    return String(text).replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_ -]{0,39}?)\s*\}\}/g, function (m, n) { return String(values[n] || "").trim() ? values[n] : m; });
  }
  var lastVals = {};
  try { lastVals = JSON.parse(localStorage.getItem("vrs.tplValues") || "{}") || {}; } catch (e) { lastVals = {}; }
  function askFields(tpl, done) {
    var names = tpl.placeholders || fieldsOf(tpl.text);
    if (!names.length) return done(tpl.text);
    var box = el("div", "", "display:flex;flex-direction:column;gap:6px;min-width:min(420px,80vw)"), inputs = {};
    box.appendChild(el("div", tpl.text, "opacity:.75;font-size:12px"));
    names.forEach(function (n) {
      var lab = el("label", "", "display:flex;flex-direction:column;gap:2px;font-size:12px");
      lab.appendChild(el("span", n));
      var inp = el("input"); inp.type = "text"; inp.value = lastVals[n] || ""; inp.setAttribute("aria-label", n);
      inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); submit(); } });
      inputs[n] = inp; lab.appendChild(inp); box.appendChild(lab);
    });
    function submit(viaButton) {
      var vals = {}; names.forEach(function (n) { vals[n] = inputs[n].value; lastVals[n] = inputs[n].value; });
      try { localStorage.setItem("vrs.tplValues", JSON.stringify(lastVals)); } catch (e) { /* optional */ }
      if (!viaButton) window.AppUIDialog.close();     // Enter in a field: close this dialog (a button closes it itself)
      done(fillText(tpl.text, vals));
    }
    window.AppUIDialog.show({ title: t("tpl_fill") + " \u2014 " + tpl.name, body: box,
      buttons: [{ text: t("tpl_use"), action: function () { submit(true); } }, { text: t("tpl_cancel") }] });
    // focus the first field - unless the user already went into one (a late focus() stole their typing)
    setTimeout(function () { var f = inputs[names[0]]; if (f && !box.contains(document.activeElement)) f.focus(); }, 50);
  }
  function templates(host, api) {
    var sel = el("select"), save = el("button", "\uff0b"), del = el("button", "\u2715"), list = [];
    host.style.cssText += ";display:flex;gap:4px;align-items:center;flex-wrap:wrap;font-size:12px";
    host.setAttribute("data-role", "vrs-templates");
    sel.setAttribute("aria-label", t("tpl")); save.title = t("tpl_save"); del.title = t("tpl_delete");
    save.setAttribute("aria-label", t("tpl_save")); del.setAttribute("aria-label", t("tpl_delete")); save.type = del.type = "button";
    host.append(el("span", t("tpl") + ":", "opacity:.7"), sel, save, del);
    function load() {
      return op("templates.list", {}).then(function (r) {
        if (!r.ok) { host.textContent = t("tpl_unavailable") + ": " + errOf(r); return; }
        list = r.templates || [];
        sel.replaceChildren(new Option(t("tpl_pick"), ""));
        list.forEach(function (x) { var o = new Option((x.builtin ? "" : "\u2605 ") + x.name, x.name); o.title = x.text; sel.appendChild(o); });
      });
    }
    sel.addEventListener("change", function () {
      var tpl = list.filter(function (x) { return x.name === sel.value; })[0];
      del.disabled = !tpl || !!tpl.builtin;
      if (!tpl) return;
      askFields(tpl, function (text) { api.setInput(text); sel.value = ""; del.disabled = true; });
    });
    save.addEventListener("click", function () {
      var text = api.chat && api.chat.input ? api.chat.input.value.trim() : "";
      if (!text) return status(t("tpl_empty"));
      window.AppUIDialog.prompt(t("tpl_name"), "", function (name) {
        name = String(name || "").trim(); if (!name) return;
        op("templates.save", { name: name, text: text, confirm: true }).then(function (r) { status(r.ok ? t("tpl_saved", { name: name }) : errOf(r)); if (r.ok) load(); });
      });
    });
    del.disabled = true;
    del.addEventListener("click", function () {
      var name = sel.value, tpl = list.filter(function (x) { return x.name === name; })[0];
      if (!tpl || tpl.builtin) return;
      window.AppUIDialog.confirm(t("tpl_confirm_del", { name: name }), function () {
        op("templates.delete", { name: name, confirm: true }).then(function (r) { status(r.ok ? t("tpl_deleted", { name: name }) : errOf(r)); load(); });
      });
    });
    load();
  }

  // ---- #56 collection detail on demand --------------------------------------------------------------------------------
  function detailSection(c, into) {
    var sec = el("section", "", "border:1px solid var(--border,#ccc);border-radius:6px;padding:8px;margin-bottom:8px");
    sec.appendChild(el("h4", c.title || c.uri, "margin:0 0 4px")); sec.appendChild(el("div", c.uri, "font-size:11px;opacity:.7"));
    var body = el("div", t("detail_loading"), "margin-top:6px"); sec.appendChild(body); into.appendChild(sec);
    op("collection_detail", { uri: c.uri }).then(function (r) {
      body.replaceChildren();
      if (!r.ok) { body.textContent = errOf(r); return; }
      var head = [t("sources", { n: r.source_count != null ? r.source_count : (r.sources || []).length })];
      if (r.data_version) head.push(t("data_version") + ": " + Object.keys(r.data_version).map(function (k) { return k + " " + r.data_version[k]; }).join(" \u00b7 "));
      body.appendChild(el("div", head.join("  \u00b7  "), "font-weight:600"));
      if (r.note) body.appendChild(el("div", r.note, "opacity:.7"));
      var srcs = r.sources || [];
      if (srcs.length) {
        var f = el("input"); f.type = "search"; f.placeholder = t("filter_sources"); f.setAttribute("aria-label", t("filter_sources")); f.style.cssText = "margin:4px 0;width:100%";
        var ul = el("div", "", "max-height:200px;overflow:auto;font-size:12px;columns:2 220px");
        function paint() {
          var q = f.value.toLowerCase(); ul.replaceChildren();
          srcs.filter(function (s) { return !q || String(s.title).toLowerCase().indexOf(q) >= 0; }).forEach(function (s) {
            ul.appendChild(el("div", (s.title || s.id) + (s.version ? "  [" + s.version + "]" : "")));
          });
        }
        f.addEventListener("input", paint); paint(); body.append(f, ul);
      } else if (!r.note) body.appendChild(el("div", t("no_sources"), "opacity:.7"));
      (r.links || []).forEach(function (l) {
        var a = el("a", "\u2197 " + l.label, "display:inline-block;margin:6px 10px 0 0"); a.href = l.url; a.target = "_blank"; a.rel = "noopener";
        body.appendChild(a);
      });
    });
  }
  function detail(targets) {
    if (!window.AppUIDialog || !targets || !targets.length) return;
    var box = el("div", "", "max-height:65vh;overflow:auto;min-width:min(560px,85vw)");
    targets.slice(0, 6).forEach(function (c) { detailSection(c, box); });
    window.AppUIDialog.show({ title: t("detail_title"), body: box, width: "min(760px, 92vw)", buttons: [{ text: t("close") }] });
  }

  // ---- #78 pin + compare two merged replies ---------------------------------------------------------------------------
  var pins = [];
  try { pins = JSON.parse(localStorage.getItem("vrs.pins") || "[]") || []; } catch (e) { pins = []; }
  function savePins() { try { localStorage.setItem("vrs.pins", JSON.stringify(pins)); } catch (e) { /* optional */ } }
  function latestReply() {
    var msgs = (window.VrsPage && window.VrsPage.messages && window.VrsPage.messages()) || [], i, a = null, q = "";
    for (i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "assistant" && String(msgs[i].content || "").trim() && !/^\*\*\d+\/\d+ answered\*\*/.test(msgs[i].content)) { a = msgs[i]; break; }
    if (!a) return null;
    for (i = msgs.indexOf(a) - 1; i >= 0; i--) if (msgs[i].role === "user") { q = msgs[i].content; break; }
    return { question: q, answer: a.content, label: a.label || "", details: a.details || [] };
  }
  function pinLatest() {
    var r = latestReply();
    if (!r) return status(t("nothing_to_pin"));
    var titles = (window.VrsPage.current() || []).map(function (c) { return c.title; }).join(", ");
    pins.push({ id: Date.now().toString(36), question: r.question, answer: r.answer, label: r.label, collections: titles, ts: Date.now() });
    pins = pins.slice(-8); savePins(); status(t("pin_done", { n: pins.length }));
    if (window.VrsPage && window.VrsPage.refreshHead) window.VrsPage.refreshHead();     // the Compare button appears with two pins
  }
  function pinName(p) { return (p.question || "?").replace(/\s+/g, " ").slice(0, 48) + " \u00b7 " + new Date(p.ts).toLocaleTimeString(); }
  function renderMd(host, s) { try { host.innerHTML = AppUICore.renderMarkdown(String(s || "")); } catch (e) { host.textContent = s; } }
  function compare() {
    if (pins.length < 2) return status(t("need_two"));
    var wrap = el("div", "", "display:grid;grid-template-columns:1fr 1fr;gap:10px;min-width:min(1000px,88vw);max-height:68vh;overflow:hidden"), cols = [];
    wrap.className = "vrs-compare";
    [t("pin_left"), t("pin_right")].forEach(function (side, k) {
      var col = el("div", "", "display:flex;flex-direction:column;min-width:0;min-height:0;border:1px solid var(--border,#ccc);border-radius:6px;padding:6px");
      var s = el("select"); s.setAttribute("aria-label", side); s.style.cssText = "margin-bottom:4px";
      var q = el("div", "", "font-size:12px;font-weight:600;margin-bottom:2px"), meta = el("div", "", "font-size:11px;opacity:.7;margin-bottom:4px"), body = el("div", "", "overflow:auto;flex:1;min-height:0");
      var rm = el("button", t("unpin")); rm.type = "button"; rm.style.cssText = "align-self:flex-start;margin-top:4px";
      function fill() {
        s.replaceChildren(); pins.forEach(function (p, i) { s.appendChild(new Option(pinName(p), String(i))); });
      }
      function show() {
        var p = pins[+s.value]; if (!p) { q.textContent = meta.textContent = ""; body.replaceChildren(); return; }
        q.textContent = p.question; meta.textContent = [p.label, p.collections].filter(Boolean).join(" \u00b7 "); renderMd(body, p.answer);
      }
      fill(); s.value = String(k === 0 ? Math.max(0, pins.length - 2) : pins.length - 1); show();
      s.addEventListener("change", show);
      rm.addEventListener("click", function () { var i = +s.value; pins.splice(i, 1); savePins(); if (window.VrsPage && window.VrsPage.refreshHead) window.VrsPage.refreshHead(); cols.forEach(function (c) { c.fill(); c.s.value = String(Math.min(+c.s.value, Math.max(0, pins.length - 1))); c.show(); }); });
      col.append(el("div", side, "font-size:11px;opacity:.6"), s, q, meta, body, rm); wrap.appendChild(col); cols.push({ s: s, fill: fill, show: show });
    });
    window.AppUIDialog.show({ title: t("compare_title"), body: wrap, width: "min(1100px, 95vw)", buttons: [{ text: t("close") }] });
  }
  function headItems(targets) {
    var items = [];
    if (targets && targets.length) items.push({ label: "\u24d8 " + t("detail"), title: t("detail_title"), action: function () { detail(window.VrsPage.current()); } });
    if (targets && targets.length) items.push({ label: "\ud83d\udccc " + t("pin"), title: t("pin_title"), action: pinLatest });
    if (pins.length >= 2) items.push({ label: "\u21c4 " + t("compare") + " (" + pins.length + ")", title: t("compare_title"), action: compare });
    return items;
  }

  // ---- #57 tick all per provider + detail on a collection row ------------------------------------------------------------
  function decorateRow(node, row) {
    var d = (node && node.data) || {}, nameEl = row.querySelector(".tree-name") || row;
    if (row.querySelector(".vrs-row-act")) return;
    if (d.kind === "provider") {
      var b = el("button", "\u2611", "margin-left:auto;flex:none;border:0;background:none;cursor:pointer;opacity:.7;padding:0 6px");
      b.className = "vrs-row-act"; b.type = "button"; b.setAttribute("data-k", "tick_all"); b.setAttribute("data-n", d.p.name); b.title = t("tick_all"); b.setAttribute("aria-label", t("tick_all") + ": " + d.p.name);
      b.addEventListener("click", function (ev) {
        ev.stopPropagation(); ev.preventDefault();
        if (window.VrsPage && window.VrsPage.tickProvider) window.VrsPage.tickProvider(d.p.name);
      });
      row.appendChild(b);
    } else if (d.kind === "collection") {
      var i = el("button", "\u24d8", "margin-left:auto;flex:none;border:0;background:none;cursor:pointer;opacity:.6;padding:0 6px");
      i.className = "vrs-row-act"; i.type = "button"; i.setAttribute("data-k", "detail_title"); i.setAttribute("data-n", d.c.title); i.title = t("detail_title"); i.setAttribute("aria-label", t("detail_title") + ": " + d.c.title);
      i.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); detail([d.c]); });
      row.appendChild(i);
    }
    void nameEl;
  }

  // ---- #65 .docx export ------------------------------------------------------------------------------------------------
  function exportDocx(id) {
    if (!id) return status(t("exp_none"));
    return op("conversations.export_docx", { id: id }).then(function (p) {
      if (!p.ok) return status(errOf(p));
      window.AppUIDialog.confirm(t("exp_confirm", { url: p.url, n: p.footnotes }), function () {
        op("conversations.export_docx", { id: id, confirm: true }).then(function (r) { status(r.ok ? t("exp_done", { url: r.url }) : errOf(r)); });
      });
    });
  }

  // ---- #57 keyboard: Esc stops the running asks, Ctrl+/ focuses the question ----------------------------------------------
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && window.VrsAsk && !document.querySelector("dialog[open], .ui-dialog-overlay")) {
      var stopped = (window.VrsAsk.active ? window.VrsAsk.active() : 0) > 0;
      if (stopped) { window.VrsAsk.stopAll(); if (window.VrsPage && window.VrsPage.stopAll) window.VrsPage.stopAll(); status(t("stop_asks")); }
      else if (window.VrsPage && window.VrsPage.stopAll) window.VrsPage.stopAll();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key === "/") {
      var ta = document.querySelector("#app-content textarea, .ui-chat-input textarea, textarea");
      if (ta) { ev.preventDefault(); ta.focus(); }
    }
  });

  window.VrsUx = { t: t, localeItem: localeItem, onLocale: onLocale, relabel: relabel, templates: templates, detail: detail, headItems: headItems,
    decorateRow: decorateRow, exportDocx: exportDocx, pinLatest: pinLatest, compare: compare, pins: function () { return pins.slice(); },
    fillText: fillText, fieldsOf: fieldsOf };
})();
