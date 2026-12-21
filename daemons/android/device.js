(function () {
  'use strict';
  function show(el, value) { document.getElementById(el).textContent = value; }
  function storage(bytes) { return (bytes / (1024 ** 3)).toFixed(1) + ' GiB'; }
  async function refresh() {
    const button = document.getElementById('check');
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
      const r = await fetch('/v1/apps/android/device/status', {cache: 'no-store'});
      if (!r.ok) throw Error();
      const data = await r.json();
      if (!data.ok) throw Error();
      show('model', data.model + '  /  Android ' + data.android);
      show('battery', data.battery_pct < 0 ? 'Unavailable' : data.battery_pct + '%');
      show('power', data.charging ? 'Charging' : 'On battery');
      show('free', storage(data.free_bytes));
      show('total', 'Available out of ' + storage(data.total_bytes));
      show('uptime', Math.floor(data.uptime_ms / 3600000) + 'h ' + Math.floor(data.uptime_ms / 60000) % 60 + 'm');
      show('python', 'CPython ' + data.python);
      show('stamp', 'Updated ' + new Date().toLocaleTimeString());
      show('alerts', data.warnings.map(w => w.replaceAll('_',' ')).join(' / '));
    } catch (_) { show('stamp', 'Could not read device status. Try refreshing.'); }
    finally { button.disabled = false; }
  }
  window.AppUIReady.then(function(){
    AppUI.createApp({
      id: 'android-device', title: 'Device status', menubar: {theme:true},
      menu: {View:[{id:'refresh', label:'Refresh'}]},
      onAction: function(m,id){ if(id==='refresh') refresh(); },
      content: {render: function(el){
        el.innerHTML = `<section class="hp">
          <p><a href="/apps/platform/home/">Back to Pylon Home</a></p>
          <section class="hp-hero">
            <p class="hp-hello">Android device</p>
            <h1 class="hp-title"><b id="model">Reading device status</b></h1>
            <div class="hp-tools"><button id="check" class="hp-btn primary">Refresh</button>
            <span id="stamp" role="status"></span></div>
          </section>
          <p id="alerts" role="alert"></p>
          <div class="phone-stats">
            <article><span>Battery</span><strong id="battery"></strong><span id="power"></span></article>
            <article><span>Free storage</span><strong id="free"></strong><span id="total"></span></article>
            <article><span>Uptime</span><strong id="uptime"></strong><span id="python"></span></article>
          </div></section>`;
        document.getElementById('check').onclick=refresh;
        refresh();
      }}, statusbar:{}
    });
  });
})();
