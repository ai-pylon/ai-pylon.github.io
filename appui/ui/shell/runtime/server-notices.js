/* Server notifications in the status bar: system/notify over the event bus, plus level-filtered browser popups.
 *
 * Flow: app -> system/notify (store, severity, noise rule) -> event bus channel app:system/notify:center
 *       -> this indicator (every page with a status bar) -> browser notification when this device's level allows.
 * Severity scale (shared): debug < info < success < warning < error < critical; needs_input = waiting on the user.
 * The popup level is a per-device setting (localStorage). Default: critical + needs input; off on the server's own
 * machine (localhost), where the Windows tray already shows toasts.
 */
window.AppUIShellServerNotices = (function() {
  const APP = 'system/notify';
  const CHANNEL = 'app:system/notify:center';
  const KEY = 'appui.notices.popup';
  const CENTER = '/apps/system/notify/';
  const RANK = {debug: 0, info: 1, success: 2, warning: 3, error: 4, critical: 5};
  const CHOICES = [
    ['off', '끄기'],
    ['critical', '심각 + 입력 필요'],
    ['error', '오류 이상 + 입력 필요'],
    ['warning', '경고 이상 + 입력 필요'],
  ];

  function isServerMachine() {
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(location.hostname);
  }
  function defaultLevel() { return isServerMachine() ? 'off' : 'critical'; }
  function popupLevel() {
    try { return localStorage.getItem(KEY) || defaultLevel(); } catch (e) { return defaultLevel(); }
  }
  function setPopupLevel(value) { try { localStorage.setItem(KEY, value); } catch (e) { /* private mode */ } }

  /** Should this live bus item pop a browser notification on this device? */
  function wants(item, level) {
    if (!item || item.quiet || level === 'off' || !RANK.hasOwnProperty(level)) return false;
    if (item.status && item.status !== 'active') return false;
    return !!item.needs_input || (RANK[item.severity] || 0) >= RANK[level];
  }

  async function registration() {
    try { return await navigator.serviceWorker?.getRegistration?.('/') || null; } catch (e) { return null; }
  }

  async function popup(item) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const title = item.title || 'Pylon';
    const options = {
      body: item.message || '',
      tag: 'pylon-' + item.id,                       // one popup per notification, however many tabs are open
      data: {url: item.url || CENTER},
      requireInteraction: !!item.needs_input,
    };
    const reg = await registration();
    if (reg?.showNotification) {                      // Android Chrome allows only service-worker notifications
      try { await reg.showNotification(title, options); return true; } catch (e) { /* fall through */ }
    }
    try { const n = new Notification(title, options); n.onclick = () => { window.focus(); location.href = options.data.url; }; return true; }
    catch (e) { return false; }
  }

  // Web Push (system/webpush): notifications on this device even with Pylon closed. Needs a secure origin
  // (https, or localhost) and a browser with PushManager; on iPhone only for a Home Screen web app.
  function pushSupported() { return window.isSecureContext && 'PushManager' in window && 'serviceWorker' in navigator; }
  function keyBytes(b64) {
    const s = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(s), c => c.charCodeAt(0));
  }
  async function pushSubscription() {
    const reg = pushSupported() ? await registration() : null;
    try { return reg?.pushManager ? await reg.pushManager.getSubscription() : null; } catch (e) { return null; }
  }
  async function pushOn(level) {
    const reg = await registration();
    if (!reg?.pushManager) throw new Error('서비스 워커가 준비되지 않았습니다.');
    if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') throw new Error('알림 권한이 필요합니다.');
    const st = await AppUIApi.operation('system/webpush', 'status', {}, {timeout: 15000});
    if (!st?.ok) throw new Error(st?.error || 'Web Push를 사용할 수 없습니다.');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: keyBytes(st.public_key)});
    const label = (navigator.userAgentData?.platform || navigator.platform || 'device') + ' · ' + location.hostname;
    const r = await AppUIApi.operation('system/webpush', 'subscribe', {subscription: sub.toJSON(), level: level === 'off' ? 'critical' : level, label, confirm: true}, {timeout: 15000});
    if (!r?.ok) throw new Error(r?.error || '구독 저장 실패');
    return r.device;
  }
  async function pushOff() {
    const sub = await pushSubscription();
    if (!sub) return;
    try { await AppUIApi.operation('system/webpush', 'unsubscribe', {endpoint: sub.endpoint, confirm: true}, {timeout: 15000}); } catch (e) { /* server may be gone */ }
    try { await sub.unsubscribe(); } catch (e) { /* ignore */ }
  }
  async function pushLevel(level) {
    const sub = await pushSubscription();
    if (!sub || level === 'off') return;
    try { await AppUIApi.operation('system/webpush', 'set_level', {endpoint: sub.endpoint, level, confirm: true}, {timeout: 15000}); } catch (e) { /* ignore */ }
  }

  async function closePopup(id) {
    const reg = await registration();
    try { (await reg?.getNotifications?.({tag: 'pylon-' + id}) || []).forEach(n => n.close()); } catch (e) { /* ignore */ }
  }

  function mount(container) {
    if (!container || container.querySelector('.ai-status-notices') || window.__PYLON_ANONYMOUS__) return null;
    const wrap = document.createElement('div');
    wrap.className = 'ai-status-notices';
    wrap.dataset.appuiOwned = 'true';
    wrap.hidden = true;                               // shown once notify answers (public pages never see it)
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ai-status-notices-button';
    button.setAttribute('aria-haspopup', 'dialog');
    const bell = document.createElement('span'); bell.textContent = '🔔'; bell.setAttribute('aria-hidden', 'true');
    const count = document.createElement('span'); count.className = 'ai-status-notices-count';
    button.append(bell, count);
    wrap.append(button);
    container.prepend(wrap);

    const state = {unread: 0, severity: null, needs_input: false, latest: null};
    let panel = null;
    let bus = null;
    let closed = false;

    function render() {
      count.textContent = state.unread ? String(state.unread > 99 ? '99+' : state.unread) : '';
      button.dataset.severity = state.unread ? (state.severity || 'info') : 'none';
      button.classList.toggle('ai-status-notices-input', !!state.needs_input);
      const parts = [state.unread ? '읽지 않은 알림 ' + state.unread + '개' : '새 알림 없음'];
      if (state.needs_input) parts.push('확인이 필요한 알림이 있습니다');
      if (state.latest?.title) parts.push('최근: ' + state.latest.title);
      button.title = parts.join(' · ');
      button.setAttribute('aria-label', parts.join(', '));
    }

    function apply(data) {
      if (!data || typeof data !== 'object') return;
      if (typeof data.unread === 'number') state.unread = data.unread;
      if ('severity' in data) state.severity = data.severity;
      if ('needs_input' in data) state.needs_input = !!data.needs_input;
      const item = data.item;
      if (item) {
        if (!item.quiet) state.latest = item;
        if (item.status && item.status !== 'active') closePopup(item.id);
        else if (document.visibilityState !== 'visible' && wants(item, popupLevel())) popup(item);
        else if (!item.quiet && wants(item, popupLevel())) {
          button.classList.remove('ai-status-notices-pulse'); void button.offsetWidth;
          button.classList.add('ai-status-notices-pulse');
        }
      }
      render();
      if (panel) fillPanel();
    }

    async function refresh() {
      try {
        const r = await AppUIApi.operation(APP, 'unread', {}, {timeout: 15000});
        if (r?.ok) { wrap.hidden = false; apply(r); return true; }
      } catch (e) { /* notify unavailable or not allowed here: keep the last state */ }
      return false;
    }

    function fillPanel() {
      panel.replaceChildren();
      const head = document.createElement('strong');
      head.textContent = state.unread ? '읽지 않은 알림 ' + state.unread + '개' : '새 알림 없음';
      panel.append(head);
      if (state.latest) {
        const latest = document.createElement('p');
        latest.className = 'ai-status-notices-latest';
        latest.dataset.severity = state.latest.severity || 'info';
        latest.textContent = state.latest.title + (state.latest.message ? ' — ' + state.latest.message : '');
        panel.append(latest);
      }
      const label = document.createElement('label');
      label.textContent = '이 기기의 브라우저 알림';
      const select = document.createElement('select');
      CHOICES.forEach(([value, text]) => {
        const o = document.createElement('option'); o.value = value; o.textContent = text; select.append(o);
      });
      select.value = popupLevel();
      label.append(select);
      const note = document.createElement('p');
      note.className = 'ai-status-notices-note';
      const permission = () => {
        if (!('Notification' in window)) return '이 브라우저는 알림을 지원하지 않습니다.';
        if (select.value === 'off') return isServerMachine() ? '이 PC는 트레이 알림을 사용합니다.' : '';
        if (Notification.permission === 'denied') return '브라우저에서 알림이 차단되어 있습니다. 사이트 설정에서 허용하세요.';
        if (Notification.permission === 'default') return '알림 권한을 요청합니다…';
        return '이 탭이 보이지 않을 때 알림을 띄웁니다.';
      };
      select.onchange = async () => {
        setPopupLevel(select.value);
        pushLevel(select.value);
        if (select.value !== 'off' && 'Notification' in window && Notification.permission === 'default') {
          note.textContent = permission();
          try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
        }
        note.textContent = permission();
      };
      note.textContent = permission();
      const open = document.createElement('a');
      open.href = CENTER; open.textContent = '알림 센터 열기';
      panel.append(label, note);
      if (pushSupported()) {
        const push = document.createElement('label');
        push.className = 'ai-status-notices-push';
        const box = document.createElement('input'); box.type = 'checkbox';
        const pushNote = document.createElement('p'); pushNote.className = 'ai-status-notices-note';
        push.append(box, document.createTextNode(' Pylon을 닫아도 이 기기로 푸시 받기'));
        pushSubscription().then(sub => { box.checked = !!sub; });
        box.onchange = async () => {
          box.disabled = true;
          try {
            if (box.checked) {
              if (select.value === 'off') { select.value = 'critical'; setPopupLevel('critical'); }
              await pushOn(select.value);
              pushNote.textContent = '이 기기를 등록했습니다. 위 수준 이상의 알림과 입력이 필요한 알림이 옵니다.';
            } else { await pushOff(); pushNote.textContent = '이 기기의 푸시를 껐습니다.'; }
          } catch (e) { box.checked = !box.checked; pushNote.textContent = e.message; }
          finally { box.disabled = false; }
        };
        panel.append(push, pushNote);
      }
      panel.append(open);
    }

    function togglePanel(force) {
      const show = force ?? !panel;
      if (!show) {
        panel?.remove(); panel = null;
        document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', place);
        return;
      }
      panel = document.createElement('div');
      panel.className = 'ai-status-notices-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', '알림');
      fillPanel();
      wrap.append(panel);
      place();
      document.addEventListener('pointerdown', outside, true);
      window.addEventListener('resize', place);
    }
    // Keep the panel on screen: anchored above the bell's right edge it runs off the left edge on a phone (the bell
    // is not the right-most status item), so clamp it into the viewport with a margin and cap its height.
    function place() {
      if (!panel) return;
      const M = 8, vw = document.documentElement.clientWidth, bell = wrap.getBoundingClientRect();
      Object.assign(panel.style, {position: '', left: '', right: '', bottom: '', top: '', width: '', maxHeight: '', overflowY: ''});
      const width = Math.min(panel.getBoundingClientRect().width, vw - 2 * M);
      const left = Math.max(M, Math.min(bell.right - width, vw - M - width));
      Object.assign(panel.style, {position: 'fixed', left: left + 'px', right: 'auto', width: width + 'px',
        bottom: (window.innerHeight - bell.top + 6) + 'px', top: 'auto',
        maxHeight: Math.max(120, bell.top - 6 - M) + 'px', overflowY: 'auto'});
    }
    function outside(e) { if (!wrap.contains(e.target)) togglePanel(false); }
    button.onclick = () => togglePanel();
    const onKey = e => { if (e.key === 'Escape' && panel) togglePanel(false); };
    document.addEventListener('keydown', onKey);

    render();
    refresh().then(allowed => {
      if (!allowed || closed) return null;
      return Promise.resolve(window.AppUIEventBus ? null : AppUIAssets.load('runtimeServices')).then(() => {
      if (closed || typeof window.AppUIEventBus !== 'function') return;
      bus = new AppUIEventBus([CHANNEL]);
      bus.onAny((channel, event, data) => {
        if (channel === CHANNEL) apply(data);
        else if (channel === '_system' && event === 'reconnected') refresh();   // missed events while disconnected
      });
      });
    }).catch(() => { /* no live updates: the badge still shows the state at load */ });

    return {
      element: wrap,
      destroy() {
        closed = true;
        try { bus?.close(); } catch (e) { /* ignore */ }
        document.removeEventListener('keydown', onKey);
        togglePanel(false);
        wrap.remove();
      },
    };
  }

  return {mount, wants, popupLevel, setPopupLevel, defaultLevel, RANK};
})();
