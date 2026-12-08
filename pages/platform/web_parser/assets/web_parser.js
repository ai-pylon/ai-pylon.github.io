(() => {
  'use strict';
  const APP_ID = 'platform/web_parser';
  let app, toastEl, parsersEl, contractEl;
  let urlIn, parserSel, htmlIn, byteInfoEl, discogsRow, expTracksIn, expDiscsIn;
  let tabSel, cdpStatusEl, outMetaEl, outTableEl, outPreEl;
  let lastResult = null;
  let knownParsers = [];

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const btn = (text, fn, primary = false) => {
    const b = el('button', text, 'wp-btn' + (primary ? ' primary' : ''));
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const tell = (msg, tone = '') => {
    if (toastEl) {
      toastEl.textContent = msg;
      toastEl.className = 'wp-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  };
  const api = (appId, op, args = {}, timeout = 25000) =>
    AppUIApi.operation(appId, op, args, { timeout });

  function updateByteInfo() {
    const raw = htmlIn.value || '';
    const bytes = new TextEncoder().encode(raw).length;
    const kb = (bytes / 1024).toFixed(1);
    byteInfoEl.textContent = `${raw.length.toLocaleString()} chars · ${kb} KB`;
  }

  function syncParserExtras() {
    const p = parserSel.value;
    discogsRow.style.display = p === 'discogs_release_tracks_v1' ? 'flex' : 'none';
    for (const node of parsersEl.querySelectorAll('.wp-parser-item')) {
      node.classList.toggle('active', node.dataset.parser === p);
    }
  }

  async function loadStatus() {
    tell('Loading registered parsers…');
    try {
      const r = await api(APP_ID, 'status', {});
      if (!r || !r.ok) throw new Error(r?.error || 'status failed');
      knownParsers = Array.isArray(r.parsers) ? r.parsers : [];
      parsersEl.replaceChildren();
      parserSel.replaceChildren();
      const autoOpt = el('option', '(Resolve from URL)');
      autoOpt.value = '';
      parserSel.append(autoOpt);

      for (const id of knownParsers) {
        const opt = el('option', id);
        opt.value = id;
        parserSel.append(opt);

        const item = el('div', null, 'wp-parser-item');
        item.dataset.parser = id;
        item.append(el('div', id), el('div', id.endsWith('_v1') ? 'Built-in offline parser' : 'Contributed plugin', 'wp-mono'));
        item.onclick = () => {
          parserSel.value = id;
          syncParserExtras();
        };
        parsersEl.append(item);
      }

      contractEl.replaceChildren(
        el('div', `Registry: ${r.plugin_registry || ''}`, 'wp-mono'),
        el('div', `Contract: ${r.plugin_contract || ''} (v${r.plugin_api_version ?? 1})`, 'wp-mono'),
        el('div', `Offline: ${r.offline ? 'Yes' : 'No'} · Network fetch: ${r.fetches_urls ? 'Yes' : 'No'}`, 'wp-mono'),
      );
      syncParserExtras();
      tell(`Loaded ${knownParsers.length} registered parser(s).`, 'ok');
    } catch (e) {
      tell('Failed to load parser status: ' + e.message, 'err');
    }
  }

  async function resolveUrl() {
    const u = urlIn.value.trim();
    if (!u) { tell('Enter a public HTTPS URL to resolve.', 'err'); return null; }
    tell(`Resolving parser for ${u}…`);
    try {
      const r = await api(APP_ID, 'resolve_url', { url: u });
      if (!r || !r.ok) {
        tell(`No parser matched: ${r?.error || 'unknown error'}`, 'err');
        return null;
      }
      if (r.url) urlIn.value = r.url;
      if (r.parser) {
        if (![...parserSel.options].some((o) => o.value === r.parser)) {
          const opt = el('option', r.parser);
          opt.value = r.parser;
          parserSel.append(opt);
        }
        parserSel.value = r.parser;
      }
      syncParserExtras();
      tell(`Matched parser "${r.parser}" (capture mode: ${r.capture_mode || 'browser_only'}).`, 'ok');
      return r;
    } catch (e) {
      tell('Resolve failed: ' + e.message, 'err');
      return null;
    }
  }

  async function loadCdpTabs() {
    cdpStatusEl.textContent = 'Checking browser tabs via system/cdp…';
    try {
      const st = await api('system/cdp', 'status', {}, 12000);
      if (!st || !st.ok || st.running === false) {
        tabSel.replaceChildren(el('option', '(No active CDP browser)'));
        cdpStatusEl.textContent = st?.detail || 'Browser not running. Open a CDP browser or Remote Browser first.';
        return;
      }
      const res = await api('system/cdp', 'tabs', {}, 15000);
      const tabs = (res && res.ok && Array.isArray(res.tabs)) ? res.tabs : [];
      tabSel.replaceChildren();
      if (!tabs.length) {
        tabSel.append(el('option', '(No open page tabs)'));
        cdpStatusEl.textContent = `Connected (${st.browser || 'CDP'}), 0 open tabs.`;
        return;
      }
      for (const t of tabs) {
        const o = el('option', `${t.title || '(untitled)'} — ${t.url || ''}`.slice(0, 110));
        o.value = t.id;
        o.dataset.url = t.url || '';
        tabSel.append(o);
      }
      cdpStatusEl.textContent = `Connected (${st.browser || 'CDP'}) · ${tabs.length} tab(s) ready.`;
    } catch (e) {
      cdpStatusEl.textContent = 'CDP unavailable: ' + e.message;
    }
  }

  async function captureFromCdpTab() {
    const tid = tabSel.value;
    if (!tid) { tell('Select an open browser tab first (click Refresh Tabs).', 'err'); return; }
    tell('Capturing HTML from selected CDP tab…');
    try {
      const expr = "JSON.stringify({url: location.href, title: document.title, html: document.documentElement ? document.documentElement.outerHTML : ''})";
      const ev = await api('system/cdp', 'eval', { tab_id: tid, expr, timeout_s: 20 }, 30000);
      if (!ev || !ev.ok) throw new Error(ev?.error || 'cdp.eval failed');
      const data = typeof ev.value === 'string' ? JSON.parse(ev.value) : (ev.value || {});
      if (data.url) urlIn.value = data.url;
      htmlIn.value = data.html || '';
      updateByteInfo();
      tell(`Captured ${(htmlIn.value.length).toLocaleString()} chars from "${data.title || data.url}". Resolving parser…`, 'ok');
      await resolveUrl();
    } catch (e) {
      tell('CDP capture failed: ' + e.message, 'err');
    }
  }

  function renderResult(res) {
    lastResult = res;
    outMetaEl.replaceChildren();
    outTableEl.replaceChildren();
    outPreEl.textContent = JSON.stringify(res, null, 2);

    const pills = el('div', null, 'wp-row');
    pills.append(
      el('span', res.ok ? 'OK' : 'FAILED', 'wp-pill ' + (res.ok ? 'ok' : 'warn')),
      res.parser ? el('span', `parser: ${res.parser}`, 'wp-pill') : null,
      res.provider ? el('span', `provider: ${res.provider}`, 'wp-pill') : null,
      res.candidate_count != null ? el('span', `candidates: ${res.candidate_count}`, 'wp-pill') : null,
      res.trackCount != null ? el('span', `tracks: ${res.trackCount} (${res.disc_count || 0} disc)`, 'wp-pill') : null,
      res.review_required ? el('span', 'review_required', 'wp-pill warn') : null,
    );
    outMetaEl.append(pills);

    // Key-value summary for scalar metadata fields
    const kv = el('div', null, 'wp-kv');
    let hasKv = false;
    for (const [k, v] of Object.entries(res || {})) {
      if (v == null || typeof v === 'object' || k === 'ok' || k === 'parser') continue;
      kv.append(el('div', k, 'wp-kv-k'), el('div', String(v)));
      hasKv = true;
    }
    if (hasKv) outMetaEl.append(kv);

    // Structured table for candidates or track_evidence
    const rows = Array.isArray(res.candidates) ? res.candidates
      : Array.isArray(res.track_evidence) ? res.track_evidence
      : Array.isArray(res.items) ? res.items : null;
    if (rows && rows.length) {
      const cols = Object.keys(rows[0]).slice(0, 6);
      const tbl = el('table', null, 'wp-table');
      const thead = el('thead');
      const htr = el('tr');
      for (const c of cols) htr.append(el('th', c));
      thead.append(htr);
      const tbody = el('tbody');
      for (const row of rows.slice(0, 60)) {
        const tr = el('tr');
        for (const c of cols) {
          const val = row[c];
          tr.append(el('td', val == null ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val))));
        }
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      outTableEl.append(tbl);
    }
  }

  async function runParse() {
    const url = urlIn.value.trim();
    let parser = parserSel.value.trim();
    const html = htmlIn.value || '';
    if (!url) { tell('URL is required.', 'err'); return; }
    if (!html.trim()) { tell('HTML capture is required (paste HTML or capture from a CDP tab).', 'err'); return; }
    if (!parser) {
      const resolved = await resolveUrl();
      if (!resolved || !resolved.parser) return;
      parser = resolved.parser;
    }
    const args = { parser, url, html };
    if (parser === 'discogs_release_tracks_v1') {
      const et = Number(expTracksIn.value);
      const ed = Number(expDiscsIn.value);
      if (Number.isInteger(et) && et > 0) args.expected_track_count = et;
      if (Number.isInteger(ed) && ed > 0) args.expected_disc_count = ed;
    }
    tell(`Parsing capture with "${parser}"…`);
    try {
      const res = await api(APP_ID, 'parse_capture', args, 30000);
      renderResult(res || { ok: false, error: 'Empty response' });
      if (res && res.ok) tell(`Parsed successfully with "${parser}".`, 'ok');
      else tell(`Parse returned error: ${res?.error || 'unknown error'}`, 'err');
    } catch (e) {
      tell('Parse failed: ' + e.message, 'err');
    }
  }

  function openFilePicker() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.html,.htm,.txt,text/html';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      htmlIn.value = await f.text();
      updateByteInfo();
      tell(`Loaded ${f.name} (${(f.size / 1024).toFixed(1)} KB).`, 'ok');
    };
    inp.click();
  }

  function downloadJson() {
    if (!lastResult) return;
    const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `web-parser-${(lastResult.parser || 'output')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function mount(host) {
    const shell = el('div', null, 'wp-shell');

    // Left sidebar: Registered parsers & plugin contract
    const side = el('div', null, 'wp-side');
    const pPanel = el('div', null, 'wp-panel');
    const pHead = el('div', null, 'wp-row');
    pHead.style.justifyContent = 'space-between';
    pHead.append(el('h3', 'Registered Parsers'), btn('Refresh', () => void loadStatus()));
    parsersEl = el('div');
    parsersEl.style.display = 'flex'; parsersEl.style.flexDirection = 'column'; parsersEl.style.gap = '6px';
    pPanel.append(pHead, parsersEl);

    const cPanel = el('div', null, 'wp-panel');
    cPanel.append(el('h3', 'Plugin Contract'));
    contractEl = el('div', 'Loading…', 'wp-mono');
    cPanel.append(contractEl);
    side.append(pPanel, cPanel);

    // Main workspace
    const main = el('div', null, 'wp-main');
    toastEl = el('div', 'Ready. Resolve a public URL and paste or capture HTML from CDP.', 'wp-toast');

    // 1. CDP Browser Capture Panel
    const cdpPanel = el('div', null, 'wp-panel');
    const cdpHead = el('div', null, 'wp-row');
    cdpHead.style.justifyContent = 'space-between';
    cdpHead.append(el('h3', '1. Capture HTML from Browser (CDP — Optional)'));
    const cdpRow = el('div', null, 'wp-row');
    tabSel = el('select', null, 'wp-select');
    tabSel.style.flex = '1'; tabSel.style.minWidth = '240px';
    tabSel.append(el('option', '(Click "Refresh Tabs" to list open CDP tabs)'));
    cdpRow.append(
      tabSel,
      btn('Refresh Tabs', () => void loadCdpTabs()),
      btn('Capture Tab HTML', () => void captureFromCdpTab(), true),
    );
    cdpStatusEl = el('div', 'Uses system/cdp (local Edge/Chrome or VM Remote Browser) to extract page HTML without server-side fetching.', 'wp-mono');
    cdpPanel.append(cdpHead, cdpRow, cdpStatusEl);

    // 2. URL & Parser Resolution + HTML Input
    const parsePanel = el('div', null, 'wp-panel');
    parsePanel.append(el('h3', '2. URL, Parser & HTML Capture'));
    const urlRow = el('div', null, 'wp-row');
    urlIn = el('input', null, 'wp-input');
    urlIn.placeholder = 'Public HTTPS URL (e.g. https://www.google.com/search or https://www.discogs.com/release/12345)';
    urlIn.onkeydown = (e) => { if (e.key === 'Enter') void resolveUrl(); };
    parserSel = el('select', null, 'wp-select');
    parserSel.onchange = syncParserExtras;
    urlRow.append(urlIn, parserSel, btn('Resolve URL', () => void resolveUrl()));

    discogsRow = el('div', null, 'wp-row');
    discogsRow.style.display = 'none';
    expTracksIn = el('input', null, 'wp-input sm'); expTracksIn.type = 'number'; expTracksIn.placeholder = 'Expected tracks';
    expDiscsIn = el('input', null, 'wp-input sm'); expDiscsIn.type = 'number'; expDiscsIn.placeholder = 'Expected discs';
    discogsRow.append(el('span', 'Discogs options:', 'wp-mono'), expTracksIn, expDiscsIn);

    const htmlTools = el('div', null, 'wp-row');
    htmlTools.style.justifyContent = 'space-between';
    byteInfoEl = el('span', '0 chars · 0.0 KB', 'wp-mono');
    const htmlBtns = el('div', null, 'wp-row');
    htmlBtns.append(
      btn('Load .html File', openFilePicker),
      btn('Clear', () => { htmlIn.value = ''; updateByteInfo(); }),
      btn('Parse Capture', () => void runParse(), true),
    );
    htmlTools.append(byteInfoEl, htmlBtns);

    htmlIn = el('textarea', null, 'wp-textarea');
    htmlIn.placeholder = 'Paste captured HTML here, load an .html file, or click "Capture Tab HTML" above…';
    htmlIn.oninput = updateByteInfo;
    parsePanel.append(urlRow, discogsRow, htmlIn, htmlTools);

    // 3. Parsed Metadata Output
    const outPanel = el('div', null, 'wp-panel');
    const outHead = el('div', null, 'wp-row');
    outHead.style.justifyContent = 'space-between';
    outHead.append(
      el('h3', '3. Extracted Metadata'),
      (() => {
        const g = el('div', null, 'wp-row');
        g.append(
          btn('Copy JSON', () => {
            if (!lastResult) return;
            navigator.clipboard?.writeText(JSON.stringify(lastResult, null, 2)).then(() => tell('Copied JSON to clipboard.', 'ok'));
          }),
          btn('Download JSON', downloadJson),
        );
        return g;
      })(),
    );
    outMetaEl = el('div');
    outMetaEl.style.display = 'flex'; outMetaEl.style.flexDirection = 'column'; outMetaEl.style.gap = '8px';
    outTableEl = el('div');
    outTableEl.style.overflowX = 'auto';
    outPreEl = el('pre', 'Parsed output will appear here.', 'wp-pre');
    outPanel.append(outHead, outMetaEl, outTableEl, outPreEl);

    main.append(toastEl, cdpPanel, parsePanel, outPanel);
    shell.append(side, main);
    host.append(shell);

    void loadStatus();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-web_parser',
      title: 'Web Parser',
      menu: {
        View: [
          { id: 'refresh', label: 'Refresh Parsers' },
          { id: 'cdp_tabs', label: 'Refresh CDP Tabs' },
        ],
      },
      onAction: (_m, id) => {
        if (id === 'refresh') void loadStatus();
        if (id === 'cdp_tabs') void loadCdpTabs();
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
