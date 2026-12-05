/* AppUIRetrievalChat - ONE chat over ONE OR SEVERAL retrieval collections (ai/vrs "vrs://<provider>/<collection>").
 *
 * One collection ticked: its answer streams into the chat (phase, seconds, the answer so far), follow-ups continue its
 * conversation. Several ticked (or a summary language chosen): every collection is asked on its own (at most
 * capabilities.max_parallel per provider), ONE progress message shows a row per collection (waiting / asking / answered /
 * failed, with Stop and any extra row actions), then an LLM merges the answers into one summary (each collection's own
 * answer is folded below it). Shared by the VRS page (apps/ai/vrs) and the VRS sidebar.
 *
 *   const rc = AppUIRetrievalChat.create({
 *     container,                       // required
 *     targets: [...] | () => [...],    // collections {uri, title, provider?, capabilities?, question_destination?}
 *     messages: [] | () => [],         // the transcript, MUTATED in place (share it to keep a chat across re-mounts; a function is read at each use)
 *     convo: {} | () => ({}),          // uri -> conversation id, mutated (follow-ups)
 *     ask(c, text, convoId, onProgress, onHandle) -> Promise<result>   // default window.VrsAsk.ask
 *     synthesize({question, language, answers}) -> Promise<{ok, summary, model?}>   // default POST <app>/synthesize
 *     language: '' | 'en' | 'ko' | () => ..., app: 'ai/vrs', hrefPrefix: 'rc',
 *     onStatus(text), onChange(messages, 'user' | 'done'), beforeSend(text) -> Promise,
 *     shownChat(messages) -> chat view api | null,      // where live updates go (default: this component's chat)
 *     // ---- slots for later UX items ----
 *     rowActions(row, index, ctx) -> [{label, title?, run(row, index)}],     // extra links in a progress row (Retry ...)
 *     replyFooter(info) -> markdown | '',                // appended to a final reply: citations, follow-ups, feedback, pin
 *        info = {kind:'one'|'many', question, targets, result|answers+summary, message, messages, rid, index(), link(verb, arg, label) -> markdown link,
 *                repaint(), save(), send(text)}: the slot may also fill message.footer (markdown, rendered under the reply and
 *                re-rendered by repaint()), keep working asynchronously (annotate, suggest follow-ups) and then repaint() + save().
 *     onReplyAction(verb, arg, ctx),                     // a click on info.link(verb, arg, label): ctx = {message, messages, index(), repaint, save, send}
 *     templates(host, api),                              // fills a strip ABOVE the input (prompt templates)
 *     answerExtras(result) -> markdown | '',             // default: VrsAsk.tableLink + "Built from" line
 *     // ---- backend-orchestrated fan-out (optional): {start, poll, control} - see askRun below; rowActions then also get ctx.runId ----
 *     orchestrator: {start(targets, text, {language, convo, onRun}), poll(runId, state), control(runId, action, uri)},
 *     t(key, params) -> text,                            // UI strings ('rc.stop', 'rc.n_answered' ...): an AppUII18n.t; an unknown key keeps the English default
 *     compact: bool | () => bool,                        // force the narrow progress rows (icon + tag + seconds); default: the container is < 460 px wide
 *     // AppUIChatView passthrough: rows, placeholder, emptyText, assistantLabel, historyWindow, lazyDetails, markdown
 *   });
 *   rc.chat (the AppUIChatView api) · rc.send(text) · rc.setInput(text) · rc.templatesElement · rc.setMessages(list)
 *   rc.stopAll() · rc.destroy() · rc.messages
 * Enter or Ctrl+Enter in the input sends (Shift+Enter is a newline) - the AppUIChatView composer's own keys.
 * Rows (the `row` in the slots): {uri, title, provider, caps, state: wait|run|ok|err, phase, res, t0, t1, h}. */
