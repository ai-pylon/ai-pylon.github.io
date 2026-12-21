(() => {
  'use strict';
  // office/teams_chat - Pylon in Microsoft Teams: channels (plain / Pylon, audience), the thread conversations (view,
  // remove), the listener and stats. All work runs on the laptop; this page only calls the app's ops.
  const APP_ID = 'office/teams_chat';
  let app, toastEl, statusEl, chanEl, threadEl, statsEl, demoEl, usageEl, searchEl, healthEl, form = {};
  let channels = {};
  // the host whose Teams side this page shows (#17): '' = this host; e.g. 'remote' (24/7) through providers/pylon
  const HOST_KEY = 'office.teams_chat.host';
  let host = localStorage.getItem(HOST_KEY) ?? null;

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const btn = (label, fn, primary = false) => {
    const b = el('button', label, primary ? 'btn primary' : 'btn');
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const field = (label, input) => { const l = el('label', label); l.append(input); return l; };
  const select = (pairs, value) => {
    const s = el('select');
    for (const [text, v] of pairs) { const o = el('option', text); o.value = String(v); s.append(o); }
    if (value != null) s.value = String(value);
    return s;
  };
  const api = async (op, args = {}, timeout = 60000) => {
    const d = host
      ? await AppUIApi.operation('providers/pylon', 'call', { host, app: APP_ID, op, args, confirm: true,
        timeout: Math.round(timeout / 1000) }, { timeout: timeout + 15000 })
      : await AppUIApi.operation(APP_ID, op, args, { timeout });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    toastEl.textContent = msg;
    toastEl.className = 'tc-toast' + (tone ? ' ' + tone : '');
    app?.setStatus?.(msg);
  }
  const when = (s) => (s ? new Date(typeof s === 'number' ? s * 1000 : s).toLocaleString() : '-');
  const table = (heads) => {
    const t = el('table', null, 'tc-table');
    const tr = el('tr');
    for (const h of heads) tr.append(el('th', h));
    t.append(tr);
    return t;
  };
  const wrapTable = (t) => { const w = el('div', null, 'tc-table-wrap'); w.append(t); return w; };

  // ---- status ----
  async function pickHost() {
    if (host === null) {
      // first visit: show the host that runs the listener (this host when it does, else remote)
      const here = await AppUIApi.operation(APP_ID, 'status', {}, { timeout: 30000 }).catch(() => null);
      host = here && here.ok && here.config && here.config.listener === false ? 'remote' : '';
      form.host.value = host;
    }
  }
  // a part of page_state, or null when it failed (its loader then asks for it on its own)
  const part = (ps, name) => (ps && ps[name] && ps[name].ok !== false ? ps[name] : null);

  async function loadStatus(pre) {
    await pickHost();
    const s = pre || await api('status');
    const c = s.config || {};
    const l = s.listener || {};
    const last = l.last || {};
    statusEl.replaceChildren(
      el('span', l.running ? 'listener running' : 'listener stopped', 'tc-pill ' + (l.running ? 'on' : 'off')),
      el('span', s.listener_host && s.listener_host !== 'self'
        ? `the listener runs on ${s.listener_host}: channel changes made here are applied there too`
        : `the listener runs on ${host || 'this host'}`, 'tc-meta'),
      el('span', `mode ${c.mode}${c.model ? ' / ' + c.model : ''} · ask at ${c.context_ask_pct}% · transports: ${Object.keys(c.teams || {}).join(', ') || 'none'}`),
      el('span', l.at ? `last round ${when(l.at)}: ${last.pings ?? 0} ping(s), ${last.answered ?? 0} answered${l.error ? ' · ' + l.error : ''}` : ''),
    );
    if ((s.endpoints_missing || []).length) statusEl.append(el('span', 'missing flow endpoints: ' + s.endpoints_missing.join(', '), 'tc-toast err'));
    form.ask.value = c.context_ask_pct;
    channels = s.channels || {};
    paintChannels();
    paintDemoChannels();
    return s;
  }

  async function toggleListener(start) {
    try {
      await api('listener', { action: start ? 'start' : 'stop', confirm: true });
      tell(start ? 'Listener started.' : 'Listener stopped.', 'ok');
      await loadStatus();
    } catch (e) { tell('Listener: ' + e.message, 'err'); }
  }

  async function saveAsk() {
    try {
      await api('configure', { context_ask_pct: Number(form.ask.value), confirm: true });
      tell('Saved: the threads ask at ' + form.ask.value + '% context.', 'ok');
    } catch (e) { tell('Save failed: ' + e.message, 'err'); }
  }

  // ---- channels ----
  function paintChannels() {
    chanEl.replaceChildren();
    const names = Object.keys(channels).sort();
    if (!names.length) { chanEl.append(el('div', 'No channels yet.', 'tc-empty')); return; }
    const t = table(['Channel', 'Pylon', 'Audience', 'Layout', 'Workspace (files, outputs)', 'Options', 'Answering since', '']);
    for (const name of names) {
      const ch = channels[name];
      const tr = el('tr');
      const nm = el('td'); nm.append(el('div', name), el('div', ch.id, 'tc-mono'));
      const py = el('td'); py.append(el('span', ch.pylon ? 'Pylon' : 'plain', 'tc-pill ' + (ch.pylon ? 'on' : 'off')));
      const aud = select([['owner only', 'owner'], ['anyone in the team', 'anyone']], ch.audience || 'owner');
      aud.disabled = !ch.pylon;
      aud.onchange = () => change(name, { audience: aud.value });
      const audTd = el('td'); audTd.append(aud);
      // Teams' layout: 'threads' (chat-like, threaded replies - like General) or 'posts'
      const lay = select([['threads', 'threads'], ['posts', 'posts'], ['?', '']], ch.layout || '');
      lay.onchange = () => { if (lay.value) change(name, { layout: lay.value }); };
      const layTd = el('td'); layTd.append(lay);
      // the channel's workspace: its attachments are kept in <ws>/teams-attachments/ (office/teams_chat #18)
      const ws = el('input'); ws.value = ch.workspace || ''; ws.placeholder = 'none'; ws.size = 10;
      ws.title = ch.workspace_dir ? 'kept in ' + ch.workspace_dir : 'a workspace name, e.g. RRP';
      ws.onchange = () => change(name, { workspace: ws.value.trim() });
      const wsTd = el('td'); wsTd.append(ws);
      // options: Kiro runs in the workspace folder (owner, #26); a plain channel where 'pylon, ...' asks Pylon (#33)
      const opt = el('td');
      const check = (label, on, title, fn) => {
        const l = el('label', null, 'tc-meta'); const c = el('input'); c.type = 'checkbox'; c.checked = !!on; c.title = title;
        c.onchange = () => fn(c.checked); l.append(c, document.createTextNode(' ' + label)); return l;
      };
      // a handler turns the channel into a converter: files / text in, PlantUML (rendered), ASCII art or a description out
      const hd = select([['chat', 'chat'], ['doc_to_md (documents)', 'doc_to_md'], ['to_plantuml (earlier name)', 'to_plantuml']], ch.handler || 'chat');
      hd.title = 'chat: Pylon answers like a conversation. doc_to_md: docx, pptx, pdf or images - graphic pages become PlantUML (or ASCII / a description), the rest Markdown; a .md + an AppForge viewer link';
      hd.onchange = () => change(name, { handler: hd.value });
      opt.append(hd);
      if (ch.handler === 'doc_to_md' || ch.handler === 'to_plantuml') {
        const out = select([['PlantUML + image', 'plantuml'], ['ASCII art', 'ascii'], ['text description', 'text']], ch.output || 'plantuml');
        out.title = 'the default output; a message can ask for another one with "as ascii" or "as text"';
        out.onchange = () => change(name, { output: out.value });
        const pr = el('input'); pr.value = ch.prompt || ''; pr.placeholder = 'extra instructions for this channel'; pr.size = 28;
        pr.title = "this channel's purpose, added to the conversion prompt (e.g. 'these are RAN signalling flows; use sequence diagrams')";
        pr.onchange = () => change(name, { prompt: pr.value.trim() });
        const pg = el('input'); pg.type = 'number'; pg.min = 1; pg.max = 30; pg.value = ch.max_pages || 6; pg.style.width = '3.5em';
        pg.title = 'graphic pages turned into diagrams per document';
        pg.onchange = () => change(name, { max_pages: Number(pg.value) || 6 });
        const gm = el('input'); gm.type = 'number'; gm.min = 1; gm.max = 100; gm.value = ch.graphic_min || 4; gm.style.width = '3.5em';
        gm.title = 'graphic score threshold (picture/chart 4, connector 2, box/line/group 1 per object)';
        gm.onchange = () => change(name, { graphic_min: Number(gm.value) || 4 });
        const dbgBox = check('debug', ch.debug !== false, 'add the debug block (per page verdict, score, timings) to each answer', (v) => change(name, { debug: v }));
        // presets (TODO #51): one click sets the output + the channel's instructions
        const pre = select([['preset…', ''], ...Object.keys(PRESETS).map((k) => [k, k])], '');
        pre.title = 'apply a preset: the output and the instructions of this channel';
        pre.onchange = () => { const p = PRESETS[pre.value]; if (p) change(name, p); };
        const test = btn('Test', () => testHandler(name));
        test.title = 'convert a sample description with this channel\'s settings and show the answer here';
        opt.append(out, pr, el('span', ' diagrams ', 'tc-meta'), pg, el('span', ' min score ', 'tc-meta'), gm, dbgBox, pre, test);
      }
      if (ch.pylon) {
        const k = check('Kiro in workspace', ch.kiro_cwd, 'the owner\'s answers run Kiro inside the workspace folder with its own file / shell tools', (v) => change(name, { kiro_cwd: v }));
        k.querySelector('input').disabled = !ch.workspace;
        opt.append(k);
      } else {
        opt.append(check("'pylon, ...' asks Pylon", ch.summon, "the owner's messages starting with 'pylon,' are answered", (v) => change(name, { summon: v })));
      }
      const act = el('td');
      act.append(btn(ch.pylon ? 'Make plain' : 'Enable Pylon', () => change(name, { pylon: !ch.pylon })));
      if (name !== 'general') act.append(btn('Reset', () => resetChannel(name)), btn('Delete', () => deleteChannel(name)));   // Teams cannot delete General
      tr.append(nm, py, audTd, layTd, wsTd, opt, el('td', ch.pylon ? when(ch.since) : '-'), act);
      t.append(tr);
    }
    chanEl.append(wrapTable(t));
  }

  // handler presets (TODO #51): output + the channel's instructions in one click
  const PRESETS = {
    'sequence diagrams only': { output: 'plantuml', prompt: 'Always use a PlantUML sequence diagram: participants for the systems, messages in order, notes for conditions.' },
    'ASCII for terminals': { output: 'ascii', prompt: 'The result is read in a terminal: keep the drawing within 80 columns.' },
    'RAN signalling': { output: 'plantuml', prompt: 'These are 3GPP RAN signalling flows (UE, gNB, eNB, AMF, SMF, UPF): use sequence diagrams with the exact 3GPP message names and the interface (Uu, NG-C, Xn) as a note.' },
    'plain description': { output: 'text', prompt: '' },
  };

  async function testHandler(name) {
    const body = el('div', 'Converting the sample with this channel\'s settings…', 'tc-msgs');
    AppUIDialog.show({ title: 'Test: ' + name, body, width: '720px', buttons: [{ text: 'Close' }] });
    try {
      const r = await api('handler_run', { channel: name, sample: true, confirm: true }, 300000);
      body.replaceChildren(el('div', `${r.seconds} s`, 'tc-meta'), el('pre', r.markdown || r.reply || '(no answer)'));
    } catch (e) { body.textContent = 'Test failed: ' + e.message; }
  }

  async function change(name, patch) {
    try {
      const r = await api('channel_add', Object.assign({ name, confirm: true }, patch), 120000);
      tell(`${name}: ${r.channel.pylon ? 'Pylon, ' + r.channel.audience : 'plain'}${r.channel.layout ? ', ' + r.channel.layout + ' layout' : ''}${r.note ? ' (' + r.note + ')' : ''}.`, r.note ? 'err' : 'ok');
      await loadStatus();
    } catch (e) { tell(name + ': ' + e.message, 'err'); }
  }

  // Clear a channel completely: deleted messages leave 'This message has been deleted' placeholders in Teams, so the
  // channel is deleted and created again with the same settings (General excluded).
  function resetChannel(name) {
    AppUIDialog.confirm(`Reset the channel "${name}"? It is deleted in Teams with ALL its messages (Teams can restore it for about 30 days) and created again empty with the same settings. Its conversations here are forgotten.`, async () => {
      tell(`Resetting ${name}…`);
      try {
        const r = await api('channel_reset', { name, confirm: true }, 600000);
        tell(`${name} reset: a new empty "${r.display_name}" channel; ${r.threads_forgotten} thread(s) forgotten${r.note ? ' (' + r.note + ')' : ''}.`, r.note ? 'err' : 'ok');
        await loadStatus();
        await Promise.all([loadThreads(), loadLayouts()]);
      } catch (e) { tell('Reset failed: ' + e.message, 'err'); }
    }, { title: 'Reset channel' });
  }

  function deleteChannel(name) {
    AppUIDialog.confirm(`Delete the channel "${name}"? It is deleted in Teams with ALL its messages (Teams can restore it for about 30 days) and forgotten here.`, async () => {
      tell(`Deleting ${name}…`);
      try {
        const r = await api('channel_delete', { name, confirm: true }, 300000);
        tell(`${name} deleted; ${r.threads_forgotten} thread(s) forgotten${r.note ? ' (' + r.note + ')' : ''}.`, r.note ? 'err' : 'ok');
        await loadStatus();
      } catch (e) { tell('Delete failed: ' + e.message, 'err'); }
    }, { title: 'Delete channel' });
  }

  async function createChannel() {
    const name = form.name.value.trim().toLowerCase();
    if (!name) { tell('Give the channel a short name.', 'err'); return; }
    const args = { name, display_name: form.display.value.trim() || name, pylon: form.pylon.value === '1',
      audience: form.audience.value, layout: form.layout.value, confirm: true };
    AppUIDialog.confirm(`Create the channel "${args.display_name}" in the team (${args.pylon ? 'Pylon, ' + args.audience : 'plain'})?`, async () => {
      try {
        await api('channel_create', args, 180000);
        tell(`Created ${args.display_name}.`, 'ok');
        form.name.value = ''; form.display.value = '';
        await loadStatus();
      } catch (e) { tell('Create failed: ' + e.message, 'err'); }
    }, { title: 'Create channel' });
  }

  async function loadLayouts() {
    try {
      channels = (await api('channels', { refresh: true }, 120000)).channels || channels;   // reads each layout from Teams
      paintChannels();
    } catch (e) { tell('Layouts not read: ' + e.message, 'err'); }
  }

  // ---- threads ----
  async function loadThreads(pre) {
    const d = pre || await api('threads');
    threadEl.replaceChildren();
    const rows = d.threads || [];
    if (!rows.length) { threadEl.append(el('div', 'No thread conversations in the last two days.', 'tc-empty')); return; }
    const t = table(['Thread', 'Channel', 'Last activity', 'Context', 'Backend / model', 'Kiro session', 'Outputs', '']);
    for (const r of rows) {
      const tr = el('tr');
      tr.setAttribute('data-thread', r.parent);
      const act = el('td');
      act.append(btn('View', () => view(r)), btn('Model…', () => prefs(r)), btn('Delete', () => remove(r)));
      tr.append(el('td', r.title || '(untitled)'), el('td', r.label), el('td', when(r.at)),
        el('td', r.context_pct == null ? '-' : Math.round(r.context_pct) + '%'),
        el('td', `${r.backend || 'default'} / ${r.model || 'auto'}`, r.backend || r.model ? '' : 'tc-meta'),
        el('td', r.session || '-', 'tc-mono'),
        el('td', (r.outputs || []).join(', ') || '-', 'tc-meta'), act);
      t.append(tr);
    }
    threadEl.append(wrapTable(t));
  }

  async function view(r) {
    const body = el('div', 'Loading…', 'tc-msgs');
    const d = AppUIDialog.show({ title: r.title || 'Thread', body, width: '680px', buttons: [{ text: 'Close' }] });
    try {
      const m = await api('thread', { channel: r.label, parent: r.parent }, 120000);
      body.replaceChildren();
      for (const x of m.messages || []) {
        const b = el('div', null, 'tc-msg' + (x.bot ? ' bot' : '') + (x.deleted ? ' deleted' : ''));
        b.append(el('div', `${x.from} · ${when(x.at)}${x.deleted ? ' · deleted' : ''}`, 'tc-meta'), el('div', x.deleted ? '(deleted)' : x.text));
        body.append(b);
      }
      if (!body.childNodes.length) body.append(el('div', 'No messages.', 'tc-empty'));
    } catch (e) { body.textContent = 'Failed: ' + e.message; }
    return d;
  }

  // a thread's own backend / model (#15: like /backend and /model in the thread)
  async function prefs(r) {
    const body = el('div', 'Loading…', 'tc-form');
    const d = AppUIDialog.show({ title: 'Backend and model: ' + (r.title || r.parent), body, width: '460px', buttons: [{ text: 'Close' }] });
    try {
      const o = await api('thread_prefs', { pool: r.pool, confirm: true }, 60000);
      const bk = select([['default', 'default'], ...(o.backends || []).map((b) => [b, b])], r.backend || 'default');
      const md = select([['auto', 'auto'], ...(o.models || []).map((m) => [m, m])], r.model || 'auto');
      const save = btn('Save', async () => {
        const args = { pool: r.pool, confirm: true };
        if (bk.value !== (r.backend || 'default')) args.backend = bk.value;
        else if (md.value !== (r.model || 'auto')) args.model = md.value;
        if (!args.backend && !args.model) { tell('Nothing changed.'); return; }
        try {
          const res = await api('thread_prefs', args, 120000);
          tell((res.messages || []).join(' ').replace(/\*\*/g, '') || 'Saved.', 'ok');
          if (d) AppUIDialog.close(d);
          await loadThreads();
        } catch (e) { tell('Not saved: ' + e.message, 'err'); }
      }, true);
      body.replaceChildren(field('Backend', bk), field('Model (of ' + o.backend + ')', md),
        el('div', 'A new backend starts with its default model; pick the model after saving it.', 'tc-meta'), save);
    } catch (e) { body.textContent = 'Failed: ' + e.message; }
  }

  function remove(r) {
    AppUIDialog.confirm(`Delete the thread "${r.title || r.parent}"? Its messages are removed from Teams (the ones you may delete), its Kiro conversation is forgotten and its records here are dropped.`, async () => {
      try {
        const d = await api('delete_thread', { channel: r.label, parent: r.parent, confirm: true }, 300000);
        const kept = (d.not_deleted || []).length;
        tell(`Deleted ${d.deleted_in_teams} message(s) in Teams` + (kept ? `; ${kept} kept: ${d.not_deleted[0].why}` : '') + '.', kept ? 'err' : 'ok');
        await loadThreads();
      } catch (e) { tell('Delete failed: ' + e.message, 'err'); }
    }, { title: 'Delete thread' });
  }

  // ---- feature demo: the app posts a thread AS YOU in a Pylon channel, step by step; Pylon answers each step live ----
  let demoTimer = null;
  function paintDemo(d) {
    demoEl.replaceChildren();
    if (!d || !d.state) { demoEl.append(el('div', 'No demo run yet.', 'tc-empty')); return; }
    demoEl.append(el('div', `${d.state} · ${d.channel} · started ${when(d.started)}${d.error ? ' · ' + d.error : ''}`,
      d.state === 'failed' ? 'tc-toast err' : 'tc-meta'));
    for (const s of d.steps || []) {
      const b = el('div', null, 'tc-msg bot');
      b.setAttribute('data-step', s.step);
      b.append(el('div', `${s.step}: ${s.text}`, 'tc-meta'), el('div', s.answer_s == null ? '(no answer)' : `${s.answer_s} s · ${s.reply}`));
      demoEl.append(b);
    }
  }
  async function pollDemo(pre) {
    try {
      const d = (pre || await api('demo_status')).demo || {};
      paintDemo(d);
      if (d.state === 'running') { demoTimer = setTimeout(pollDemo, 3000); return; }
      demoTimer = null;
      if (d.state) { tell(`Demo ${d.state}${d.error ? ': ' + d.error : ''}.`, d.state === 'done' ? 'ok' : 'err'); void loadThreads(); }
    } catch (e) { tell('Demo status: ' + e.message, 'err'); }
  }
  async function runDemo() {
    const channel = form.demoCh.value;
    if (!channel) { tell('No Pylon channel to run the demo in.', 'err'); return; }
    try {
      await api('demo', { channel, confirm: true });
      tell(`Demo started in ${channel}: watch the thread in Teams.`, 'ok');
      if (demoTimer) clearTimeout(demoTimer);
      demoTimer = setTimeout(pollDemo, 1500);
    } catch (e) { tell('Demo: ' + e.message, 'err'); }
  }
  async function postCard() {
    const channel = form.demoCh.value;
    if (!channel) { tell('No Pylon channel for the card.', 'err'); return; }
    try {
      const r = await api('card_post', { channel, confirm: true }, 120000);
      tell(`Interactive card posted in ${channel} (${r.ask_id}): pick something and press Run it in Teams.`, 'ok');
    } catch (e) { tell('Card: ' + e.message, 'err'); }
  }
  function paintDemoChannels() {
    const pylon = Object.keys(channels).filter((n) => channels[n].pylon).sort();
    const keep = form.demoCh.value;
    form.demoCh.replaceChildren(...pylon.map((n) => { const o = el('option', n); o.value = n; return o; }));
    if (pylon.includes(keep)) form.demoCh.value = keep;
  }

  // ---- stats ----
  async function loadStats(pre) {
    const d = pre || await api('stats');
    statsEl.replaceChildren();
    const kinds = Object.keys(d.stats || {});
    if (!kinds.length) { statsEl.append(el('div', 'No answers yet.', 'tc-empty')); return; }
    const t = table(['Transport', 'Answers', 'Median delay', 'Last delays']);
    for (const k of kinds) {
      const s = d.stats[k];
      const tr = el('tr');
      tr.append(el('td', k), el('td', String(s.answers)), el('td', s.median_s == null ? '-' : s.median_s + ' s'),
        el('td', (s.last || []).map((x) => x.total_s + ' s').join(', ')));
      t.append(tr);
    }
    statsEl.append(wrapTable(t));
    // the stage breakdown of the last answers (#41), seconds
    const rows = (d.timing || []).slice().reverse();
    if (rows.length) {
      const f = (v) => (v == null ? '-' : String(v));
      const tt = table(['When', 'Place', 'Thread', 'Ping', 'Read', 'Eyes', 'Files', 'Kiro', 'Post', 'Total']);
      for (const x of rows) {
        const tr = el('tr');
        tr.append(el('td', when(x.at)), el('td', x.place), el('td', x.cmd ? 'command' : x.thread), el('td', f(x.ping)),
          el('td', f(x.read)), el('td', f(x.eyes)), el('td', f(x.files_s)), el('td', f(x.kiro)), el('td', f(x.post)),
          el('td', f(x.total)));
        tt.append(tr);
      }
      statsEl.append(el('h4', 'Stages of the last answers (seconds: ping = written in Teams -> picked up here)'), wrapTable(tt));
    }
  }

  // ---- usage per person (#30) ----
  async function loadUsage(pre) {
    const d = pre || await api('usage', { days: 7 });
    usageEl.replaceChildren();
    const days = Object.keys(d.usage || {}).sort().reverse();
    if (!days.length) { usageEl.append(el('div', 'No questions yet.', 'tc-empty')); return; }
    const t = table(['Day (UTC)', 'Person', 'Questions', 'Question / answer size', 'Channels']);
    for (const day of days) {
      for (const [uid, v] of Object.entries(d.usage[day])) {
        const tr = el('tr');
        tr.append(el('td', day), el('td', (v.name || uid) + (v.guest ? ' (guest)' : '')), el('td', String(v.n)),
          el('td', `${v.q_chars} / ${v.a_chars} chars`), el('td', Object.entries(v.places || {}).map(([k, n]) => k + ' ' + n).join(', ')));
        t.append(tr);
      }
    }
    usageEl.append(el('div', `Members other than the owner may ask ${d.daily_limit} questions a day.`, 'tc-meta'), wrapTable(t));
  }

  // ---- search (#32) ----
  async function runSearch() {
    const q = form.q.value.trim();
    if (!q) return;
    searchEl.replaceChildren(el('div', 'Searching…', 'tc-meta'));
    try {
      const d = await api('search', { q }, 60000);
      searchEl.replaceChildren();
      if (!(d.hits || []).length) { searchEl.append(el('div', 'Nothing found.', 'tc-empty')); return; }
      const t = table(['What', 'Channel', 'Thread / file', 'When', 'Match']);
      for (const h of d.hits) {
        const tr = el('tr');
        tr.append(el('td', h.what), el('td', h.channel), el('td', h.title), el('td', when(h.at)), el('td', h.snippet));
        t.append(tr);
      }
      searchEl.append(wrapTable(t));
    } catch (e) { searchEl.replaceChildren(el('div', 'Search failed: ' + e.message, 'tc-toast err')); }
  }

  // ---- health (#27) ----
  async function loadHealth(pre) {
    const d = pre || await api('health');
    healthEl.replaceChildren();
    healthEl.append(el('span', d.healthy ? 'healthy' : (d.problems || []).length + ' problem(s)', 'tc-pill ' + (d.healthy ? 'on' : 'off')));
    for (const p of d.problems || []) healthEl.append(el('div', p.message, 'tc-toast err'));
    const al = Object.entries(d.alerts || {}).sort((a, b) => b[1].at - a[1].at).slice(0, 5);
    for (const [k, v] of al) healthEl.append(el('div', `alert ${when(v.at)} (${v.via}): ${k} - ${v.msg}`, 'tc-meta'));
  }

  async function load() {
    tell('Loading…');
    try {
      await pickHost();
      // ONE call for the whole page (#27; a host without page_state: the separate calls); the channel layouts are
      // read from Teams afterwards, without holding the page
      const ps = await api('page_state', {}, 90000).catch(() => null);
      await loadStatus(part(ps, 'status'));
      await Promise.all([loadThreads(part(ps, 'threads')), loadStats(part(ps, 'stats')), pollDemo(part(ps, 'demo')),
        loadUsage(part(ps, 'usage')), loadHealth(part(ps, 'health'))]);
      tell('Ready.', 'ok');
      void loadLayouts();
    } catch (e) { tell('Failed to load: ' + e.message, 'err'); }
  }

  function card(title, ...children) {
    const c = el('div', null, 'tc-card');
    c.append(el('h3', title), ...children);
    return c;
  }

  function mount(host) {
    const root = el('div', null, 'tc-main');
    root.append(el('h2', 'Teams Chat'), el('p', 'Pylon in the ai-pylon team: plain channels are for people; in a Pylon channel every thread is one conversation. "Anyone" channels answer every team member - others get a tool-less guest answer.'));
    toastEl = el('div', '', 'tc-toast');
    statusEl = el('div', null, 'tc-bar');
    form.ask = el('input'); form.ask.type = 'number'; form.ask.min = '1'; form.ask.max = '100'; form.ask.style.width = '70px';
    form.host = select([['this host', ''], ['remote (24/7)', 'remote']], host ?? '');
    form.host.onchange = () => { host = form.host.value; localStorage.setItem(HOST_KEY, host); void load(); };
    const lbar = el('div', null, 'tc-bar');
    lbar.append(el('span', 'Host'), form.host, btn('Start listener', () => toggleListener(true)), btn('Stop listener', () => toggleListener(false)),
      el('span', 'Ask about the context at'), form.ask, el('span', '%'), btn('Save', saveAsk), btn('↻ Refresh', load));

    chanEl = el('div');
    form.name = el('input'); form.name.placeholder = 'demo';
    form.display = el('input'); form.display.placeholder = 'Demo';
    form.pylon = select([['plain', '0'], ['Pylon', '1']], '1');
    form.audience = select([['owner only', 'owner'], ['anyone in the team', 'anyone']], 'owner');
    form.layout = select([['threads', 'threads'], ['posts', 'posts']], 'threads');
    const f = el('div', null, 'tc-form');
    f.append(field('Name', form.name), field('Display name', form.display), field('Kind', form.pylon), field('Audience', form.audience),
      field('Layout', form.layout));
    const fb = el('div', null, 'tc-bar'); fb.append(btn('Create channel', createChannel, true)); f.append(fb);

    threadEl = el('div');
    statsEl = el('div');
    demoEl = el('div', null, 'tc-msgs');
    form.demoCh = el('select');
    const dbar = el('div', null, 'tc-bar');
    dbar.append(el('span', 'Run in'), form.demoCh, btn('Run feature demo', runDemo, true), btn('Post interactive card', postCard),
      el('span', 'the demo posts a thread as you (a question, /help, Markdown, the /context dialog, an answer to it), then an interactive card you click in Teams', 'tc-meta'));
    usageEl = el('div');
    searchEl = el('div');
    healthEl = el('div', null, 'tc-bar');
    form.q = el('input'); form.q.placeholder = 'words in a thread or a file'; form.q.size = 30;
    form.q.onkeydown = (e) => { if (e.key === 'Enter') void runSearch(); };
    const sbar = el('div', null, 'tc-bar'); sbar.append(form.q, btn('Search', runSearch));
    root.append(toastEl, card('Listener', statusEl, lbar, healthEl), card('Channels', chanEl, f), card('Thread conversations', threadEl),
      card('Search', sbar, searchEl), card('Feature demo', dbar, demoEl), card('Answer delays', statsEl), card('Usage', usageEl));
    host.append(root);
    void load();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'office-teams_chat',
      title: 'Teams Chat',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => { if (id === 'refresh') void load(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
