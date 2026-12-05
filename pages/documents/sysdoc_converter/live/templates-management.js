/* Template management; ordered classic script for the standalone bundle. */
SDE.TemplateManagement = (() => ({
manageFleetTemplates: async function() {
  const base = (window.SysDocRuntime && SysDocRuntime.base) || '';
  const esc = SDE._conversionEscape || (s => String(s));
  const record = SDE.TemplateUI.dialog('manage',{ title: 'Manage fleet templates', buttons: [], body:
    '<div class="sde-manage" id="sde-manage"><p class="sde-manage-status">Loading…</p>' +
    '<ul id="sde-manage-list"></ul></div>' });
  if (!record) return;
  const scope = record.scope;
  const listEl = record.overlay.querySelector('#sde-manage-list');
  const statusEl = record.overlay.querySelector('#sde-manage .sde-manage-status');

  async function load() {
    try {
      const j = await AppUI.services.api.get(base + '/v1/fleet-templates',{signal:scope.signal});
      if (!scope.current()) return;
      if (!j.ok) throw new Error(j.detail || j.error || j._error || 'List failed');
      render(j.templates || []);
    } catch (e) {
      if (!scope.current()) return;
      if (statusEl) statusEl.textContent = e.message;
    }
  }
  function render(templates) {
    if (statusEl) statusEl.textContent = templates.length
      ? (templates.length + ' fleet template' + (templates.length === 1 ? '' : 's') + ' — shared via file storage.')
      : 'No fleet templates published yet.';
    listEl.replaceChildren();
    for (const t of templates) {
      const li = document.createElement('li');
      li.className = 'sde-manage-item';
      const name = document.createElement('span');
      name.className = 'sde-manage-name';
      const kb = t.size ? ' · ' + Math.max(1, Math.round(t.size / 1024)) + ' KB' : '';
      name.textContent = t.name + kb;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'sde-manage-del';
      del.textContent = 'Delete';
      del.setAttribute('aria-label', 'Delete fleet template ' + t.name);
      scope.listen(del,'click',() => {if (scope.current()) confirmDelete(t,li,del);});
      li.append(name, del);
      listEl.append(li);
    }
  }
  async function confirmDelete(t, li, btn) {
    if (!scope.current()) return;
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1'; btn.textContent = 'Confirm delete?'; btn.classList.add('is-confirm');
      const timer = setTimeout(() => { if (scope.current() && btn.isConnected) { btn.dataset.confirm = '0'; btn.textContent = 'Delete'; btn.classList.remove('is-confirm'); } }, 4000);
      scope.add(() => clearTimeout(timer));
      return;
    }
    btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      const r = await fetch(base + '/v1/fleet-templates/' + encodeURIComponent(t.id), { method: 'DELETE', signal:scope.signal });
      const j = await r.json().catch(() => ({}));
      if (!scope.current()) return;
      if (!r.ok || !j.ok) throw new Error(j.detail || j.error || ('Delete failed (' + r.status + ')'));
      li.remove();
      SDE.TemplateUI.notify('Deleted template: ' + t.name + ' (gallery updates after restart)', 'success');
      if (!listEl.children.length && statusEl) statusEl.textContent = 'No fleet templates published yet.';
    } catch (e) {
      if (!scope.current()) return;
      btn.disabled = false; btn.textContent = 'Delete'; btn.classList.remove('is-confirm'); btn.dataset.confirm = '0';
      SDE.TemplateUI.notify(e.message, 'error');
    }
  }
  load();
}
}))();