const AppUIRetrievalChat = (() => {
  const asks = {};            // ask id -> {rows, stop(row), actions}
  const replyHosts = new Set();   // instances that own reply links ({find(rid), act(verb, arg, msg)})
  let seq = 0, wired = false;
  const secs = ms => Math.max(0, Math.round(ms / 1000)) + ' s';
  const errOf = r => (r && (r._error || r.error)) || 'failed';
  const caps = c => (c && c.capabilities) || {};
  const done = r => r.state === 'ok' || r.state === 'err';

  // one delegated handler for every progress link of every instance: #<prefix>-stop-<ask>-<row|all>, #<prefix>-act-<ask>-<row>-<k>
  function wire() {
    if (wired) return;
    wired = true;
    document.addEventListener('click', ev => {
      const a = ev.target && ev.target.closest && ev.target.closest('a[href^="#"]');
      if (!a) return;
      const d = /^#[a-z]+-do-([a-z0-9]+)-([a-z]+)-(.*)$/.exec(a.getAttribute('href') || '');       // a reply link: info.link(verb, arg, label)
      if (d) {
        for (const inst of [...replyHosts].reverse()) {          // the newest instance first (a re-mounted chat replaces its predecessor)
          const msg = inst.find(d[1]);
          if (msg) { ev.preventDefault(); let arg = d[3]; try { arg = decodeURIComponent(arg); } catch (_e) { /* keep raw */ } inst.act(d[2], arg, msg); return; }
        }
        return;
      }
      const m = /^#[a-z]+-(stop|act)-(\d+)-(\d+|all)(?:-(\d+))?$/.exec(a.getAttribute('href') || '');
      const ask = m && asks[m[2]];
      if (!ask) return;
      ev.preventDefault();
      if (m[1] === 'stop') {
        if (m[3] === 'all' && ask.stopAll) ask.stopAll();            // an orchestrated run: ONE run_control stop (arrived answers are kept + summarized)
        else (m[3] === 'all' ? ask.rows : [ask.rows[+m[3]]]).forEach(r => { if (r) ask.stop(r); });
      } else { const r = ask.rows[+m[3]], act = r && (ask.actions(r, +m[3]) || [])[+m[4]]; if (act && act.run) act.run(r, +m[3]); }
    });
  }

  function citesNote(r) {
    return (r.citations || []).length ? 'Sources: ' + r.citations.slice(0, 15).map(citeLink).join('  ') : '';
  }
  // a source with a page of its own (an FPT item, a VFS file at its line, a VIS node, a web page) is a LINK; the passage shows on hover
  function citeLink(c) {
    const web = u => { const l = u.toLowerCase(); return l.startsWith('http:' + '//') || l.startsWith('https:' + '//') || (u.startsWith('/') && !u.startsWith('/' + '/')); };   // no regex: the minifier reads '//' as a comment
    const href = [c.url, c.uri].map(u => String(u || '')).find(web);
    const title = String(c.title || c.source_id || 'source').replace(/[\[\]]/g, ' ');
    if (!href) return '[' + c.n + '] ' + title;
    const hover = String(c.snippet || '').replace(/\s+/g, ' ').replace(/["()\[\]]/g, "'").slice(0, 200);
    return '[' + c.n + '] [' + title + '](' + href.replace(/\)/g, '%29').replace(/ /g, '%20') + (hover ? ' "' + hover + '"' : '') + ')';
  }
  function providerInfo(c) {
    const cap = caps(c), hints = [cap.follow_ups === false ? 'independent questions' : 'follow-ups',
      cap.source_filter ? 'source filtering supported' : 'all sources', cap.streaming ? 'streaming supported' : 'complete answers',
      'parallel ' + (cap.max_parallel || 4)];
    if (cap.typical_latency_s != null) hints.push('usually ~' + cap.typical_latency_s + ' s');
    return hints.join(' · ');
  }
  function timingText(r) {
    const t = r.timing || {}, parts = [];
    [['provider_queue_ms', 'provider queue'], ['bridge_queue_ms', 'bridge queue'], ['gemini_rpc_ms', 'Gemini'], ['bridge_submit_ms', 'submit'],
     ['bridge_wait_ms', 'wait'], ['normalize_ms', 'normalize'], ['citations_ms', 'citations'],
     ['vrs_total_ms', 'total'], ['prompt_build_ms', 'prompt'], ['llm_ms', 'LLM']].forEach(f => {
      if (typeof t[f[0]] === 'number') parts.push(f[1] + ' ' + t[f[0]].toFixed(1) + ' ms');
    });
    const u = r.usage || {}, input = u.prompt_tokens != null ? u.prompt_tokens : u.input_tokens,
      output = u.completion_tokens != null ? u.completion_tokens : u.output_tokens;
    if (input != null || output != null) parts.push('tokens in/out ' + (input == null ? '?' : input) + '/' + (output == null ? '?' : output));
    return parts.length ? 'Timing: ' + parts.join(' · ') : '';
  }
  function defaultExtras(r) {
    const A = window.VrsAsk;
    if (!A) return '';
    const tl = A.tableLink ? A.tableLink(r) : '', b = A.builtFrom ? A.builtFrom(r) : '';
    return (tl ? '\n\n' + tl : '') + (b ? '\n\n_' + b + '_' : '');
  }

  function create(o = {}) {
    if (!o.container) throw new Error('AppUIRetrievalChat requires a container');
    wire();
    const app = o.app || 'ai/vrs', prefix = o.hrefPrefix || 'rc';
    const own = [], ownConvo = {};
    const getList = () => (typeof o.messages === 'function' ? o.messages() : o.messages) || own;   // a function: always the CURRENT list
    const getConvo = () => (typeof o.convo === 'function' ? o.convo() : o.convo) || ownConvo;
    let destroyed = false, chat = null;
    const targets = () => (typeof o.targets === 'function' ? o.targets() : o.targets) || [];
    const language = () => (typeof o.language === 'function' ? o.language() : o.language) || '';
    const status = text => { try { o.onStatus && o.onStatus(text); } catch (_e) { /* host hook */ } };
    const changed = stage => { try { return o.onChange && o.onChange(getList(), stage); } catch (_e) { return undefined; } };
    const shown = list => (o.shownChat ? o.shownChat(list) : (destroyed ? null : chat));
    const askFn = (c, text, id, onP, onH) => (o.ask || (window.VrsAsk && window.VrsAsk.ask))(c, text, id, onP, onH);
    const synth = o.synthesize || (payload => fetch('/v1/apps/' + app + '/synthesize', {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)})
      .then(r => r.json().catch(() => ({ok: false, _error: 'HTTP ' + r.status})), e => ({ok: false, _error: String(e && e.message || e)})));
    const extras = r => (o.answerExtras ? o.answerExtras(r) : defaultExtras(r)) || '';
    const replyCtx = (msg, list) => ({message: msg, messages: list, index: () => list.indexOf(msg),
      repaint: () => { const i = list.indexOf(msg); if (i >= 0) paintAt(list, i, msg); }, save: () => changed('late'), send: text => chat && chat.send(text)});
    const footer = info => {
      try {
        if (!o.replyFooter) return '';
        info.message.rid = info.message.rid || Math.random().toString(36).slice(2, 8);
        Object.assign(info, replyCtx(info.message, info.messages || getList()), {rid: info.message.rid,
          link: (verb, arg, label) => '[' + label + '](#' + prefix + '-do-' + info.message.rid + '-' + verb + '-' + encodeURIComponent(arg == null ? '' : arg) + ')'});
        return o.replyFooter(info) || '';
      } catch (_e) { return ''; }
    };
    for (const h of [...replyHosts]) if (h.container === o.container) replyHosts.delete(h);    // re-created on the same container: the old one is dead
    const inst = {container: o.container, find: rid => getList().find(m => m && m.rid === rid),
      act: (verb, arg, msg) => { try { o.onReplyAction && o.onReplyAction(verb, arg, replyCtx(msg, getList())); } catch (_e) { /* host hook */ } }};
    replyHosts.add(inst);
    const paintAt = (list, index, msg) => { const c = shown(list); if (c) c.updateMessage(index, msg); };

    // ---- ONE collection: live phase / partial answer, replaced by the answer ----
    function askOne(c, text) {
      const list = getList(), convo = getConvo(), msg = {role: 'assistant', label: c.title, content: ''}, index = list.length, t0 = Date.now();
      let phase = '', partial = '', live = true;
      const liveText = () => (window.VrsAsk && window.VrsAsk.liveText ? window.VrsAsk.liveText(c, phase, partial, Date.now() - t0)
        : '_' + (phase || 'Asking ' + (c.title || c.uri)) + ' \u00b7 ' + secs(Date.now() - t0) + '_' + (partial ? '\n\n' + partial : ''));
      const paint = () => { if (!live) return; msg.content = liveText(); paintAt(list, index, msg); };
      list.push(msg); paint();
      const cv = shown(list); if (cv) cv.appendMessage(msg);
      // a long partial answer is re-rendered as markdown on every paint: repaint it only when it grew, a short one also each second
      const tick = setInterval(() => { if (partial.length < 4000) paint(); }, 1000);
      const follow = caps(c).follow_ups !== false;
      return Promise.resolve(askFn(c, text, follow ? convo[c.uri] || null : null, p => {
        const grew = (p.phase && p.phase !== phase) || (p.partial && p.partial !== partial);
        phase = p.phase || phase; if (p.partial) partial = p.partial;
        if (grew) paint();
        status((p.phase || 'Asking ' + c.title) + ' \u00b7 ' + secs(Date.now() - t0));
      })).then(r => {
        live = false; clearInterval(tick);
        if (r.ok) {
          if (r.conversation_id && follow) convo[c.uri] = r.conversation_id;
          delete msg.label; msg.content = r.answer || '(no answer)';
          if (r.data_version) msg.data_version = r.data_version;          // saved with the chat: an old chat says how old its facts are
          if (r.data_version_links) msg.data_version_links = r.data_version_links;
          msg.content += extras(r);
          const f = footer({kind: 'one', question: text, targets: [c], result: r, message: msg, messages: list});
          if (f) msg.content += '\n\n' + f;
          const s = citesNote(r);
          if (s) list.push({role: 'system', content: s});
        } else { list.splice(list.indexOf(msg), 1); list.push({role: 'system', content: '\u26a0 ' + errOf(r)}); }
        status('Answered in ' + secs(Date.now() - t0));
      }, e => { live = false; clearInterval(tick); list.splice(list.indexOf(msg), 1); list.push({role: 'system', content: '\u26a0 ' + String(e && e.message || e)}); });
    }

    // ---- SEVERAL: a row per collection, then one merged summary ----
    // o.t(key, params): a UI-string translator (AppUII18n.t); it returns the key itself for an unknown one -> the English default
    const L = (key, dflt, p) => { const v = o.t ? o.t('rc.' + key, p) : null; return v && v !== 'rc.' + key ? v : dflt; };
    // a narrow container (a sidebar, a phone): progress rows collapse to icon + tag + seconds (no title / phase / partial text)
    const compactNow = () => { try { return o.compact != null ? (typeof o.compact === 'function' ? !!o.compact() : !!o.compact) : o.container.clientWidth > 0 && o.container.clientWidth < 460; } catch (_e) { return false; } };
    const flat = s => String(s || '').replace(/\s+/g, ' ').trim();
    function progressText(rows, phase, id, extra) {
      const now = Date.now(), n = rows.filter(done).length, going = rows.some(r => r.state === 'wait' || r.state === 'run'), cmp = compactNow();
      const stop = i => (id ? ' [' + (cmp ? '\u25a0' : '\u25a0 ' + L('stop', 'Stop')) + '](#' + prefix + '-stop-' + id + '-' + i + ')' : '');
      const acts = (r, i) => (id && o.rowActions ? (o.rowActions(r, i, {rows, askId: id, runId: extra && extra.runId, compact: cmp}) || []).map((a, k) =>
        ' [' + a.label + '](#' + prefix + '-act-' + id + '-' + i + '-' + k + ')').join('') : '');
      const live = r => (!cmp && r.partial ? '\n  \n  _' + flat(r.partial).slice(-180).replace(/[_*`\[\]]/g, '') + '_' : '');
      return '**' + L('n_answered', n + '/' + rows.length + ' answered', {n, total: rows.length}) + '**' + (phase && !cmp ? ' \u00b7 ' + phase : '') +
        (id && going ? ' [\u25a0 ' + L('stop_all', 'Stop all') + '](#' + prefix + '-stop-' + id + '-all)' : '') + '\n\n' + rows.map((r, i) => {
        const tag = '[C' + (i + 1) + ']' + (cmp ? '' : ' ' + r.title);
        if (r.state === 'wait') return '- \u23f8 ' + tag + (cmp ? '' : ' \u2014 ' + L('waiting', 'waiting')) + stop(i) + acts(r, i);
        if (r.state === 'run') return '- \u23f3 ' + tag + ' \u2014 ' + (cmp ? '' : L('asking', 'asking') + '\u2026 ') + secs(now - r.t0) + (r.phase && !cmp ? ' - ' + r.phase : '') + stop(i) + acts(r, i) + live(r);
        if (r.state === 'ok') return '- \u2705 ' + tag + ' \u2014 ' + (cmp ? '' : L('answered_in', 'answered in') + ' ') + secs(r.t1 - r.t0) + ((r.res.citations || []).length && !cmp ? ' · ' + L('n_sources', r.res.citations.length + ' sources', {n: r.res.citations.length}) : '') + acts(r, i);
        return '- \u26a0 ' + tag + ' \u2014 ' + String(errOf(r.res)).slice(0, cmp ? 40 : 120) + acts(r, i);
      }).join('\n');
    }
    function askMany(t, text) {
      if (o.orchestrator && (!o.orchestrator.enabled || o.orchestrator.enabled()) && !(window.VrsAsk && window.VrsAsk.structuredOf && window.VrsAsk.structuredOf(text))) return askRun(t, text);
      const list = getList(), convo = getConvo(), lang = language();
      const rows = t.map(c => ({uri: c.uri, title: c.title, provider: c.provider || (window.AppUIProviderUri ? AppUIProviderUri.providerOf(c.uri) : String(c.uri).split('/')[2]), caps: caps(c), state: 'wait', res: null}));
      const id = String(++seq);
      const msg = {role: 'assistant', label: 'Asking ' + t.length + ' collections', content: progressText(rows, '', id)}, index = list.length;
      list.push(msg);
      const cv = shown(list); if (cv) cv.appendMessage(msg);
      let phase = '', live = true, finished = 0, finishRow = null;
      const running = {};
      const paint = () => { if (live) msg.content = progressText(rows, phase, id); paintAt(list, index, msg); };
      const tick = setInterval(paint, 1000);
      asks[id] = {rows, actions: (r, i) => (o.rowActions ? o.rowActions(r, i, {rows, askId: id}) : []), stop: r => {
        if (r.state === 'run' && r.h) r.h.stop();                       // its promise resolves at once with "Stopped."
        else if (r.state === 'wait' && finishRow) finishRow(r, {ok: false, cancelled: true, _error: 'Stopped.'});
      }};
      const all = new Promise(resolve => {
        finishRow = (r, res) => {
          if (done(r)) return;
          const wasRunning = r.state === 'run';
          r.res = res; r.t1 = Date.now(); r.t0 = r.t0 || r.t1; r.state = res.ok ? 'ok' : 'err';
          if (wasRunning) running[r.provider]--;
          finished++; paint(); status(finished + '/' + rows.length + ' answered');
          if (finished === rows.length) resolve(); else schedule();
        };
        function schedule() {
          rows.forEach(r => {
            if (r.state !== 'wait' || (running[r.provider] || 0) >= (r.caps.max_parallel || 4)) return;
            running[r.provider] = (running[r.provider] || 0) + 1;
            r.state = 'run'; r.t0 = Date.now(); paint();
            Promise.resolve(askFn({uri: r.uri, title: r.title, capabilities: r.caps}, text, r.caps.follow_ups === false ? null : convo[r.uri] || null,
              p => { r.phase = p.phase || r.phase; paint(); }, h => { r.h = h; })).then(res => {
              if (res.ok && res.conversation_id && r.caps.follow_ups !== false) convo[r.uri] = res.conversation_id;
              finishRow(r, res);
            }, e => finishRow(r, {ok: false, _error: String(e && e.message || e)}));
          });
        }
        schedule();
      });
      return all.then(() => {
        const answers = rows.map(r => Object.assign({uri: r.uri, title: r.title}, r.res || {ok: false}));
        const details = answers.map((a, i) => ({
          title: '[C' + (i + 1) + '] ' + rows[i].title + (a.ok ? ' · ' + secs(rows[i].t1 - rows[i].t0) : ' \u2014 no answer'),
          content: a.ok ? a.answer : '\u26a0 ' + errOf(a),
          meta: [a.ok ? citesNote(a) : '', timingText(a), providerInfo(t[i])].filter(Boolean).join('\n')}));
        const okN = answers.filter(a => a.ok).length;
        if (!okN) { live = false; msg.label = 'No collection answered'; msg.content = progressText(rows); msg.details = details; paint(); return undefined; }
        phase = 'summarizing with the LLM\u2026'; paint(); status('Summarizing ' + okN + ' answers\u2026');
        const t0 = Date.now();
        return Promise.resolve(synth({question: text, language: lang || undefined, answers: answers.map(a => ({
          uri: a.uri, title: a.title, ok: !!a.ok, answer: a.answer, citations: a.citations, _error: a.ok ? undefined : errOf(a)}))})).then(s => {
          live = false;
          if (s.ok) {
            msg.label = 'Summary of ' + okN + '/' + rows.length + ' collections · ' + (s.model || s.backend || 'LLM') + ' · ' + secs(Date.now() - t0);
            msg.content = s.summary;
            const f = footer({kind: 'many', question: text, targets: t, answers, summary: s, rows, message: msg, messages: list});
            if (f) msg.content += '\n\n' + f;
          } else {
            msg.label = okN + '/' + rows.length + ' collections answered (summary failed: ' + String(s.error || errOf(s)).slice(0, 120) + ')';
            msg.content = progressText(rows);
          }
          const st = timingText(s);
          msg.details = st ? details.concat([{title: 'Summary timing', content: st}]) : details; paint();
          status(okN + '/' + rows.length + ' answered' + (s.ok ? ' \u00b7 summarized' : ' \u00b7 summary failed'));
        });
      }).finally(() => { clearInterval(tick); live = false; delete asks[id]; });
    }

    // ---- SEVERAL, orchestrated by the backend (ai/vrs ask_many with a run_id): the page polls run_status for the rows, each
    // collection's growing partial answer and the streamed summary; Stop / Retry go through run_control. Stop (all) keeps the
    // answers that arrived and summarizes them. o.orchestrator = {start(targets, text, {language, convo, onRun(runId)}) ->
    // Promise<{ok, answers[], summary{ok, summary, model}, _error}>, poll(runId, state) -> Promise<{rows[], phase, summary}>,
    // control(runId, action, uri) -> Promise}  (apps/ai/vrs/page/assets/vrs_run.js)
    const RUN_STATE = {waiting: 'wait', asking: 'run', retrying: 'run', answered: 'ok', cached: 'ok', failed: 'err', stopped: 'err', skipped: 'err'};
    function askRun(t, text) {
      const list = getList(), convo = getConvo(), lang = language(), orch = o.orchestrator;
      const rows = t.map(c => ({uri: c.uri, title: c.title, provider: c.provider || (window.AppUIProviderUri ? AppUIProviderUri.providerOf(c.uri) : String(c.uri).split('/')[2]), caps: caps(c), state: 'wait', res: {}, t0: Date.now(), t1: 0}));
      const id = String(++seq), byUri = {};
      rows.forEach(r => { byUri[r.uri] = r; });
      const msg = {role: 'assistant', label: L('asking_n', 'Asking ' + t.length + ' collections', {n: t.length}), content: ''}, index = list.length;
      let phase = '', live = true, runId = null, summaryText = '', polling = false;
      const pstate = {since: 0, tail: ''};
      const paint = () => {
        if (live) msg.content = progressText(rows, phase, id, {runId}) + (summaryText ? '\n\n---\n\n' + summaryText : '');
        paintAt(list, index, msg);
      };
      msg.content = progressText(rows, '', id, {runId});
      list.push(msg);
      const cv = shown(list); if (cv) cv.appendMessage(msg);
      const control = (action, uri) => (runId ? Promise.resolve(orch.control(runId, action, uri)).then(() => poll(), () => {}) : Promise.resolve());
      asks[id] = {rows, runId: () => runId, actions: (r, i) => (o.rowActions ? o.rowActions(r, i, {rows, askId: id, runId, control}) : []),
        stop: r => { if (!done(r)) control('stop_collection', r.uri); },
        stopAll: () => control('stop')};
      function poll() {
        if (polling || !runId || !live) return Promise.resolve();
        polling = true;
        return Promise.resolve(orch.poll(runId, pstate)).then(s => {
          if (!s || !live) return;
          (s.rows || []).forEach(sr => {
            const r = byUri[sr.uri]; if (!r) return;
            const next = RUN_STATE[sr.state] || 'wait';
            if (next === 'run' && r.state !== 'run') r.t0 = Date.now();
            if (next === 'ok' && r.state !== 'ok') { r.t1 = r.t0 + Math.max(0, Math.round((sr.seconds || 0) * 1000)); r.res = r.res && r.res.ok ? r.res : {ok: true, citations: []}; }
            if (next === 'err') { r.t1 = Date.now(); r.res = {ok: false, _error: sr.reason || sr.error || sr.state}; }
            r.state = next; r.partial = next === 'run' ? sr.partial || '' : '';
          });
          if (s.phase) phase = s.phase === 'asking' ? '' : s.phase;
          if (typeof s.summary === 'string' && s.summary) summaryText = s.summary;
          paint(); status(rows.filter(done).length + '/' + rows.length + ' answered' + (phase ? ' \u00b7 ' + phase : ''));
        }, () => {}).then(() => { polling = false; });
      }
      const tick = setInterval(() => { poll(); paint(); }, 700);
      const t0 = Date.now();
      return Promise.resolve(orch.start(t, text, {language: lang || undefined, convo: Object.assign({}, convo),
        onRun: rid => { runId = rid; poll(); }})).then(res => {
        live = false; clearInterval(tick); delete asks[id];
        res = res || {ok: false, _error: 'no result'};
        const answers = (res.answers || []).map(a => Object.assign({}, a));
        const aBy = {}; answers.forEach(a => { aBy[a.uri] = a; });
        rows.forEach(r => {                                               // the final answers replace the polled placeholders
          const a = aBy[r.uri]; r.partial = '';
          if (!a) { if (!done(r)) { r.state = 'err'; r.res = {ok: false, _error: res._error || 'no answer'}; r.t1 = r.t1 || Date.now(); } return; }
          r.res = a; r.state = a.ok ? 'ok' : 'err'; r.t1 = r.t1 || Date.now();
          if (a.ok && a.conversation_id && r.caps.follow_ups !== false) convo[r.uri] = a.conversation_id;
        });
        const ordered = rows.map(r => aBy[r.uri] || Object.assign({uri: r.uri, title: r.title}, r.res));
        const details = ordered.map((a, i) => ({
          title: '[C' + (i + 1) + '] ' + rows[i].title + (a.ok ? ' \u00b7 ' + secs(rows[i].t1 - rows[i].t0) : ' \u2014 ' + L('no_answer', 'no answer')),
          content: a.ok ? a.answer : '\u26a0 ' + errOf(a),
          meta: [a.ok ? citesNote(a) : '', timingText(a), providerInfo(t[i])].filter(Boolean).join('\n')}));
        const okN = ordered.filter(a => a.ok).length, s = res.summary || {};
        if (!okN) {
          msg.label = L('none_answered', 'No collection answered'); msg.content = progressText(rows); msg.details = details; paint(); status(errOf(res));
          return undefined;
        }
        if (s.ok && s.summary) {
          msg.label = L('summary_of', 'Summary of ' + okN + '/' + rows.length + ' collections', {n: okN, total: rows.length}) + ' \u00b7 ' + (s.model || s.backend || 'LLM') + ' \u00b7 ' + secs(Date.now() - t0);
          msg.content = s.summary;
          const f = footer({kind: 'many', question: text, targets: t, answers: ordered, summary: s, rows, message: msg, messages: list});
          if (f) msg.content += '\n\n' + f;
        } else {
          msg.label = okN + '/' + rows.length + ' collections answered (summary failed: ' + String(s.error || s._error || errOf(res)).slice(0, 120) + ')';
          msg.content = progressText(rows);
        }
        const st = timingText(s);
        msg.details = st ? details.concat([{title: 'Summary timing', content: st}]) : details; paint();
        status(okN + '/' + rows.length + ' answered' + (s.ok ? ' \u00b7 summarized' : ' \u00b7 summary failed'));
        return undefined;
      }, e => {
        live = false; clearInterval(tick); delete asks[id];
        list.splice(list.indexOf(msg), 1); list.push({role: 'system', content: '\u26a0 ' + String(e && e.message || e)});
      });
    }

    // ---- the chat view + slots ----
    function onSend(text) {
      const t = targets();
      if (!t.length) return undefined;
      return Promise.resolve(o.beforeSend ? o.beforeSend(text) : null).then(() => {
        const mine = chat, messages = getList();
        messages.push({role: 'user', content: text});
        if (mine) { mine.setMessages(messages); mine.setBusy(true); }
        changed('user');
        return (t.length > 1 || language() ? askMany(t, text) : askOne(t[0], text)).then(() => {
          if (t.length === 1 && shown(messages)) shown(messages).setMessages(messages);   // re-render the final reply
        }).finally(() => Promise.resolve(changed('done')).finally(() => { if (mine) mine.setBusy(false); }));
      });
    }
    const t0 = targets(), many = t0.length > 1;
    chat = AppUIChatView.create({container: o.container, markdown: o.markdown !== false, lazyDetails: o.lazyDetails !== false,
      historyWindow: o.historyWindow || 50, rows: o.rows || 3,
      assistantLabel: o.assistantLabel || (many ? 'Summary' : (t0[0] && t0[0].title) || 'Assistant'),
      placeholder: o.placeholder || (many ? L('ask_all', 'Ask all ' + t0.length + ' collections\u2026', {n: t0.length}) : L('ask_one', 'Ask ' + ((t0[0] && t0[0].title) || 'the collection') + '\u2026', {title: (t0[0] && t0[0].title) || ''})),
      emptyText: o.emptyText || (many ? L('empty_many', 'The question goes to every ticked collection; an LLM merges the answers (each point tagged [C1], [C2]\u2026).')
        : L('empty_one', 'Answers come only from this collection.')),
      onSend});
    chat.setMessages(getList());
    const api = {chat, get messages() { return getList(); }, get convo() { return getConvo(); },
      send: text => chat.send(text),
      setInput(text) { chat.input.value = String(text == null ? '' : text); chat.input.focus(); },
      setMessages(list) { const m = getList(); m.length = 0; Array.prototype.push.apply(m, list || []); chat.setMessages(m); },
      stopAll() { Object.keys(asks).forEach(k => { if (asks[k].stopAll) asks[k].stopAll(); else asks[k].rows.forEach(r => asks[k].stop(r)); }); },
      destroy() { destroyed = true; replyHosts.delete(inst); chat.destroy(); },
      templatesElement: null};
    if (o.templates) {                                   // a strip above the input: the templates slot
      const host = document.createElement('div'); host.className = 'ui-rc-templates';
      host.style.cssText = 'padding:0 0 4px';
      chat.input.parentNode.insertBefore(host, chat.input);
      api.templatesElement = host;
      try { o.templates(host, api); } catch (e) { host.textContent = 'Templates unavailable: ' + (e && e.message || e); }
    }
    return api;
  }
  return {create, providerInfo, timingText};
})();
window.AppUIRetrievalChat = AppUIRetrievalChat;
