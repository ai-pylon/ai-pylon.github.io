/* Embeddable Music Player Play Queue sidebar (Sidebar Gallery & right sidebar).
 * Works on ANY AppUI page via manifest.json "sidebar" ("music-player-queue").
 */
(function () {
  "use strict";
  const TYPE = "music-player-queue";
  const BASE = "/v1/apps/personal/library/music/";
  const STORAGE = "music-player:playback:v1";
  const POSITION = "music-player:position:v1";
  const CHANNEL_NAME = "pylon-music-player";
  const MAX_QUEUE = 5000;

  const trackKey = (t) => (t ? t.cue_id || t.url || "" : "");
  const fmtTime = (s) => {
    const n = Math.floor(s || 0);
    return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
  };
  const validPath = (v) =>
    typeof v === "string" &&
    v.length <= 2048 &&
    /^vfs:\/\/(?:gdrive|alias):\/\/[^\\?#%\x00-\x1f\x7f]+$/.test(v);

  function cleanTrack(t) {
    if (!t || !validPath(t.url) || typeof t.name !== "string" || !t.name) return null;
    const out = {
      url: t.url,
      name: t.name,
      size: Number.isFinite(t.size) && t.size >= 0 ? t.size : null,
    };
    if (typeof t.cue_id === "string" && t.cue_id) out.cue_id = t.cue_id;
    if (Number.isFinite(t.start_sec) && t.start_sec >= 0) out.start_sec = t.start_sec;
    if (Number.isFinite(t.end_sec) && t.end_sec >= 0) out.end_sec = t.end_sec;
    if (typeof t.album === "string" && t.album) out.album = t.album;
    if (typeof t.performer === "string" && t.performer) out.performer = t.performer;
    return out;
  }

  async function api(op, args = {}) {
    if (window.AppUIApi && window.AppUIApi.requestResponse) {
      const r = await window.AppUIApi.requestResponse(BASE + op, args, {
        method: "POST",
        timeout: 120000,
        decode: (res) => res.json(),
      });
      if (!r.data?.ok) throw Object.assign(new Error(r.data?.error || "Music Player unavailable"), {candidate:r.data?.candidate, requested:op === 'prepare' && args.url});
      return r.data;
    }
    const res = await fetch(BASE + op, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const data = await res.json();
    if (!data?.ok) throw Object.assign(new Error(data?.error || "Music Player unavailable"), {candidate:data?.candidate, requested:op === 'prepare' && args.url});
    return data;
  }

  function mountMusicSidebar(host) {
    host.replaceChildren();
    const isMiniHost = document.body?.dataset?.musicHost === "1";
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;
    let remoteMode = false;
    let remotePlaying = false;
    let remoteTime = 0;
    let remoteDuration = 0;
    let miniWin = null;
    let lastPosSave = 0;
    let queue = [];
    let index = -1;
    let current = null;
    let token = null;
    let busy = false;
    let epoch = 0;
    let restoringSeek = false;
    let resumeAt = 0;
    let shouldAutoResume = false;
    let playlists = [];
    let destroyed = false;

    const wrap = document.createElement("div");
    wrap.style.cssText =
      "display:flex;flex-direction:column;height:100%;min-height:0;padding:10px;gap:8px;font-size:12px;color:var(--text-primary);box-sizing:border-box;overflow-y:auto";

    // Header
    const hdr = document.createElement("div");
    hdr.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px";
    const hTitle = document.createElement("strong");
    hTitle.textContent = isMiniHost ? "♫ Mini Player (Persistent)" : "♫ Music Queue";
    hTitle.style.cssText = "font-size:13px";
    const hdrRight = document.createElement("div");
    hdrRight.style.cssText = "display:flex;align-items:center;gap:6px";
    const popBtn = document.createElement("button");
    popBtn.type = "button";
    popBtn.textContent = "⧉ Pop-out";
    popBtn.title = "Open persistent mini player window (survives F5 refresh)";
    popBtn.style.cssText =
      "padding:2px 7px;font-size:11px;border:1px solid var(--border);border-radius:6px;background:var(--bg-elevated);color:var(--text-primary);cursor:pointer";
    const fullLink = document.createElement("a");
    fullLink.href = "/apps/personal/library/music/";
    fullLink.textContent = "Library ↗";
    fullLink.target = isMiniHost ? "_blank" : "_self";
    fullLink.style.cssText = "font-size:11px;color:var(--accent);text-decoration:none";
    if (!isMiniHost) hdrRight.append(popBtn);
    hdrRight.append(fullLink);
    hdr.append(hTitle, hdrRight);

    // Remote status banner (shown when Pop-out Mini Player is active)
    const remoteBar = document.createElement("div");
    remoteBar.style.cssText =
      "display:none;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:7px;border:1px solid color-mix(in srgb,var(--accent) 45%,var(--border));background:color-mix(in srgb,var(--accent) 12%,var(--bg-elevated));font-size:11px";
    const remoteLbl = document.createElement("span");
    remoteLbl.textContent = "🟢 Pop-out 연결됨 (새로고침 무중단)";
    const remoteFocus = document.createElement("button");
    remoteFocus.type = "button";
    remoteFocus.textContent = "창 보기";
    remoteFocus.style.cssText =
      "padding:2px 6px;font-size:10.5px;border:1px solid var(--border);border-radius:5px;background:var(--bg-primary);color:var(--text-primary);cursor:pointer";
    remoteFocus.onclick = () => {
      if (miniWin && !miniWin.closed) miniWin.focus();
      else miniWin = window.open("/apps/personal/library/music/mini.htm", "pylon-music-mini", "width=370,height=560,resizable=yes");
    };
    remoteBar.append(remoteLbl, remoteFocus);

    // Remote seek bar (shown in remoteMode instead of local <audio>)
    const remoteSeekWrap = document.createElement("div");
    remoteSeekWrap.style.cssText = "display:none;align-items:center;gap:6px";
    const remoteToggle = document.createElement("button");
    remoteToggle.type = "button";
    remoteToggle.textContent = "▶";
    remoteToggle.style.cssText =
      "padding:3px 9px;font-size:12px;border:1px solid var(--accent);border-radius:6px;background:var(--accent);color:#fff;cursor:pointer";
    remoteToggle.onclick = () => sendCmd({ type: "toggle" });
    const remoteRange = document.createElement("input");
    remoteRange.type = "range";
    remoteRange.min = "0";
    remoteRange.max = "100";
    remoteRange.value = "0";
    remoteRange.style.cssText = "flex:1;min-width:0;accent-color:var(--accent)";
    remoteRange.onchange = () => {
      if (remoteDuration > 0) sendCmd({ type: "seek", time: (Number(remoteRange.value) / 100) * remoteDuration });
    };
    const remoteTimeLbl = document.createElement("span");
    remoteTimeLbl.textContent = "0:00";
    remoteTimeLbl.style.cssText = "font-size:10.5px;color:var(--text-muted);font-variant-numeric:tabular-nums";
    remoteSeekWrap.append(remoteToggle, remoteRange, remoteTimeLbl);

    const albumArt=document.createElement('img');albumArt.alt='Album artwork';albumArt.hidden=true;albumArt.style.cssText='max-width:100%;max-height:150px;object-fit:contain';
    const trackInfo=document.createElement('div');trackInfo.style.cssText='font-size:11px;color:var(--text-muted)';

    // Resume button (shown if autoplay was blocked on reload)
    const resumeBtn = document.createElement("button");
    resumeBtn.type = "button";
    resumeBtn.style.cssText =
      "display:none;padding:6px 10px;font-size:11.5px;font-weight:600;border:1px solid var(--accent);border-radius:7px;background:var(--accent);color:#fff;cursor:pointer";

    function sendCmd(cmd) {
      if (bc) bc.postMessage(Object.assign({ from: "remote" }, cmd));
    }

    function savePosition(forcePlaying) {
      if (!current) return;
      try {
        const playing = typeof forcePlaying === "boolean" ? forcePlaying : !audio.paused;
        const sec = Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : resumeAt;
        localStorage.setItem(
          POSITION,
          JSON.stringify({ url: current.url, key: trackKey(current), seconds: sec, playing, ts: Date.now() })
        );
      } catch (_) {}
    }

    function broadcastState() {
      if (!isMiniHost || !bc) return;
      try {
        bc.postMessage({
          type: "state",
          from: "host",
          playing: !audio.paused,
          time: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
          duration: Number.isFinite(audio.duration) ? audio.duration : 0,
          index,
          current: cleanTrack(current),
          queue: queue.slice(0, 300).map(cleanTrack).filter(Boolean),
          nowTitle: nowTitle.textContent,
          nowSub: nowSub.textContent,
        });
      } catch (_) {}
    }

    function setRemoteMode(on) {
      if (isMiniHost || remoteMode === on) return;
      remoteMode = on;
      remoteBar.style.display = on ? "flex" : "none";
      remoteSeekWrap.style.display = on ? "flex" : "none";
      audio.style.display = on ? "none" : "block";
      if (on) {
        resumeBtn.style.display = "none";
        if (token || !audio.paused) void dropToken();
      }
    }

    popBtn.onclick = async () => {
      const wasPlaying = !audio.paused;
      saveState();
      savePosition(wasPlaying || Boolean(current));
      if (token || !audio.paused) await dropToken();
      miniWin = window.open(
        "/apps/personal/library/music/mini.htm" + (wasPlaying ? "?autoplay=1" : ""),
        "pylon-music-mini",
        "width=370,height=560,resizable=yes"
      );
      if (miniWin) miniWin.focus();
    };

    // Now playing
    const nowTitle = document.createElement("div");
    nowTitle.textContent = "No track playing";
    nowTitle.style.cssText =
      "font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    const nowSub = document.createElement("div");
    nowSub.textContent = "Select a track or saved playlist";
    nowSub.style.cssText =
      "font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis";

    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.style.cssText = "width:100%;height:34px";

    // Transport controls
    const ctrl = document.createElement("div");
    ctrl.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;align-items:center";
    const mkBtn = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText =
        "padding:3px 7px;font-size:11px;border:1px solid var(--border);border-radius:6px;background:var(--bg-elevated);color:var(--text-primary);cursor:pointer";
      b.onclick = fn;
      return b;
    };
    const recovery = document.createElement('div');
    recovery.style.cssText = 'font-size:12px;overflow-wrap:anywhere';
    recovery.hidden = true;
    recovery.setAttribute('role', 'status');
    function showPath(label, path, compare) {
      const heading = document.createElement('strong');
      heading.textContent = label;
      const value = document.createElement('code');
      value.style.cssText = 'display:block;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;margin:3px 0 8px';
      const other = compare?.split('/');
      path.split('/').forEach((segment, i) => {
        if (i) value.append('/');
        if (other && segment && segment !== other[i]) {
          const changed = document.createElement('mark');
          changed.textContent = segment;
          value.append(changed);
        } else value.append(segment);
      });
      recovery.append(heading, value);
      recovery.hidden = false;
    }
    const repeat = document.createElement("select");
    repeat.style.cssText =
      "padding:2px 5px;font-size:11px;border:1px solid var(--border);border-radius:6px;background:var(--bg-elevated);color:var(--text-primary)";
    for (const [v, t] of [
      ["off", "Repeat off"],
      ["all", "Repeat all"],
      ["one", "Repeat 1"],
    ]) {
      repeat.add(new Option(t, v));
    }
    const shuffle = document.createElement("input");
    shuffle.type = "checkbox";
    const shLbl = document.createElement("label");
    shLbl.style.cssText = "display:inline-flex;align-items:center;gap:3px;font-size:11px;color:var(--text-muted)";
    shLbl.append(shuffle, document.createTextNode("Shuffle"));

    // Playlists quick loader
    const plRow = document.createElement("div");
    plRow.style.cssText = "display:flex;gap:4px;align-items:center";
    const plSel = document.createElement("select");
    plSel.style.cssText =
      "flex:1;min-width:0;padding:3px 6px;font-size:11px;border:1px solid var(--border);border-radius:6px;background:var(--bg-elevated);color:var(--text-primary)";
    plSel.add(new Option("Saved playlists…", ""));
    const plPlay = mkBtn("Play", async () => {
      const id = plSel.value;
      if (!id) return;
      if (remoteMode) { sendCmd({ type: "load_playlist", id }); return; }
      if (busy) return;
      nowSub.textContent = "Loading playlist…";
      try {
        const r = await api("playlist_get", { id });
        const items = (r.playlist?.tracks || []).map(cleanTrack).filter(Boolean);
        if (!items.length) {
          nowSub.textContent = "Playlist is empty";
          return;
        }
        queue = items.slice(0, MAX_QUEUE);
        index = -1;
        saveState();
        renderQueue();
        await playIndex(0);
      } catch (e) {
        nowSub.textContent = e.message;
      }
    });
    plRow.append(plSel, plPlay);

    let playlistRevision = null,playlistBusy=false;
    plSel.setAttribute('aria-label','Saved playlist');
    const plName=document.createElement('input');plName.placeholder='Playlist name';plName.setAttribute('aria-label','Playlist name');plName.maxLength=120;
    const plManage=document.createElement('div');plManage.style.cssText='display:flex;gap:4px;flex-wrap:wrap';
    async function reloadPlaylists(selected=plSel.value){
      plSel.dataset.playlistsReady='false';
      const r=await api('playlists_list');if(destroyed)return;playlists=r.playlists||[];playlistRevision=r.revision;plSel.dataset.playlistsReady='true';
      plSel.replaceChildren(new Option('Saved playlists ('+playlists.length+')',''));
      for(const p of playlists)plSel.add(new Option(p.name+' · '+p.count,p.id));
      if(playlists.some(p=>p.id===selected))plSel.value=selected;
    }
    async function playlistChange(action){
      if(playlistBusy)return;
      if(remoteMode){nowSub.textContent='Manage playlists in the player window.';return;}
      if(playlistRevision===null){nowSub.textContent='Refresh saved playlists before editing.';return;}
      if(action!=='create'&&!plSel.value){nowSub.textContent='Choose a saved playlist.';return;}
      if(['create','replace'].includes(action)&&(!queue.length||queue.some(t=>t.cue_id||!t.url.startsWith('vfs://gdrive://')))){nowSub.textContent='Save a queue of native Drive audio files; virtual CUE tracks are not supported in saved playlists.';return;}
      const name=plName.value.trim();
      if(['create','rename'].includes(action)&&!name){nowSub.textContent='Enter a playlist name.';return;}
      playlistBusy=true;plManage.querySelectorAll('button').forEach(button=>button.disabled=true);
      try{
        if(!await AppUIDialog.confirmAsync(action+' saved playlist'+(name?' “'+name+'”':'')+'?',{danger:action==='delete'}))return;
        const r=await api('playlist_change',{action,id:plSel.value||undefined,name,tracks:['create','replace'].includes(action)?queue.map(t=>({url:t.url})):undefined,expected_revision:playlistRevision,confirm:true});
        await reloadPlaylists(action==='delete'?'':r.id);nowSub.textContent='Playlist '+(action==='delete'?'deleted':'saved and verified on Google Drive')+'.';
      }catch(e){nowSub.textContent=e.message+' Refresh playlists before retrying.';playlistRevision=null;}finally{playlistBusy=false;plManage.querySelectorAll('button').forEach(button=>button.disabled=false);}
    }
    plManage.append(plName,mkBtn('Save queue',()=>playlistChange('create')),mkBtn('Replace playlist',()=>playlistChange('replace')),mkBtn('Rename playlist',()=>playlistChange('rename')),mkBtn('Delete playlist',()=>playlistChange('delete')),mkBtn('Refresh playlists',()=>reloadPlaylists().catch(e=>{nowSub.textContent=e.message;})));
    const loadPlaylist=mkBtn('Load playlist',async()=>{
      if(remoteMode){nowSub.textContent='Load playlists in the player window.';return;}
      if(!plSel.value||busy)return;
      try{const r=await api('playlist_get',{id:plSel.value});await dropToken();queue=(r.playlist?.tracks||[]).map(cleanTrack).filter(Boolean);index=-1;current=null;playlistRevision=r.revision;saveState();renderQueue();broadcastState();nowSub.textContent='Playlist loaded. Choose a track to play.';}catch(e){nowSub.textContent=e.message;}
    });plRow.append(loadPlaylist);

    let scanEpoch=0;
    const scanStatus=document.createElement('div');scanStatus.setAttribute('role','status');scanStatus.dataset.musicScan='';
    const cancelScan=mkBtn('Cancel scan',()=>{scanEpoch++;scanStatus.textContent='Scan cancelled; queue unchanged.';cancelScan.hidden=true;});cancelScan.hidden=true;
    async function scanFolder(vfsUrl,{append=false,excludeSourceAlternates=false}={}){
      if(remoteMode){nowSub.textContent='Open the full player to scan folders.';return false;}
      const own=++scanEpoch,dirs=[{url:vfsUrl,depth:0}],seen=new Set(),tracks=[],omissions=[],unsupportedFormats=new Set();let checked=0;
      cancelScan.hidden=false;scanStatus.textContent='Scanning folders...';
      try{
        while(dirs.length&&tracks.length<MAX_QUEUE&&checked<200){
          if(destroyed||own!==scanEpoch)return false;
          const folder=dirs.pop();if(seen.has(folder.url))continue;seen.add(folder.url);checked++;
          let offset=0;
          do{
            const r=await api('browse',{url:folder.url,fresh:true,complete:true,offset,limit:500});
            if(destroyed||own!==scanEpoch)return false;
            const entries=(r.entries||[]).slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
            const childFolders=[];
            for(const row of entries){
              if(row.kind==='track'){if(tracks.length<MAX_QUEUE)tracks.push(row);else omissions.push('Track limit reached');}
              else if(row.kind==='file'){const match=/\.(ape|wma|asf|wv|dsf|dff)$/i.exec(row.name);if(match)unsupportedFormats.add(match[1].toUpperCase());}
              else if(row.kind==='dir'){if(excludeSourceAlternates&&/^(?:alternate(?:-|$)|extras-from-repeat-import$)/i.test(row.name)){omissions.push('Alternate source folder left out: '+row.name);continue;}if(folder.depth<12)childFolders.push({url:row.url,depth:folder.depth+1});else omissions.push('Depth limit: '+row.name);}
            }
            dirs.push(...childFolders.reverse());
            if(r.ambiguous)omissions.push(r.ambiguous+' ambiguous entries');
            if(r.omitted)omissions.push(String(r.omitted)+' omitted entries');
            const next=r.next_offset;if(next!=null&&(!Number.isInteger(next)||next<=offset))throw Error('Folder pagination did not advance');offset=next;
            scanStatus.textContent='Scanning · '+checked+' folders · '+tracks.length+' tracks';
          }while(offset!=null&&tracks.length<MAX_QUEUE);
        }
        if(dirs.length)omissions.push('Folder or track limit reached; '+dirs.length+' folders left');
        if(unsupportedFormats.size)omissions.push('Unsupported source formats: '+Array.from(unsupportedFormats).sort().join(', '));
        if(!tracks.length){scanStatus.textContent='No browser-playable tracks found.'+(unsupportedFormats.size?' Unsupported source formats: '+Array.from(unsupportedFormats).sort().join(', ')+'.':'');return false;}
        if(own!==scanEpoch||destroyed)return false;cancelScan.hidden=true;
        scanStatus.textContent='Scan complete. Opening queue…';
        if(append){const room=MAX_QUEUE-queue.length;if(tracks.length>room)omissions.push('Queue limit reached');queue.push(...tracks.slice(0,room).map(cleanTrack).filter(Boolean));saveState();renderQueue();broadcastState();}
        else await controller.playTracks(tracks,0);
        scanStatus.textContent='Scan complete · '+checked+' folders · '+tracks.length+' tracks'+(omissions.length?' · '+omissions.join('; '):'');return true;
      }catch(e){if(own===scanEpoch)scanStatus.textContent='Scan stopped; queue unchanged: '+e.message;return false;}
      finally{if(own===scanEpoch)cancelScan.hidden=true;}
    }

    let directClient=null,tokenMode='proxy';
    const transport=document.createElement('select');transport.setAttribute('aria-label','Playback transport');
    transport.add(new Option('Pylon proxy','proxy'));transport.add(new Option('Browser-direct Google Drive','direct'));
    transport.add(new Option('Android / Direct Google Drive', 'android-drive'));
    transport.add(new Option('Android / Pylon relay', 'android'));
    const isAndroid = mode => mode === 'android' || mode === 'android-drive';
    let androidTimer, androidPlaying = false;
    const androidToggle = mkBtn('Play on Android', async () => {
      if (!token || !isAndroid(tokenMode)) {
        if (queue.length) await playIndex(Math.max(index, 0));
        else nowSub.textContent = 'Choose a track to play on Android.';
        return;
      }
      androidToggle.disabled = true;
      const active = token;
      try {
        const r = await androidCommand(androidPlaying ? 'pause' : 'play', active);
        if (active === token) displayAndroid(r);
      } catch (e) {
        if (active === token) nowSub.textContent = e.message;
      } finally { androidToggle.disabled = false; }
    });
    function androidCommand(action, receipt, extra = {}) {
      return api('android_playback', {action, token: receipt, direct: tokenMode === 'android-drive', confirm: true, ...extra});
    }
    function displayAndroid(r) {
      androidPlaying = r.playing;
      androidToggle.disabled = !!r.buffering;
      androidToggle.textContent = r.playing ? 'Pause Android' : 'Play on Android';
      nowSub.textContent = r.buffering ? 'Buffering on Android...' :
        (r.direct ? 'Android Drive / ' : 'Android / ') + (r.playing ? 'Playing' : 'Paused') + ' / ' +
        fmtTime(r.position_ms / 1000) + ' / ' + fmtTime(r.duration_ms / 1000);
    }
    function syncOutput() {
      const selected = isAndroid(transport.value);
      audio.hidden = selected;
      androidToggle.hidden = !selected;
      popBtn.hidden = selected;
    }
    let upcoming = null;
    function releaseUpcoming() {
      const old = upcoming;
      upcoming = null;
      if (old?.receipt) void api('release', {token: old.receipt.token}).catch(() => {});
    }
    async function prepareUpcoming(active, track) {
      const job = upcoming = {track};
      try {
        const receipt = await api('prepare', {url: track.url});
        if (upcoming !== job || token !== active || destroyed) {
          await api('release', {token: receipt.token});
          return;
        }
        job.receipt = receipt;
        await androidCommand('preload', receipt.token, {current: active});
      } catch (_) {
        // The prepared receipt remains usable for a normal load on older phones.
      }
    }
    async function pumpAndroid(active, own) {
      if (destroyed || own !== epoch || token !== active) return;
      try {
        const r = await androidCommand('poll', active);
        if (destroyed || own !== epoch || token !== active) return;
        displayAndroid(r);
        const left = r.duration_ms - r.position_ms;
        const next = queue[index + 1];
        if (r.direct && r.playing && !upcoming && left > 4000 && left <= 30000 &&
            !shuffle.checked && repeat.value !== 'one' && next && !next.cue_id && !Number.isFinite(next.start_sec)) {
          void prepareUpcoming(active, next);
        }
        if (r.ended) {
          if (r.direct && upcoming?.receipt && upcoming.track === next &&
              !shuffle.checked && repeat.value !== 'one' && !busy) {
            return playIndex(index + 1);
          }
          await dropToken();
          if (own === epoch && !destroyed) {
            if (repeat.value === 'one') await playIndex(index);
            else advance(1, true);
          }
          return;
        }
        androidTimer = setTimeout(() => pumpAndroid(active, own), r.direct ? (r.playing && left > 0 && left < 3500 ? 200 : 1800) : (r.playing || r.buffering ? 150 : 1200));
      } catch (e) {
        if (token === active) {
          nowSub.textContent = e.message;
          if (tokenMode === 'android-drive') {
            androidTimer = setTimeout(() => pumpAndroid(active, own), 6000);
          } else await dropToken();
        }
      }
    }
    try {
      const saved = localStorage.getItem('music-player:transport');
      if (['android-drive','android','direct','proxy'].includes(saved)) transport.value = saved;
    } catch (_) {}
    syncOutput();
    const directPanel=document.createElement('div');directPanel.style.cssText='flex-direction:column;gap:4px';
    const directStatus=document.createElement('div');directStatus.setAttribute('role','status');
    const clientId=document.createElement('input');clientId.setAttribute('aria-label','Google Web OAuth client ID');clientId.placeholder='Google Web OAuth client ID';
    try{clientId.value=localStorage.getItem('music-player:direct-client-id')||'';}catch(_){}
    const authorize=mkBtn('Authorize Google',()=>{try{directClient.authorize();}catch(e){directStatus.textContent=e.message;}});authorize.disabled=true;
    const setupDirect=mkBtn('Set up direct access',async()=>{
      setupDirect.disabled=true;
      try{
        if(!window.VFSDriveDirect)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/apps/file/vfs/assets/drive-direct.js';script.onload=resolve;script.onerror=()=>reject(Error('Direct VFS client unavailable'));document.head.append(script);});
        if(!directClient)directClient=window.VFSDriveDirect.create({scope:'/apps/personal/library/music/',worker:'/apps/personal/library/music/direct-worker.js',onStatus:message=>{directStatus.textContent=message;authorize.hidden=Boolean(directClient?.connected());}});
        await directClient.setup(clientId.value.trim());authorize.disabled=false;
        try{localStorage.setItem('music-player:direct-client-id',clientId.value.trim());}catch(_){}
      }catch(e){directStatus.textContent=e.message;}finally{setupDirect.disabled=false;}
    });
    const disconnectDirect=mkBtn('Disconnect Google',async()=>{if(tokenMode==='direct'){epoch++;await dropToken();}await directClient?.disconnect();directStatus.textContent='Browser authorization disconnected.';});
    directPanel.append(clientId,setupDirect,authorize,disconnectDirect,directStatus);directPanel.style.display=transport.value==='direct'?'flex':'none';
    transport.onchange=async()=>{syncOutput();epoch++;await dropToken();directPanel.style.display=transport.value==='direct'?'flex':'none';try{localStorage.setItem('music-player:transport',transport.value);}catch(_){}nowSub.textContent=transport.value==='android-drive'?'Authorize Google Drive on the phone, then choose a track.':'Transport changed. Choose or resume a track.';};
    api('roots').then(r=>{
      if(!clientId.value&&r.direct_client_id)clientId.value=r.direct_client_id;
      let previousConsent=false;try{previousConsent=localStorage.getItem('vfs-drive-direct:consented:v1')===clientId.value;}catch(_){}
      if(transport.value==='direct'&&previousConsent)setupDirect.click();
    }).catch(()=>{});

    let connectionDialog=null;
    function showConnection(){
      if(connectionDialog)return;
      const movedControls=!remoteMode;
      const body=document.createElement('div');body.style.cssText='display:flex;flex-direction:column;gap:10px';
      if(remoteMode){
        const text=document.createElement('p');text.textContent='Playback is running in the pop-out player. Change its connection there.';
        body.append(text,mkBtn('Open player window',()=>remoteFocus.click()));
      }else body.append(transport,directPanel);
      connectionDialog=new AbortController();
      AppUIDialog.show({title:'Playback connection',body,buttons:[{text:'Close'}],signal:connectionDialog.signal,onClose:()=>{
        connectionDialog=null;
        if(!destroyed&&movedControls){wrap.insertBefore(transport,plRow);wrap.insertBefore(directPanel,plRow);}
      }});
    }
    hdrRight.prepend(mkBtn('Connection',showConnection));

    // Queue header + list
    const qHdr = document.createElement("div");
    qHdr.style.cssText = "display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--text-muted)";
    const qCount = document.createElement("span");
    qCount.textContent = "0 tracks";
    const qClear = mkBtn("Clear", async () => {
      if (remoteMode) { sendCmd({ type: "clear" }); return; }
      if (busy) return;
      await dropToken();
      scanEpoch++;cancelScan.hidden=true;scanStatus.textContent='';try{localStorage.removeItem(POSITION);}catch(_){}
      queue = [];
      index = -1;
      current = null;
      nowTitle.textContent = "No track playing";
      nowSub.textContent = "Queue cleared";
      saveState();
      renderQueue();
      broadcastState();
    });
    qHdr.append(qCount, qClear);

    const list = document.createElement("div");
    list.style.cssText =
      "flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:2px;border-top:1px solid var(--border);padding-top:6px";

    function loadState() {
      try {
        const s = JSON.parse(localStorage.getItem(STORAGE) || "null");
        const pos = JSON.parse(localStorage.getItem(POSITION) || "null");
        if (s?.version === 1) {
          queue = Array.isArray(s.queue) ? s.queue.slice(0, MAX_QUEUE).map(cleanTrack).filter(Boolean) : [];
          const rem = cleanTrack(s.track);
          if (rem) {
            index =
              Number.isInteger(s.index) && trackKey(queue[s.index]) === trackKey(rem)
                ? s.index
                : queue.findIndex((t) => trackKey(t) === trackKey(rem));
            if (!current) {
              current = rem;
              resumeAt = pos?.url === rem.url && Number.isFinite(pos.seconds) ? Math.max(0, pos.seconds) : 0;
              shouldAutoResume =
                pos?.url === rem.url &&
                pos?.playing === true &&
                Number.isFinite(pos.ts) &&
                Date.now() - pos.ts < 30000;
              nowTitle.textContent = rem.name;
              nowSub.textContent = "Saved · " + fmtTime(resumeAt);
              resumeBtn.textContent='Resume saved playback ('+fmtTime(resumeAt)+')';resumeBtn.style.display='block';
              resumeBtn.onclick=()=>{if(remoteMode)sendCmd({type:'toggle'});else if(index>=0)playIndex(index,resumeAt);};
            }
          }
          if (["off", "all", "one"].includes(s.repeat)) repeat.value = s.repeat;
          shuffle.checked = s.shuffle === true;
          if(Number.isFinite(s.volume))audio.volume=Math.max(0,Math.min(1,s.volume));
        }
      } catch (_) {}
      renderQueue();
    }

    function saveState() {
      try {
        const prev = JSON.parse(localStorage.getItem(STORAGE) || "{}") || {};
        const snap = Object.assign({}, prev, {
          version: 1,
          queue: queue.slice(0, MAX_QUEUE).map(cleanTrack).filter(Boolean),
          index,
          track: cleanTrack(current),
          repeat: repeat.value,
          shuffle: shuffle.checked,
          volume: audio.volume,
        });
        localStorage.setItem(STORAGE, JSON.stringify(snap));
      } catch (_) {}
    }

    async function dropToken() {
      releaseUpcoming();
      clearTimeout(androidTimer);
      const old = token,oldMode=tokenMode;
      token = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (old) {
        if (isAndroid(oldMode)) {
          androidPlaying = false;
          androidToggle.disabled = false;
          androidToggle.textContent = 'Play on Android';
          await androidCommand('stop', old).catch(() => {});
        }
        try {
          if(oldMode==='direct')await directClient?.release(old);else await api('release',{token:old});
        } catch (_) {}
      }
    }

    async function playIndex(i, pos = 0) {
      if (busy || i < 0 || i >= queue.length) return;
      busy = true;
      recovery.hidden = true;
      recovery.replaceChildren();
      const myEpoch = ++epoch;
      const track = queue[i];
      index = i;
      const targetPos = pos > 0 ? pos : Number.isFinite(track.start_sec) ? track.start_sec : 0;
      try {
        if (token && current?.url === track.url && audio.readyState >= 1 && !audio.error && Number.isFinite(track.start_sec)) {
          current = track;
          nowTitle.textContent = track.name;
          nowSub.textContent =
            (track.album ? track.album + " · " : "") +
            fmtTime(track.start_sec) +
            (Number.isFinite(track.end_sec) ? "–" + fmtTime(track.end_sec) : "");
          saveState();
          renderQueue();
          try {
            audio.currentTime = Number.isFinite(audio.duration)
              ? Math.min(targetPos, Math.max(0, audio.duration - 0.25))
              : targetPos;
          } catch (_) {}
          audio.play().catch(() => {});
          return;
        }
        const prepared = transport.value === 'android-drive' && upcoming?.track === track && upcoming.receipt;
        if (prepared) upcoming = null;
        await dropToken();
        if (myEpoch !== epoch || destroyed) {
          if (prepared) await api('release', {token: prepared.token});
          return;
        }
        current = track;
        resumeAt = targetPos;
        restoringSeek = targetPos > 0;
        nowTitle.textContent = track.name;
        nowSub.textContent = "Opening Drive stream…";
        saveState();
        renderQueue();
        const selectedMode=transport.value;
        if (isAndroid(selectedMode)) {
          if (track.cue_id || Number.isFinite(track.start_sec)) throw Error('Choose a standalone track for Android playback.');
          restoringSeek = false;
          resumeBtn.style.display = 'none';
          nowSub.textContent = 'Connecting to Android...';
          const receipt = prepared || await api('prepare', {url: track.url, find_track: true});
          if (destroyed || myEpoch !== epoch) {
            await api('release', {token: receipt.token});
            return;
          }
          token = receipt.token;
          tokenMode = selectedMode;
          try {
            const state = await androidCommand('load', receipt.token, {title: track.name});
            if (token !== receipt.token || myEpoch !== epoch) return;
            displayAndroid(state);
            void pumpAndroid(receipt.token, myEpoch);
          } catch (error) {
            if (token === receipt.token) await dropToken();
            throw error;
          }
          return;
        }
        let r;
        if(selectedMode==='direct'){
          if(!directClient?.connected())throw Error('Authorize Google for direct playback. Use Set up direct access, then Authorize Google.');
          const descriptor=await api('direct_prepare',{url:track.url});r=await directClient.open(descriptor.handle);
        }else r=await api('prepare',{url:track.url});
        if (myEpoch !== epoch || destroyed) {
          if(selectedMode==='direct')await directClient.release(r.token).catch(()=>{});else await api('release',{token:r.token}).catch(()=>{});
          return;
        }
        token = r.token;tokenMode=selectedMode;
        const begin = () => {
          if (myEpoch !== epoch || token !== r.token) return;
          resumeBtn.style.display = "none";
          audio.play().catch(() => {
            nowSub.textContent = "Ready — press Play";
            resumeBtn.textContent = "▶ 이어 재생 (" + fmtTime(targetPos) + ")";
            resumeBtn.style.display = "block";
            resumeBtn.onclick = () => {
              resumeBtn.style.display = "none";
              audio.play().catch(() => {});
            };
          });
        };
        if (restoringSeek) {
          audio.addEventListener(
            "loadedmetadata",
            () => {
              if (myEpoch !== epoch || token !== r.token) return;
              try {
                audio.currentTime = Number.isFinite(audio.duration)
                  ? Math.min(targetPos, Math.max(0, audio.duration - 0.25))
                  : targetPos;
              } catch (_) {}
              restoringSeek = false;
              begin();
            },
            { once: true }
          );
        }
        audio.src = r.url;
        albumArt.hidden=true;albumArt.removeAttribute('src');trackInfo.textContent='';
        if(selectedMode==='proxy')api('track_metadata',{url:track.url}).then(meta=>{
          if(myEpoch!==epoch||destroyed||!meta.ok||!meta.available)return;
          trackInfo.textContent=[meta.tags?.artist,meta.tags?.album,meta.technical?.sample_rate?meta.technical.sample_rate+' Hz':''].filter(Boolean).join(' · ');
          if(meta.art_data_url){albumArt.src=meta.art_data_url;albumArt.hidden=false;}
        }).catch(()=>{});
        nowSub.textContent =
          (track.album ? track.album + " · " : "") + (r.bytes / 1048576).toFixed(1) + " MB";
        if (!restoringSeek) begin();
      } catch (e) {
        if (destroyed || epoch !== myEpoch) return;
        restoringSeek = false;
        nowSub.textContent = e.message;
        const found = e.candidate;
        const match = found && validPath(found.url) && queue[i] === track
          ? 'vfs://gdrive://' + found.folder + '/' + found.url.split('/').pop() : null;
        if (e.requested && queue[i] === track) showPath('Requested path', e.requested, match);
        if (match) {
          showPath('Matching Drive path (' + (found.size / 1048576).toFixed(1) + ' MB)', match, e.requested);
          recovery.append(mkBtn('Use this track and play', () => {
            if (destroyed || epoch !== myEpoch || queue[i] !== track || busy) return;
            queue[i] = {...track, url:found.url, size:found.size};
            void playIndex(i);
          }));
          recovery.hidden = false;
        }
      } finally {
        busy = false;
      }
    }

    function advance(delta = 1, ended = false) {
      if (busy || !queue.length) return;
      if (ended && repeat.value === "one") {
        audio.currentTime = Number.isFinite(current?.start_sec) ? current.start_sec : 0;
        audio.play().catch(() => {});
        return;
      }
      let n = index + delta;
      if (shuffle.checked && queue.length > 1 && delta > 0) {
        do {
          n = Math.floor(Math.random() * queue.length);
        } while (n === index);
      }
      if (n >= queue.length && repeat.value === "all") n = 0;
      if (n < 0 && repeat.value === "all") n = queue.length - 1;
      if (n >= 0 && n < queue.length) playIndex(n);
      else nowSub.textContent = "End of queue";
    }

    function renderQueue() {
      qCount.textContent = queue.length + " tracks" + (index >= 0 ? " · #" + (index + 1) : "");
      const fragment=document.createDocumentFragment();
      if (!queue.length) {
        const empty = document.createElement("div");
        empty.textContent = "Queue is empty. Open Music Player or pick a saved playlist.";
        empty.style.cssText = "color:var(--text-muted);padding:8px 2px";
        fragment.append(empty);list.replaceChildren(fragment);
        return;
      }
      queue.slice(0, 300).forEach((t, i) => {
        const row = document.createElement("div");
        const active = trackKey(current) === trackKey(t);
        row.style.cssText =
          "display:flex;align-items:center;gap:5px;padding:4px 6px;border-radius:6px;cursor:pointer;" +
          (active ? "background:var(--accent-muted);color:var(--accent);font-weight:600" : "");
        const num = document.createElement("span");
        num.textContent = String(i + 1).padStart(2, "0");
        num.style.cssText = "font-size:10px;color:var(--text-muted);width:18px;flex:0 0 auto";
        const nm = document.createElement("span");
        nm.textContent = t.name;
        nm.title = t.cue_id || t.url;
        nm.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
        row.onclick = () => {
          if (remoteMode) sendCmd({ type: "play_index", index: i });
          else playIndex(i);
        };
        const rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = "×";
        rm.title = "Remove";
        rm.style.cssText =
          "border:0;background:transparent;color:var(--text-muted);cursor:pointer;padding:0 4px;font-size:13px";
        rm.onclick = (e) => {
          e.stopPropagation();
          if (remoteMode) { sendCmd({ type: "remove", index: i }); return; }
          if (busy) return;
          queue.splice(i, 1);
          if (i < index) index--;
          else if (i === index) index = i - 1;
          saveState();
          renderQueue();
          broadcastState();
        };
        row.append(num, nm, rm);
        fragment.append(row);
      });
      list.replaceChildren(fragment);
    }

    audio.ontimeupdate = () => {
      const now = Date.now();
      if (now - lastPosSave > 2000) {
        lastPosSave = now;
        savePosition();
        broadcastState();
      }
      if (token && !busy && !restoringSeek && Number.isFinite(current?.end_sec) && audio.currentTime >= current.end_sec) {
        if (repeat.value === "one") {
          audio.currentTime = current.start_sec || 0;
          audio.play().catch(() => {});
        } else {
          advance(1, true);
        }
      }
    };
    audio.onplaying = () => document.dispatchEvent(new CustomEvent("pylon-music-playing",{detail:{url:current?.url||""}}));
    audio.onplay = () => {
      resumeBtn.style.display = "none";
      if (isMiniHost && current) document.title = "▶ " + current.name + " — Pylon Mini Player";
      savePosition(true);
      broadcastState();
    };
    audio.onpause = () => {
      if (isMiniHost && current) document.title = "⏸ " + current.name + " — Pylon Mini Player";
      savePosition(false);
      broadcastState();
    };
    audio.onerror=()=>{
      if(!audio.getAttribute('src')||destroyed)return;
      restoringSeek=false;resumeAt=Number.isFinite(audio.currentTime)&&audio.currentTime>0?audio.currentTime:resumeAt;savePosition(false);
      nowSub.textContent=tokenMode==='direct'?'Direct stream interrupted. Reconnect if needed, then resume.':'Playback expired or unavailable. Resume to check Drive access again.';
      resumeBtn.textContent='Resume playback';resumeBtn.style.display='block';
      resumeBtn.onclick=()=>{if(index>=0)playIndex(index,resumeAt);};
    };
    audio.onseeked=()=>savePosition();
    audio.onended = () => advance(1, true);
    audio.onvolumechange = saveState;
    repeat.onchange = saveState;
    shuffle.onchange = saveState;

    ctrl.append(
      mkBtn("⏮", () => (remoteMode ? sendCmd({ type: "prev" }) : advance(-1))),
      mkBtn("⏭", () => (remoteMode ? sendCmd({ type: "next" }) : advance(1))),
      mkBtn("⏹", async () => {
        if (remoteMode) { sendCmd({ type: "stop" }); return; }
        epoch++;scanEpoch++;cancelScan.hidden=true;
        await dropToken();
        nowSub.textContent = "Stopped";
        savePosition(false);
        broadcastState();
      }),
      repeat,
      shLbl
    );

    wrap.append(hdr, remoteBar, albumArt, nowTitle, trackInfo, nowSub, recovery, resumeBtn, audio, androidToggle, remoteSeekWrap, ctrl, transport, directPanel, plRow, plManage, scanStatus, cancelScan, qHdr, list);
    host.append(wrap);

    // Drag-and-drop onto Music Player sidebar to play any dragged Drive/Catalog folder
    wrap.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      wrap.style.outline = "2px dashed var(--accent)";
      wrap.style.outlineOffset = "-4px";
    });
    wrap.addEventListener("dragleave", () => {
      wrap.style.outline = "";
    });
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      wrap.style.outline = "";
      if (!e.dataTransfer) return;
      let targetUrl = "";
      try {
        const raw = e.dataTransfer.getData("application/x-pylon-music");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.url === "string") targetUrl = parsed.url;
        }
      } catch (_) {}
      if (!targetUrl) {
        const txt = (e.dataTransfer.getData("text/plain") || "").trim();
        if (txt.startsWith("vfs://gdrive://") || txt.startsWith("vfs://alias://")) targetUrl = txt;
      }
      if (targetUrl) void controller.playFolder(targetUrl);
    });

    const onBeforeUnload = () => {
      if (tokenMode === 'android-drive' && token) {
        releaseUpcoming();
        // Android owns the active track. Closing this tab only detaches the controller.
        clearTimeout(androidTimer);
        token = null;
      } else if (tokenMode === 'android' && token) void dropToken();
      if (isMiniHost) {
        savePosition(!audio.paused);
        if (bc) bc.postMessage({ type: "host_closed", from: "host" });
      } else if (!remoteMode && current) {
        savePosition(!audio.paused);
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onBeforeUnload);

    const onStorage = (e) => {
      if (e.key === STORAGE && !remoteMode) loadState();
    };
    window.addEventListener("storage", onStorage);
    loadState();

    const controller = {
      showConnection,
      async playTracks(items, startIdx = 0) {
        const cleaned = (items || []).map(cleanTrack).filter(Boolean);
        if (!cleaned.length) {
          nowSub.textContent = "No playable audio tracks in this folder";
          return false;
        }
        if (remoteMode) {
          sendCmd({ type: "play_tracks", tracks: cleaned.slice(0, MAX_QUEUE), startIdx });
          return true;
        }
        queue = cleaned.slice(0, MAX_QUEUE);
        index = -1;
        saveState();
        renderQueue();
        await playIndex(Math.max(0, Math.min(startIdx, queue.length - 1)));
        broadcastState();
        return true;
      },
      scanFolder,
      async playFolder(vfsUrl) {
        if (!vfsUrl) return false;
        if (remoteMode) {
          sendCmd({ type: "play_folder", url: vfsUrl });
          return true;
        }
        nowTitle.textContent = vfsUrl.split("/").filter(Boolean).at(-1) || "Loading folder…";
        nowSub.textContent = "Scanning Google Drive folder…";
        broadcastState();
        const played=await scanFolder(vfsUrl,{excludeSourceAlternates:true});
        if(!played)nowSub.textContent=scanStatus.textContent;
        return played;
      },
    };
    window.MusicPlayerSidebar._active = controller;

    // BroadcastChannel host/remote sync
    if (bc) {
      bc.onmessage = async (ev) => {
        if (destroyed) return;
        const msg = ev.data || {};
        if (isMiniHost) {
          if (msg.from !== "remote") return;
          if (msg.type === "ping") broadcastState();
          else if (msg.type === "play_tracks") await controller.playTracks(msg.tracks, msg.startIdx || 0);
          else if (msg.type === "play_folder") await controller.playFolder(msg.url);
          else if (msg.type === "play_index") await playIndex(msg.index);
          else if (msg.type === "toggle") {
            if (!token && index >= 0) await playIndex(index, resumeAt);
            else if (audio.paused) audio.play().catch(() => {});
            else audio.pause();
            broadcastState();
          } else if (msg.type === "prev") advance(-1);
          else if (msg.type === "next") advance(1);
          else if (msg.type === "seek" && Number.isFinite(msg.time)) {
            try { audio.currentTime = msg.time; } catch (_) {}
            broadcastState();
          } else if (msg.type === "stop") {
            epoch++;
            await dropToken();
            nowSub.textContent = "Stopped";
            broadcastState();
          } else if (msg.type === "clear") {
            await dropToken();
            queue = [];
            index = -1;
            current = null;
            nowTitle.textContent = "No track playing";
            nowSub.textContent = "Queue cleared";
            saveState();
            renderQueue();
            broadcastState();
          } else if (msg.type === "remove" && Number.isInteger(msg.index)) {
            queue.splice(msg.index, 1);
            if (msg.index < index) index--;
            else if (msg.index === index) index = msg.index - 1;
            saveState();
            renderQueue();
            broadcastState();
          } else if (msg.type === "load_playlist" && msg.id) {
            plSel.value = msg.id;
            plPlay.click();
          }
        } else {
          if (msg.from !== "host") return;
          if (msg.type === "host_closed") {
            setRemoteMode(false);
            loadState();
          } else if (msg.type === "state") {
            setRemoteMode(true);
            remotePlaying = !!msg.playing;
            remoteTime = Number(msg.time || 0);
            remoteDuration = Number(msg.duration || 0);
            remoteToggle.textContent = remotePlaying ? "⏸" : "▶";
            remoteRange.value = remoteDuration > 0 ? String(Math.min(100, Math.round((remoteTime / remoteDuration) * 100))) : "0";
            remoteTimeLbl.textContent = fmtTime(remoteTime) + (remoteDuration > 0 ? " / " + fmtTime(remoteDuration) : "");
            if (msg.nowTitle) nowTitle.textContent = msg.nowTitle;
            if (msg.nowSub) nowSub.textContent = msg.nowSub;
            if (Array.isArray(msg.queue)) {
              queue = msg.queue;
              index = Number.isInteger(msg.index) ? msg.index : -1;
              current = msg.current || null;
              renderQueue();
            }
          }
        }
      };
      if (isMiniHost) {
        broadcastState();
        const auto = new URLSearchParams(window.location.search).get("autoplay") === "1" || shouldAutoResume;
        if (auto && index >= 0 && queue[index]) {
          void playIndex(index, resumeAt);
        }
      } else {
        sendCmd({ type: "ping" });
        setTimeout(() => {
          if (!destroyed && !remoteMode && shouldAutoResume && index >= 0 && queue[index]) {
            void playIndex(index, resumeAt);
          }
        }, 200);
      }
    } else if (shouldAutoResume && index >= 0 && queue[index]) {
      void playIndex(index, resumeAt);
    }

    reloadPlaylists().catch(e=>{nowSub.textContent=e.message;});

    return function dispose() {
      destroyed = true;
      connectionDialog?.abort();
      scanEpoch++;
      if (window.MusicPlayerSidebar._active === controller) window.MusicPlayerSidebar._active = null;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onBeforeUnload);
      if (bc) bc.close();
      void dropToken();
      host.replaceChildren();
    };
  }

  // Register with BOTH AppUIPanelApp (Sidebar Gallery) and AppUIShellSidebarRenderer
  const def = {
    id: TYPE,
    sidebarType: TYPE,
    label: "Music Player",
    icon: "♫",
    mountSidebar: (host) => mountMusicSidebar(host),
    mount: (host) => mountMusicSidebar(host),
  };
  if (window.AppUIPanelApp && typeof window.AppUIPanelApp.registerSidebarType === "function") {
    window.AppUIPanelApp.registerSidebarType(def);
  }
  if (window.AppUIShellSidebarRenderer && typeof window.AppUIShellSidebarRenderer.registerType === "function") {
    window.AppUIShellSidebarRenderer.registerType(TYPE, (_spec, container) => mountMusicSidebar(container));
  }
  window.MusicPlayerSidebar = {
    mount: mountMusicSidebar,
    type: TYPE,
    _active: null,
    showConnection:()=>window.MusicPlayerSidebar._active?.showConnection(),
    playFolder: (url) => window.MusicPlayerSidebar._active?.playFolder(url),
    scanFolder: (url,options) => window.MusicPlayerSidebar._active?.scanFolder(url,options),
    playTracks: (items, idx) => window.MusicPlayerSidebar._active?.playTracks(items, idx),
  };
})();
