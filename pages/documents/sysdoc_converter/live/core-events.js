// appui-global-guard: ready-loaded -- this file is loaded by bootstrap.js AFTER `await window.AppUIReady`, so top-level AppUI reads are safe (the guard can't trace that cross-file deferral).
/* SysDoc Live Editor event streams and framework event-bus integration. */
window.SDE = window.SDE || {};

SDE._sseSource = null;
SDE._sseConnected = false;
SDE._ssePendingResolve = null;

SDE._initSSE = function() {
  if (window.SysDocRuntime && !SysDocRuntime.platform) return;
  if (SDE._sseSource) return;

  var bus = new AppUIEventBus(['sysdoc_editor']);
  SDE._sseSource = bus;

  bus.on('sysdoc_editor', 'render', function(data) {
    try {
      if (data.session_id && data.session_id === SDE.STATE.sessionId && data.html) {
        const container = document.getElementById('preview-container');
        if (container) {
          SDE._applyFullHtml(container, data.html);
          if (data.slides) SDE.STATE.slideCount = data.slides;
        }
        if (SDE._ssePendingResolve) {
          SDE._ssePendingResolve();
          SDE._ssePendingResolve = null;
        }
      }
    } catch (error) {
      // Ignore malformed event payloads.
    }
  });

  bus.onStatus(function(state) {
    SDE._sseConnected = (state === 'connected');
  });

  if (!SDE._sseUnloadBound) {
    SDE._sseUnloadBound = true;
    window.addEventListener('beforeunload', () => SDE._destroySSE());
  }
};

SDE._destroySSE = function() {
  SDE._sseDestroyed = true;
  if (SDE._sseSource) {
    SDE._sseSource.close();
    SDE._sseSource = null;
    SDE._sseConnected = false;
  }
};

SDE._initEvents = function() {
  if (window.SysDocRuntime && !SysDocRuntime.platform) return;
  const bus = SDE._shell?.events?.bus;
  if (!bus) {
    SDE._eventsConnected = false;
    return;
  }
  SDE.events = bus;
  SDE._eventsConnected = true;
  bus.on('converter', 'source_changed', (data) => {
    if (!SDE.STATE.currentPath) return;
    const files = (data?.files || []).join(', ');
    if (SDE._shell) SDE._shell.setStatus(`Converter updated (${files}) — re-rendering...`);
    SDE.refreshDocumentPreview();
  });
  bus.on('files', '*', (data, meta) => {
    const changedPath = (data?.path || '').replace(/\\/g, '/');
    if (changedPath.startsWith(SDE.FILE_ROOT)) SDE._refreshFileTree();
    if (meta.event === 'changed' && SDE.STATE.currentPath
        && changedPath === SDE.STATE.currentPath && !SDE.STATE.dirty) {
      SDE.openFile(SDE.STATE.currentPath);
    }
  });
  SDE._eventHealthTimer = AppUIPollRefresh.start(({signal}) => {
    return fetch((window.SysDocRuntime?.base || '') + '/events/status', {signal}).then((response) => response.json()).then((data) => {
      SDE._eventsConnected = data.subscribers > 0;
    }).catch(() => { SDE._eventsConnected = false; });
  }, 30000, {refreshOnVisible: true});
};

SDE._eventsConnected = null;
SDE.events = null;

SDE._destroyEvents = function() {
  if (SDE._eventHealthTimer) {
    SDE._eventHealthTimer.stop();
    SDE._eventHealthTimer = null;
  }
  SDE._destroySSE();
};
