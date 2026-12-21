/* AppUIAddressPreview - ONE preview of any provider address, for every page that has a tree / list of them (the pylon
 * hosts page, ...). The Workspace keeps its tabs and extra previewers but resolves a node the same way.
 *
 *   await AppUIAssets.load('addressPreview');
 *   const pv = AppUIAddressPreview.create({container, onFolder: url => tree.reveal(url)});
 *   pv.show('vfs://pylon://remote/file:///repo/x.md');   // also 'vis://...' and the written 'pylon://<host>/vfs://...'
 *   pv.destroy();
 *
 * What an address shows (the same rule set everywhere):
 *   <name>.<layer>.pylon   a LINK STUB: resolved (file/vfs.link_resolve, AppUILinkStub), then its TARGET is shown below a
 *                          "link to" bar - vfs targets and vis targets; a vrs / ws target says where to open it
 *   vis://...              the shared AppUIVisExplorer (one instance, reused); a node that names its provider's own page
 *                          (attributes.workspace_preview 'page' + preview_url) shows that page embedded (see the explorer)
 *   vfs://... a folder     opts.onFolder(url) - the host browses, the preview says so
 *   vfs://... a file       the app previewer registered for its extension (AppUIPreviewers, GET /v1/previewers) embedded
 *                          with ?embed=1; else images / pdf (read in one bounded range), else TEXT read in byte ranges:
 *                          the first 256 KB, 'Load the next 256 KB' for the rest; a binary file is not dumped as text
 *
 * opts: {container, onFolder(url), onShown(info), pageHeight: '62vh', textStep: bytes, api(app, op, args) -> Promise<reply>,
 *        visApi(op, args) -> Promise<reply> (the explorer's data source), workspaceUrl(address) -> href|null}
 * create() returns {show(address, {title}), current(), destroy()}.
 */
