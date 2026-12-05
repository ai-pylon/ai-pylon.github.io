(() => {
  const BASE = '/v1/apps/file/disk/';
  async function api(op, body = {}, confirm = false) {
    const headers = {'Content-Type': 'application/json'};
    if (confirm) headers['X-Confirm'] = 'true';
    const r = await fetch(BASE + op, {method: 'POST', headers, body: JSON.stringify(body)});
    const d = await r.json();
    if (!r.ok || d.ok === false) throw new Error(d._error || d.error || ('HTTP ' + r.status));
    return d;
  }

  function fmtGiB(b) {
    return (Number(b || 0) / 1073741824).toFixed(2) + ' GiB';
  }

  const start = (fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn());
  start(() => {
    const root = document.getElementById('root');
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:8px;align-items:center;margin:12px 16px;flex-wrap:wrap;';
    const msg = document.createElement('span');
    msg.style.cssText = 'margin-left:8px;opacity:.85;font-size:13px;';
    const btn = (label, fn) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      bar.appendChild(b);
      return b;
    };

    const drivesBox = document.createElement('div');
    drivesBox.style.cssText = 'margin:12px 16px;';
    const cacheBox = document.createElement('div');
    cacheBox.style.cssText = 'margin:12px 16px;';

    async function refreshDrives() {
      msg.textContent = 'Loading drives...';
      try {
        const res = await api('drives');
        const list = res.drives || res.volumes || [];
        drivesBox.innerHTML = '<h3>Volumes</h3>' + (list.length
          ? '<table border="1" cellpadding="6" style="border-collapse:collapse;width:100%"><tr><th>Drive</th><th>Used</th><th>Free</th><th>Total</th><th>Used %</th></tr>' +
            list.map(d => `<tr><td>${d.drive || d.mount || d.path || ''}</td><td>${fmtGiB(d.used)}</td><td>${fmtGiB(d.free)}</td><td>${fmtGiB(d.total)}</td><td>${d.percent != null ? d.percent + '%' : ''}</td></tr>`).join('') + '</table>'
          : '<p>No drive data available.</p>');
        msg.textContent = 'Drives refreshed.';
      } catch (e) {
        msg.textContent = 'Drives error: ' + e.message;
      }
    }

    async function auditCaches() {
      msg.textContent = 'Auditing regenerable data/ caches...';
      try {
        const res = await api('cache_audit', {ttl_days: 14});
        const rows = (res.sample || []).map(x => `<li><code>${x.kind}</code> — ${x.mb} MiB — ${x.path}</li>`).join('');
        cacheBox.innerHTML = `<h3>Regenerable data/ caches (${res.count} files, ${res.mb} MiB)</h3>` +
          (rows ? `<ul>${rows}</ul>` : '<p>No stale or orphan cache files found.</p>');
        msg.textContent = `Cache audit: ${res.count} file(s), ${res.mb} MiB.`;
      } catch (e) {
        msg.textContent = 'Audit error: ' + e.message;
      }
    }

    async function sweepCaches() {
      try {
        const preview = await api('cache_cleanup', {ttl_days: 14});
        if (!preview.count) {
          msg.textContent = 'No regenerable cache files to delete.';
          return;
        }
        if (!confirm(`Delete ${preview.count} regenerable cache file(s) (${preview.mb} MiB)?`)) return;
        const res = await api('cache_cleanup', {ttl_days: 14, confirm: true}, true);
        msg.textContent = `Swept ${res.removed} file(s), freed ${res.freed_mb} MiB.`;
        await auditCaches();
        await refreshDrives();
      } catch (e) {
        msg.textContent = 'Cleanup error: ' + e.message;
      }
    }

    btn('Refresh drives', refreshDrives);
    btn('Audit caches', auditCaches);
    btn('Sweep caches', sweepCaches);
    bar.appendChild(msg);
    root.append(bar, drivesBox, cacheBox);
    refreshDrives();
    auditCaches();
  });
})();
