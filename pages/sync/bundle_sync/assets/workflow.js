(() => {
  'use strict';
  window.BundleSyncWorkflow = { mount(host, api, notify, refreshStatus) {
    const node = (tag, value, cls) => {
      const n = document.createElement(tag);
      if (value != null) n.textContent = value;
      if (cls) n.className = cls;
      return n;
    };
    const card = node('section', null, 'bs-card bs-workflow');
    card.setAttribute('aria-label', 'Review, commit and merge');
    card.append(node('h3', 'Review, commit and merge'), node('p',
      'On each machine: review and commit your changes before exporting. On the receiving machine: fetch a bundle, compare, then merge.', 'bs-hint'));
    const toolbar = node('div', null, 'bs-row');
    const repo = node('select', null, 'bs-select');
    repo.setAttribute('aria-label', 'Repository to review');
    for (const key of ['server', 'client']) {
      const option = node('option', 'pylon-' + key); option.value = key; repo.append(option);
    }
    // app pack checkouts (pylon-apps-<name> git repos -> apps-<name>) join from the status reply
    api('status').then(({repos}) => {
      for (const r of repos || []) {
        if ([...repo.options].some(o => o.value === r.key)) continue;
        const option = node('option', r.name); option.value = r.key; repo.append(option);
      }
    }).catch(() => {});
    const overview = node('div', null, 'bs-list');
    const files = node('div', null, 'bs-list');
    const editor = node('div', null, 'bs-list');
    const message = node('input', null, 'bs-input');
    message.placeholder = 'Commit message'; message.setAttribute('aria-label', 'Commit message');
    const actions = node('div', null, 'bs-row');
    const feedback = node('div', 'Choose a repository and review its changes.', 'bs-hint');
    feedback.setAttribute('role', 'status');
    let review = null, selected = new Set(), busy = false;
    const confirm = (text) => window.AppUIDialog?.confirmAsync
      ? AppUIDialog.confirmAsync(node('p', text)) : Promise.resolve(window.confirm(text));
    const button = (label, fn, parent = toolbar) => {
      const b = node('button', label, 'btn'); b.type = 'button';
      b.onclick = () => task(fn); parent.append(b); return b;
    };
    const commitButton = button('선택 파일 커밋', async () => {
      const names = [...selected];
      if (!names.length || !message.value.trim()) throw new Error('Select files and enter a commit message.');
      const commitMessage = message.value.trim();
      if (!await confirm(`Commit these ${names.length} files to ${repo.value}?\n${names.join('\n')}\n\n${commitMessage}`)) return;
      const result = await api('commit_selected', { repo: repo.value, token: review.token, files: names, message: commitMessage, confirm: true });
      message.value = ''; await load(); await refreshStatus();
      feedback.textContent = 'Committed ' + result.head.slice(0, 12) + '. You can now export a bundle.';
    }, actions);
    commitButton.classList.add('primary');
    commitButton.disabled = true;
    commitButton.title = '파일을 선택하고 커밋 메시지를 입력하세요.';
    function updateCommitState() {
      commitButton.disabled = busy || !review || Boolean(review.merge_head) || !selected.size || !message.value.trim();
    }
    async function task(fn) {
      if (busy) return;
      busy = true; card.setAttribute('aria-busy', 'true');
      feedback.textContent = 'Working…';
      device.disabled = peer.disabled = repo.disabled = true; updateCommitState();
      files.querySelectorAll('input[type="checkbox"]').forEach(check => { check.disabled = true; });
      try { await fn(); }
      catch (error) { feedback.textContent = error.message; notify(error.message, 'err'); }
      finally { busy = false; device.disabled = peer.disabled = repo.disabled = false; card.removeAttribute('aria-busy');
        files.querySelectorAll('input[type="checkbox"]').forEach(check => { check.disabled = Boolean(review?.merge_head); });
        updateCommitState(); }
    }
    function details(title, value) {
      const d = node('details'); d.append(node('summary', title), node('pre', value || '(empty)', 'bs-diff')); return d;
    }
    async function load() {
      const next = await api('review', { repo: repo.value });
      review = next; selected = new Set(); editor.replaceChildren();
      overview.replaceChildren(node('div', `${next.branch} · ${next.head.slice(0, 12)} · ${next.files.length} pending files`, 'bs-mono'));
      if (next.comparison) {
        const c = next.comparison;
        overview.append(node('p', `${c.local_commits} local commits · ${c.incoming_commits} incoming commits`, 'bs-hint'),
          details('Compare local and incoming commits (< local, > incoming)', c.commits),
          details('File differences between local and incoming code', c.stat));
        const incomingFiles = node('details'); incomingFiles.append(node('summary', 'Review incoming files'));
        for (const path of c.files || []) button(path, () => inspect(path, true), incomingFiles);
        overview.append(incomingFiles);
      } else overview.append(node('p', 'No incoming bundle fetched yet.', 'bs-hint'));
      if (next.merge_head) overview.append(node('p', next.managed_merge
        ? `Merge in progress: ${next.conflicts.length} unresolved conflicts.`
        : 'A merge started outside Bundle Sync is in progress. Finish or abort it in the tool that started it.', 'bs-hint'));
      files.replaceChildren();
      for (const f of next.files) {
        const row = node('div', null, 'bs-item');
        const label = node('label', null, 'bs-row');
        const check = node('input'); check.type = 'checkbox'; check.disabled = busy || Boolean(next.merge_head);
        check.onchange = () => { check.checked ? selected.add(f.path) : selected.delete(f.path); updateCommitState(); };
        label.append(check, node('span', f.status + ' ' + f.path, 'bs-mono'));
        row.append(label);
        button(next.conflicts.includes(f.path) ? 'Resolve conflict' : 'Review changes', () => inspect(f.path), row);
        files.append(row);
      }
      if (!next.files.length) files.append(node('p', 'Working tree is clean.', 'bs-hint'));
      actions.replaceChildren(commitButton);
      if (!next.merge_head) {
        const merge = button('Merge incoming code', async () => {
          if (!await confirm(`Merge incoming code into ${review.branch}? A backup branch will be created first.`)) return;
          const result = await api('merge', { repo: repo.value, token: review.token, action: 'start', confirm: true });
          await load(); await refreshStatus();
          feedback.textContent = `Backup: ${result.backup}. ` + (result.conflicts.length ? 'Resolve the conflicts below, then finish the merge.' : 'Merge completed.');
        }, actions);
        merge.disabled = Boolean(next.files.length || !next.comparison || !next.comparison.incoming_commits);
      } else if (next.managed_merge) {
        const finish = button('Finish merge', () => mergeAction('finish'), actions);
        finish.disabled = Boolean(next.conflicts.length);
        button('Abort merge', () => mergeAction('abort'), actions);
      }
      feedback.textContent = 'Review refreshed. Changes made elsewhere will require a new review.';
    }
    async function mergeAction(action) {
      if (!await confirm(action === 'abort' ? 'Abort this merge and discard its conflict resolutions?' : 'Commit the resolved merge?')) return;
      await api('merge', { repo: repo.value, token: review.token, action, confirm: true });
      await load(); await refreshStatus(); feedback.textContent = action === 'abort' ? 'Merge aborted.' : 'Merge committed.';
    }
    async function inspect(path, incoming = false) {
      const result = await api(incoming ? 'compare_file' : 'review_file', { repo: repo.value, token: review.token, path });
      editor.replaceChildren(node('h4', path));
      editor.append(details(incoming ? 'Incoming code compared with the local commit' : 'Changes compared with the current commit', result.diff));
      if (!incoming) editor.append(details('Already staged changes', result.staged));
      if (result.truncated) editor.append(node('p', 'Large diff: preview is truncated.', 'bs-hint'));
      const conflict = !incoming && review.conflicts.includes(path) && review.managed_merge;
      if (conflict) {
        for (const side of ['base', 'local', 'incoming']) editor.append(details(side + ' version', result.versions[side] ?? '(absent, binary, or too large for text preview)'));
      }
      const input = node('textarea', null, 'bs-editor');
      input.setAttribute('aria-label', conflict ? 'Resolved file contents' : 'File contents');
      input.value = result.content ?? '(binary or too large for text preview)';
      const originalText = input.value;
      input.readOnly = !conflict || result.content === null;
      if (!incoming) editor.append(input);
      if (conflict) {
        if (!input.readOnly && result.versions.local != null && result.versions.incoming != null) {
          const bar = node('div', null, 'bs-row');
          const backend = node('select', null, 'bs-select');
          backend.setAttribute('aria-label', 'Resolution backend');
          for (const value of ['Codex', 'Kiro', 'Antigravity']) {
            const option = node('option', value);
            option.value = value.toLowerCase();
            backend.append(option);
          }
          const preview = node('div', null, 'bs-list');
          bar.append(backend);
          button('Suggest resolution', async () => {
            const name = backend.value;
            if (!await confirm('Send the path and complete base, local and incoming versions of ' +
                path + ' to ' + name + '? It may also ask for read-only repository context (rules, history, other files). ' +
                'Check for private content first. This only generates a preview.')) {
              feedback.textContent = 'Suggestion cancelled.';
              return;
            }
            preview.replaceChildren();
            feedback.textContent = 'Waiting for ' + name + '...';
            const answer = await api('suggest_resolution', {repo: repo.value, token: review.token,
              path, backend: name, confirm: true});
            const changes = details('Changes from local', answer.local_diff || '(unchanged)');
            changes.open = true;
            const used = (answer.context_used || []).map(x => x.kind + ': ' + (x.title || x.error || '') +
              (x.bytes ? ' (' + x.bytes + ' B)' : '')).join('\n');
            preview.append(node('h4', 'Suggested resolution from ' + answer.backend), node('p', answer.reason),
              changes, details('Changes from incoming', answer.incoming_diff || '(unchanged)'),
              details('Proposed file', answer.content),
              details('Context it asked for (' + (answer.context_used || []).length + ')', used || '(none)'));
            button('Use suggestion in editor', async () => {
              if (input.value !== originalText && !await confirm('Replace your unsaved edits in the editor?')) {
                feedback.textContent = 'Your edits were kept.';
                return;
              }
              input.value = answer.content;
              input.focus();
              feedback.textContent = 'Review your edits, then save the resolution.';
            }, preview);
            button('Dismiss suggestion', async () => {
              preview.replaceChildren();
              feedback.textContent = 'Suggestion dismissed.';
            }, preview);
            feedback.textContent = 'Preview ready. No files changed.';
          }, bar);
          editor.append(bar, preview);
        }
        const controls = node('div', null, 'bs-row'); editor.append(controls);
        for (const [choice, title] of [['local', 'Keep local file'], ['incoming', 'Keep incoming file'], ['delete', 'Delete file'], ['manual', 'Save edited resolution']]) {
          const b = button(title, async () => {
            if (!await confirm(`${title}: ${path}? This resolves the whole file.`)) return;
            await api('resolve_conflict', { repo: repo.value, token: review.token, path, choice,
              content: choice === 'manual' ? input.value : undefined, confirm: true });
            await load(); await refreshStatus(); feedback.textContent = 'Resolved ' + path;
          }, controls);
          if (choice === 'manual') b.disabled = input.readOnly;
        }
      }
    }
    repo.onchange = () => { review = null; overview.replaceChildren(); files.replaceChildren(); editor.replaceChildren(); actions.replaceChildren(commitButton); updateCommitState(); void task(load); };
    message.oninput = updateCommitState;
    toolbar.append(repo); button('Review repository', load);
    const peerBar = node('div', null, 'bs-row');
    const peer = node('select', null, 'bs-select');
    peer.setAttribute('aria-label', 'Remote Pylon');
    const placeholder = node('option', 'Select remote Pylon');
    placeholder.value = '';
    peer.append(placeholder);
    const summary = node('div', '', 'bs-hint');
    summary.setAttribute('role', 'status');
    let comparison;
    function resetPeer() {
      comparison = null;
      pull.disabled = send.disabled = true;
      summary.textContent = '';
    }
    async function compare() {
      resetPeer();
      if (!peer.value) throw new Error('Select a registered Pylon host first.');
      comparison = await api('peer_sync', {host: peer.value, device: device.value, repo: repo.value, mode: 'compare', confirm: true});
      summary.textContent = comparison.incoming + ' incoming / ' + comparison.outgoing + ' outgoing commits';
      pull.disabled = !comparison.incoming;
      send.disabled = !comparison.outgoing;
      feedback.textContent = 'Compared committed changes.';
    }
    async function exchange(mode) {
      const sending = mode === 'send';
      const endpoint = [peer.value, device.value].filter(Boolean).join(' / ');
      const target = sending ? endpoint : 'this machine';
      if (!comparison || !await confirm('Fetch ' + (repo.selectedOptions[0]?.textContent || repo.value) + ' commits from ' + (sending ? 'this machine' : endpoint) + ' into sync/bundle on ' + target + '? Review and merge separately.')) {
        feedback.textContent = 'Transfer cancelled.';
        return;
      }
      const args = {host: peer.value, device: device.value, repo: repo.value, mode, confirm: true,
        local: comparison.local, remote: comparison.remote};
      resetPeer();
      const result = await api('peer_sync', args);
      if (!sending) { await load(); await refreshStatus(); }
      feedback.textContent = result.head.slice(0, 12) + ' ready for review on ' + target + '.';
    }
    const device = node('select', null, 'bs-select');
    device.setAttribute('aria-label', 'Gateway device');
    function direct() {
      const option = node('option', 'Host itself');
      option.value = '';
      device.replaceChildren(option);
    }
    direct();
    device.onchange = resetPeer;
    peerBar.append(peer, device);
    button('Find devices', async () => {
      resetPeer();
      direct();
      if (!peer.value) throw new Error('Select a gateway first.');
      const result = await api('peer_devices', {host: peer.value, confirm: true});
      for (const name of result.devices) device.append(node('option', name));
      feedback.textContent = result.devices.length ? 'Select a gateway device, then refresh.' : 'No agent devices found.';
      if (result.devices.length === 1) device.selectedIndex = 1;
    }, peerBar);
    button('Refresh peer', compare, peerBar);
    const pull = button('Pull & review', () => exchange('pull'), peerBar);
    const send = button('Send changes', () => exchange('send'), peerBar);
    // one call: commit pending work on both sides, pull + merge here, send + merge there (stops at a conflict)
    button('Sync both ways', async () => {
      if (!peer.value) throw new Error('Select a registered Pylon host first.');
      const label = repo.selectedOptions[0]?.textContent || repo.value;
      if (!await confirm('Sync ' + label + ' with ' + peer.value + ' both ways? Pending files on BOTH sides are committed, ' +
                         'then each side merges the other\'s commits (stops at a conflict).')) return;
      resetPeer();
      const r = await api('peer_round', {host: peer.value, repo: repo.value, commit_pending: true, confirm: true});
      summary.textContent = (r.steps || []).join(' · ');
      feedback.textContent = r.in_sync ? 'In sync at ' + String(r.local || '').slice(0, 12) + '.' : 'Not in sync yet - see the steps.';
      await load(); await refreshStatus();
    }, peerBar);
    // every repo with this peer + origin (merge origin here, round, push origin); stops at the first repo not in sync
    button('Sync all', async () => {
      if (!peer.value) throw new Error('Select a registered Pylon host first.');
      if (!await confirm('Sync ALL repos with ' + peer.value + '? Per repo: origin\'s new commits are merged here, ' +
                         'pending files on BOTH sides are committed, both sides merge, then origin gets HEAD ' +
                         '(fast-forward only). Stops at the first repo that is not in sync.')) return;
      resetPeer();
      const r = await api('peer_sync_all', {host: peer.value, commit_pending: true, confirm: true});
      summary.textContent = (r.repos || []).map(x => x.repo + ': ' + (x.error || (x.steps || []).join(' · '))).join(' | ');
      feedback.textContent = r.in_sync ? 'All repos in sync with ' + peer.value + '.'
        : 'Stopped' + ((r.not_attempted || []).length ? ' (not attempted: ' + r.not_attempted.join(', ') + ')' : '') + ' - see the steps.';
      await load(); await refreshStatus();
    }, peerBar);
    peer.onchange = () => { direct(); resetPeer(); };
    repo.addEventListener('change', resetPeer);
    resetPeer();
    api('peer_hosts').then(({hosts}) => {
      for (const name of hosts) peer.append(node('option', name));
      if (!hosts.length) placeholder.textContent = 'No registered peers';
    }).catch(error => { summary.textContent = error.message; });
    const settings = node('a', 'Manage Pylon hosts');
    settings.href = '/apps/providers/pylon/';
    peerBar.append(settings);
    card.append(toolbar, peerBar, summary, message, actions, feedback, overview, files, editor);
    host.append(card);
    void task(load);
    return { refresh: () => task(load), open: (key) => task(async () => {
      repo.value = key; await load(); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); message.focus();
    }) };
  } };
})();
