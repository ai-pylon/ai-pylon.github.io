// Movie page helpers: windowed list (virtual scroll), lazy poster pipeline, LRU, debounce.
(function () {
  const U = (window.MVUtil = window.MVUtil || {});

  U.debounce = function (fn, ms) {
    let t = 0;
    const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    d.cancel = () => clearTimeout(t);
    return d;
  };

  U.LRU = class {
    constructor(max) { this.max = max; this.map = new Map(); }
    get(k) { if (!this.map.has(k)) return undefined; const v = this.map.get(k); this.map.delete(k); this.map.set(k, v); return v; }
    has(k) { return this.map.has(k); }
    set(k, v) { this.map.delete(k); this.map.set(k, v); while (this.map.size > this.max) this.map.delete(this.map.keys().next().value); }
    delete(k) { this.map.delete(k); }
  };

  // ── Windowed list: only rows near the viewport exist in the DOM ─────────────
  // opts: { count(), minCol (px, 0 = single column), gap, rowHeight(colWidth), render(idx, colWidth, rowH) -> Element,
  //         onNearEnd() }
  // Adapter keeps page geometry while the shared AppUI component owns windows and teardown.
  U.VList = class {
    constructor(scroller,opts){this.s=scroller;this.o=opts;this.inner=document.createElement('div');scroller.replaceChildren(this.inner);this.width=0;this.closed=false;this.frame=0;this.ro=new ResizeObserver(()=>{if(Math.abs(scroller.clientWidth-this.width)>2)this.schedule();});this.ro.observe(scroller);this.refresh(false);}
    schedule(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.refresh(false);});}
    refresh(reset){if(this.closed)return;this.vs?.destroy();const gap=this.o.gap??12,width=Math.max(120,this.s.clientWidth-2);this.width=this.s.clientWidth;const cols=this.o.minCol?Math.max(1,Math.floor((width+gap)/(this.o.minCol+gap))):1,colW=(width-gap*(cols-1))/cols,height=this.o.rowHeight(colW)+gap,count=this.o.count(),groups=[];for(let i=0;i<count;i+=cols)groups.push(Array.from({length:Math.min(cols,count-i)},(_,j)=>i+j));this.cols=cols;this.itemRowHeight=height;this.vs=AppUIVirtualScroll.create({container:this.s,content:this.inner,layout:'list',threshold:1,buffer:2,rowHeight:height,renderRow:indices=>{const row=document.createElement('div');row.style.cssText='display:grid;grid-template-columns:repeat('+cols+',minmax(0,1fr));gap:'+gap+'px;height:'+height+'px;padding-bottom:'+gap+'px;box-sizing:border-box';const fragment=document.createDocumentFragment();for(const i of indices){const el=this.o.render(i,colW,height-gap);el.style.minWidth='0';fragment.append(el);}row.append(fragment);return row;},onRender:(start,end)=>{if(end>=groups.length-2)queueMicrotask(()=>{if(!this.closed)this.o.onNearEnd?.();});}});if(reset)this.s.scrollTop=0;this.vs.setItems(groups);}
    scrollToIndex(index){this.s.scrollTop=Math.floor(Math.max(0,index)/(this.cols||1))*(this.itemRowHeight||0);this.draw();}
    draw(){this.vs?.refresh();}
    destroy(){this.closed=true;this.ro.disconnect();cancelAnimationFrame(this.frame);this.vs?.destroy();}
  };

  // ── Poster pipeline: local file → KB URL → provider lookup ──────────────────
  // Lazy (IntersectionObserver), batched 8 at a time. Reuse decoded Image nodes across virtual windows; local HTTP thumbnails also use the session-scoped worker cache.
  U.createPosters = function (post, API) {
    const queue=[],observed=new Set(),decoded=new Map(),loading=new WeakMap(),inflight=new Map();
    const MAX_IMAGES=128,MAX_IDLE_PIXELS=16_000_000;
    let pumping=false,closed=false,reconcilePending=false;
    const keyOf=el=>JSON.stringify([el.dataset.lp||'',el.dataset.url||'',el.dataset.sid||'',Number(el.dataset.w||240)]);
    function attach(el,img){el.querySelector(".mv-ph")?.remove();el.prepend(img);el.dataset.loaded="1";}
    function reuse(el){
      if(el.dataset.loaded)return true;
      const key=keyOf(el),img=decoded.get(key);
      if(!img||img.isConnected)return false;
      decoded.delete(key);decoded.set(key,img);attach(el,img);return true;
    }
    function reconcile(){
      reconcilePending=false;if(closed)return;
      for(const el of observed){
        if(!el.isConnected){io?.unobserve(el);observed.delete(el);}
        else if(reuse(el)){io?.unobserve(el);observed.delete(el);}
        else if(!io){observed.delete(el);queue.push(el);}
      }
      // Retain decoded images, not detached card/row trees. Visible images stay
      // reusable even when a high-resolution poster exceeds the idle budget.
      let pixels=0;
      for(const img of decoded.values())if(!img.isConnected){img.remove();pixels+=img.naturalWidth*img.naturalHeight;}
      for(const [key,img] of decoded){
        if(decoded.size<=MAX_IMAGES&&pixels<=MAX_IDLE_PIXELS)break;
        if(img.isConnected)continue;
        pixels-=img.naturalWidth*img.naturalHeight;decoded.delete(key);
      }
      if(queue.length)void pump();
    }
    function scheduleReconcile(){if(!closed&&!reconcilePending){reconcilePending=true;queueMicrotask(reconcile);}}
    function remember(el,img){const key=keyOf(el);decoded.delete(key);decoded.set(key,img);scheduleReconcile();}
    async function setupCache(){
      if(!('serviceWorker' in navigator))return;
      try{
        const session=await fetch('/apps/personal/movie/posters/session',{credentials:'same-origin',cache:'no-store'});if(!session.ok)return;const auth=await session.json();
        const registration=await navigator.serviceWorker.register('/apps/personal/movie/posters/worker.js',{scope:'/apps/personal/movie/'});
        let worker=registration.active||registration.waiting||registration.installing;if(!worker)return;
        if(worker.state!=='activated')await new Promise(resolve=>{worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve();});setTimeout(resolve,5000);});
        worker=registration.active||worker;
        const attest=()=>new Promise(resolve=>{const channel=new MessageChannel(),timer=setTimeout(resolve,2500);channel.port1.onmessage=()=>{clearTimeout(timer);channel.port1.close();resolve();};worker.postMessage({namespace:auth.namespace},[channel.port2]);});
        navigator.serviceWorker.addEventListener('controllerchange',()=>attest(),{once:true});await attest();

      }catch(_){}
    }
    const ready=Promise.race([setupCache(),new Promise(resolve=>setTimeout(resolve,2500))]);
    async function local(path,width){await ready;const url='/apps/personal/movie/posters/image?'+new URLSearchParams({path,thumb:'true',width:String(width)});return url;}

    function readImage(url){
      return new Promise(resolve=>{
        const img=new Image();img.alt="";img.decoding="async";
        const done=value=>{img.onload=null;img.onerror=null;resolve(value);};
        img.onload=()=>done(img);img.onerror=()=>done(null);img.src=url;
      });
    }
    async function showImg(el,url){
      if(closed)return false;
      const key=JSON.stringify([keyOf(el),url]);
      let request=inflight.get(key);
      if(!request){request=readImage(url).finally(()=>inflight.delete(key));inflight.set(key,request);}
      let img=await request;
      if(!img||closed)return false;
      if(el.dataset.loaded)return true;
      // Two simultaneously visible copies need separate DOM images; a recycled
      // card takes the original image without assigning its source again.
      if(img.isConnected&&img.parentElement!==el)img=await readImage(url);
      if(!img||closed)return false;
      if(el.isConnected||el.dataset.keep)attach(el,img);
      remember(el,img);return true;
    }

    function loadOne(el){
      if(closed)return Promise.resolve();
      if(loading.has(el))return loading.get(el);
      const request=loadPoster(el).finally(()=>loading.delete(el));loading.set(el,request);return request;
    }

    async function loadPoster(el) {
      if (closed || (!el.isConnected && !el.dataset.keep) || reuse(el)) return;
      const d = el.dataset, width = Number(d.w || 240);
      if (d.lp) { try { const u = await local(d.lp, width); if (u && await showImg(el, u)) return; } catch (_) {} }
      if (d.url && !/noimg/.test(d.url) && await showImg(el, d.url)) return;
      if(closed)return;
      if(d.sid&&/^tmdb:\d+/i.test(d.sid)&&!d.resolved){d.resolved='1';const fetch=document.createElement('button');fetch.type='button';fetch.textContent='Fetch poster';fetch.className='mv-btn sm';fetch.style.cssText='position:absolute;bottom:8px;left:8px;right:8px';fetch.onclick=async event=>{event.stopPropagation();fetch.disabled=true;try{const r=await AppUIApi.runJob('personal/movie','poster_resolve',{source_id:d.sid,confirm:true},{timeout:120,label:'Movie poster lookup'});if(r.url&&await showImg(el,r.url))fetch.remove();else fetch.textContent='Poster unavailable';}catch(_){fetch.textContent='Poster unavailable';}};el.append(fetch);}

    }

    async function pump() {
      if (pumping) return; pumping = true;
      try { while (queue.length) { const batch = queue.splice(0, 8); await Promise.allSettled(batch.map(loadOne)); } }
      finally { pumping = false; }
    }

    const io = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); observed.delete(e.target);queue.push(e.target); } if (queue.length) pump(); }, { rootMargin: "300px" })
      : null;

    return {
      observe(el) { if(closed)return;observed.add(el);io?.observe(el);scheduleReconcile(); },
      close(){closed=true;io?.disconnect();observed.clear();queue.length=0;decoded.clear();inflight.clear();},
      loadNow(el) { el.dataset.keep = "1"; return loadOne(el); },
    };
  };
})();