const AppUIAddressPreview = (() => {
  const TEXT_STEP = 256 * 1024, IMG_CAP = 8 * 1024 * 1024, PDF_CAP = 32 * 1024 * 1024, MAX_CHAIN = 4;
  const MIME = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf'};
  const ERR = 'color:var(--color-error,#c62828)', MUTED = 'color:var(--text-muted)';

  function el(tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }
  const lastSeg = u => String(u || '').split('?')[0].replace(/\/+$/, '').split('/').pop();
  const extOf = n => { const m = /\.([A-Za-z0-9]+)$/.exec(n); return m ? m[1].toLowerCase() : ''; };
  const fmtBytes = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B';
  function bytesOf(b64) {
    const bin = atob(b64 || ''), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // a head that is not text: control bytes (NUL, ...; ESC and the usual whitespace are fine) or too much invalid UTF-8
  function looksBinary(head) {
    if (!head.length) return false;
    let ctrl = 0;
    for (let i = 0; i < head.length; i++) { const b = head[i]; if (b < 9 || (b > 13 && b < 32 && b !== 27)) ctrl++; }
    if (ctrl / head.length > 0.02) return true;
    const s = new TextDecoder('utf-8').decode(head);
    let bad = 0;
    for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 0xFFFD) bad++;
    return bad / Math.max(1, s.length) > 0.02;
  }  function defaultApi(app, op, args) {
    if (window.AppUIApi && AppUIApi.operation) return AppUIApi.operation(app, op, args || {});
    return fetch('/v1/apps/' + app + '/' + op, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(args || {})}).then(r => r.json());
  }
  const errText = r => (r && (r.error || r._error)) || 'failed';

  function create(opts = {}) {
    const container = opts.container;
    if (!container) throw new Error('AppUIAddressPreview.create requires a container');
    const api = opts.api || defaultApi, step = opts.textStep || TEXT_STEP;
    let seq = 0, destroyed = false, current = null;
    let vx = null, vxHost = null, vxReady = null;
    const blobs = [];

    function note(into, text, css) { into.replaceChildren(el('div', css || MUTED, text)); }
    function workspaceHref(addr) {
      if (opts.workspaceUrl) return opts.workspaceUrl(addr);             // a host that is the workspace passes () => null
      return '/apps/knowledge/workspace/?vfs=' + encodeURIComponent(addr);
    }
    function link(label, href) {
      const a = el('a', 'color:var(--accent,#5865f2);text-decoration:none;font-size:12px', label);
      a.href = href; a.target = '_blank'; a.rel = 'noopener';
      return a;
    }
    function releaseBlobs() { while (blobs.length) { try { URL.revokeObjectURL(blobs.pop()); } catch (_e) { /* gone */ } } }

    // ---- VIS: the shared explorer, one instance moved between hosts -------------------------------------------------------
    function showVis(into, uri, my) {
      if (!vxHost) vxHost = el('div', '');
      into.replaceChildren(vxHost);
      vxReady = vxReady || AppUIAssets.load('visExplorer');
      return vxReady.then(() => {
        if (my !== seq || destroyed) return;
        if (!vx) vx = AppUIVisExplorer.create({container: vxHost, providers: false, uri, route: false, contentBudget: 20000, compact: !!opts.compact,
          ...(opts.visApi ? {api: opts.visApi} : {})});
        else vx.open(uri);
      }).catch(e => { if (my === seq) note(into, 'VIS preview unavailable: ' + e.message, ERR); });
    }

    // ---- vfs: a file by its previewer, else a bounded read ------------------------------------------------------------------
    async function showText(into, url, size, my, alt, ext) {
      const pre = el('pre', 'margin:0;padding:8px;max-height:60vh;overflow:auto;background:var(--bg);border:1px solid var(--border);' +
        'border-radius:var(--radius-sm);font:12px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word');
      const bar = el('div', 'display:flex;gap:8px;align-items:center;margin:4px 0;font-size:12px;' + MUTED);
      const more = el('button', 'font-size:11px', 'Load the next ' + fmtBytes(step));
      more.type = 'button';
      const dec = new TextDecoder('utf-8');
      let off = 0, busy = false, first = true;
      async function next() {
        if (busy) return;
        busy = true; more.disabled = true;
        const r = await api('file/vfs', 'read_bytes', {url, offset: off, max_bytes: step});
        busy = false;
        if (my !== seq || destroyed) return;
        if (!r || r.ok === false || r.b64 == null) { bar.textContent = 'could not read: ' + errText(r); return; }
        const bytes = bytesOf(r.b64);
        if (first) {
          first = false;
          if (looksBinary(bytes.subarray(0, 4096))) {                // control bytes / invalid UTF-8 in the head: not text
            if (alt) { embedPage(into, alt, url); return; }            // an ALTERNATIVE viewer (priority < 0) opens what no built-in shows
            const open = workspaceHref(url);                          // null: the host IS the workspace (no link to itself)
            into.replaceChildren(el('div', MUTED, 'A binary file (' + (size != null ? fmtBytes(size) : fmtBytes(bytes.length)) + ') - no preview here.'),
              ...(open ? [link('Open in the workspace', open)] : []));
            return;
          }
        }
        const chunk = dec.decode(bytes, {stream: true});
        pre.append(document.createTextNode(chunk));
        off += bytes.length;
        const done = r.eof === true || bytes.length < step || (size != null && off >= size);
        bar.replaceChildren(document.createTextNode(fmtBytes(off) + (size != null ? ' of ' + fmtBytes(size) : '') + (done ? '' : ' shown ')));
        if (!done) { more.disabled = false; bar.append(more); }
        else if (off === bytes.length) richView(into, pre, bar, ext, chunk);      // the WHOLE file arrived in one read: markdown / json get a rendered view
      }
      more.onclick = next;
      into.replaceChildren(pre, bar);
      await next();
    }

    // markdown (AppUICore.renderMarkdown: raw html is shown as text, links are vetted) and json (formatted) of a file read whole:
    // a Rendered / Raw switch above the text; anything that does not parse stays as plain text
    function richView(into, pre, bar, ext, text) {
      let html = null, label = '';
      if ((ext === 'md' || ext === 'markdown') && window.AppUICore && AppUICore.renderMarkdown) {
        try { html = AppUICore.renderMarkdown(text); label = 'Rendered'; } catch (_e) { html = null; }
      } else if (ext === 'json') {
        try { html = null; const pretty = JSON.stringify(JSON.parse(text), null, 2); if (pretty !== text) { pre.dataset.formatted = pretty; label = 'Formatted'; } } catch (_e) { /* not json: plain */ }
      }
      if (!label) return;
      const rich = html != null ? el('div', 'padding:8px 12px;max-height:60vh;overflow:auto;border:1px solid var(--border);border-radius:var(--radius-sm);line-height:1.5') : null;
      if (rich) rich.innerHTML = html;
      const raw = pre.textContent;
      const sw = el('div', 'display:flex;gap:6px;margin:4px 0');
      const show = rendered => {
        if (rich) { rich.style.display = rendered ? '' : 'none'; pre.style.display = rendered ? 'none' : ''; }
        else pre.textContent = rendered ? pre.dataset.formatted : raw;
        a.setAttribute('aria-pressed', String(rendered)); b.setAttribute('aria-pressed', String(!rendered));
        a.style.fontWeight = rendered ? '700' : '400'; b.style.fontWeight = rendered ? '400' : '700';
      };
      const a = el('button', 'font-size:11px', label), b = el('button', 'font-size:11px', 'Raw');
      a.type = b.type = 'button';
      a.onclick = () => show(true); b.onclick = () => show(false);
      sw.append(a, b);
      if (rich) pre.parentNode.insertBefore(rich, pre);
      pre.parentNode.insertBefore(sw, rich || pre);
      show(true);
    }

    async function showBlob(into, url, ext, size, cap, my) {
      if (size != null && size > cap) { note(into, fmtBytes(size) + ' is more than the ' + fmtBytes(cap) + ' a preview reads - open it in the workspace.'); return; }
      note(into, 'reading\u2026');
      const r = await api('file/vfs', 'read_bytes', {url, max_bytes: cap});
      if (my !== seq || destroyed) return;
      if (!r || r.ok === false || r.b64 == null) { note(into, r && r.too_large ? 'too large to preview' : errText(r), ERR); return; }
      const u = URL.createObjectURL(new Blob([bytesOf(r.b64)], {type: MIME[ext] || 'application/octet-stream'}));
      blobs.push(u);
      if (ext === 'pdf') {
        const f = el('iframe', 'width:100%;height:' + (opts.pageHeight || '62vh') + ';border:0');
        f.src = u; f.title = lastSeg(url);
        into.replaceChildren(f);
      } else {
        const img = el('img', 'max-width:100%;max-height:70vh;display:block');
        img.src = u; img.alt = lastSeg(url);
        into.replaceChildren(img);
      }
    }

    function embedPage(into, spec, url) {
      const full = AppUIPreviewers.pageUrl(spec, url, {});
      const frameUrl = AppUIPreviewers.pageUrl(spec, url, {embed: true, panes: spec.preview_panes});
      const bar = el('div', 'display:flex;gap:8px;align-items:center;padding:4px 8px;font-size:11px;' + MUTED + ';border-bottom:1px solid var(--border)');
      bar.append(el('span', '', (spec.icon ? spec.icon + ' ' : '') + (spec.label || spec.app_id || 'viewer')));
      const open = link('\u2197 open full', full); open.style.marginLeft = 'auto';
      bar.append(open);
      const f = el('iframe', 'width:100%;height:' + (opts.pageHeight || '62vh') + ';min-height:360px;border:0;background:var(--bg-primary,#1e1e1e)');
      f.src = frameUrl; f.title = (spec.label || spec.app_id || 'viewer') + ' - preview';
      f.setAttribute('allow', 'autoplay; fullscreen; clipboard-write');
      const box = el('div', 'border:1px solid var(--border);border-radius:var(--radius-sm);overflow:hidden');
      box.append(bar, f);
      into.replaceChildren(box);
    }

    async function showVfs(into, url, my, depth) {
      const name = lastSeg(url);
      if (window.AppUILinkStub && AppUILinkStub.isStub(name)) return showLink(into, url, my, depth);
      note(into, 'reading\u2026');
      const st = await api('file/vfs', 'stat', {url});
      if (my !== seq || destroyed) return;
      if (!st || st.ok === false) { note(into, errText(st), ERR); return; }
      if (st.is_dir) {
        note(into, 'A folder - browse it in the tree.');
        try { opts.onFolder && opts.onFolder(url); } catch (_e) { /* a host hook */ }
        return;
      }
      const size = typeof st.size === 'number' ? st.size : null;
      const specs = await AppUIPreviewers.load();
      if (my !== seq || destroyed) return;
      const all = AppUIPreviewers.forName(name, specs);
      const spec = all.find(s => (s.priority || 0) >= 0), alt = all.find(s => (s.priority || 0) < 0);   // priority < 0: an alternative, not the default
      if (spec) { embedPage(into, spec, url); return; }
      const ext = extOf(name);
      if (MIME[ext]) return showBlob(into, url, ext, size, ext === 'pdf' ? PDF_CAP : IMG_CAP, my);
      return showText(into, url, size, my, alt, ext);
    }

    // ---- a link stub: "link to <target>" and the target below ---------------------------------------------------------------
    async function showLink(into, url, my, depth) {
      note(into, 'reading the link\u2026');
      let lk;
      try { lk = await AppUILinkStub.resolve(url); } catch (e) { if (my === seq) note(into, 'link: ' + e.message, ERR); return; }
      if (my !== seq || destroyed) return;
      const r = AppUILinkStub.route(lk);
      const head = el('div', 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;font-size:12px');
      head.append(el('span', MUTED, '\uD83D\uDD17 link to'),
        el('code', 'font-family:ui-monospace,Consolas,monospace;word-break:break-all', lk.target || r.address));
      const body = el('div', '');
      into.replaceChildren(head, body);
      const to = r.layer === 'vis' ? r.uri : r.layer === 'vfs' ? r.vfsUrl : null;
      if (!to) { note(body, (r.layer || 'this') + ' link: open it in ' + (r.layer === 'vrs' ? 'the VRS page' : 'the workspace') + '.'); return; }
      if (workspaceHref(to)) {
        const b = el('button', 'font-size:11px', 'Open target in workspace');
        b.type = 'button'; b.onclick = () => window.open(workspaceHref(to), '_blank', 'noopener');
        head.append(b);
      }
      if (depth >= MAX_CHAIN) { note(body, 'a chain of links - open the target.'); return; }
      return render(body, to, my, depth + 1);
    }

    function render(into, address, my, depth) {
      let a = String(address || '').trim();
      const PU = window.AppUIProviderUri;
      if (/^pylon:\/\//i.test(a) && PU) a = PU.fromPylon(a) || a;      // the written form -> the routing form file/vfs and VIS take
      if (/^vis:/i.test(a)) return showVis(into, a, my);
      if (/^vfs:/i.test(a)) return showVfs(into, a, my, depth);
      note(into, 'No preview for ' + a);
      return Promise.resolve();
    }

    function show(address, o) {
      if (destroyed) return Promise.resolve();
      const my = ++seq;
      releaseBlobs();
      current = {address: String(address || ''), title: (o && o.title) || ''};
      container.style.display = 'block';
      const inner = el('div', '');
      container.replaceChildren(inner);
      return render(inner, address, my, 0).then(() => {
        if (my === seq && opts.onShown) { try { opts.onShown(current); } catch (_e) { /* a host hook */ } }
      });
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true; seq++;
      releaseBlobs();
      try { vx && vx.destroy && vx.destroy(); } catch (_e) { /* gone */ }
      container.replaceChildren();
    }

    return {show, current: () => current, destroy};
  }

  return {create};
})();
if (typeof window !== 'undefined') window.AppUIAddressPreview = AppUIAddressPreview;
