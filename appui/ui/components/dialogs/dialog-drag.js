/* Private draggable title-bar ownership for shared dialogs. */
var _AppUIDialogDrag = window._AppUIDialogDrag || {
  bind({overlay, box, titleBar, opts = {}}) {
    let sx = 0, sy = 0, ox = 0, oy = 0, placed = false;
    const drag = window.AppUIPointerGesture.bind(titleBar, {
      cursor: 'move',
      shouldStart: event => overlay.isConnected && !event.target?.closest?.('button'),
      onStart(event) {
        const rect = box.getBoundingClientRect();
        if (!placed) {
          // Pin the current rect before moving out of the centering flex layout.
          overlay.style.display = 'block';
          box.style.position = 'fixed';
          box.style.left = rect.left + 'px';
          box.style.top = rect.top + 'px';
          box.style.margin = '0';
          placed = true;
        }
        sx = event.clientX; sy = event.clientY; ox = rect.left; oy = rect.top;
      },
      onMove(event) {
        const width = box.offsetWidth;
        const left = Math.max(8 - width + 60, Math.min(ox + event.clientX - sx, window.innerWidth - 60));
        const top = Math.max(0, Math.min(oy + event.clientY - sy, window.innerHeight - 40));
        box.style.left = left + 'px';
        box.style.top = top + 'px';
      },
    });
    if (opts.resizable === false || opts.fixedSize === true) return drag;

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'ui-dialog-resize';
    handle.setAttribute('aria-label', 'Resize dialog');
    handle.title = 'Drag to resize. Arrow keys resize; Shift resizes faster.';
    handle.textContent = '\u25e2';
    handle.style.cssText = 'position:absolute;right:2px;bottom:2px;width:20px;height:20px;padding:0;border:0;background:transparent;color:var(--text-muted);cursor:nwse-resize;line-height:20px;';
    box.append(handle);
    let start;
    function pin() {
      const rect = box.getBoundingClientRect();
      overlay.style.display = 'block';
      Object.assign(box.style, {position:'fixed',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',margin:'0'});
      placed = true;
      return rect;
    }
    function resize(width, height) {
      const rect = box.getBoundingClientRect();
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - 72));
      const top = Math.max(12, Math.min(rect.top, window.innerHeight - 72));
      const maxWidth = Math.max(0, window.innerWidth - left - 12);
      const maxHeight = Math.max(0, window.innerHeight - top - 12);
      Object.assign(box.style, {left:left+'px',top:top+'px',
        width:Math.min(maxWidth,Math.max(Math.min(280,maxWidth),width))+'px',
        height:Math.min(maxHeight,Math.max(Math.min(180,maxHeight),height))+'px'});
    }
    const gesture = window.AppUIPointerGesture.bind(handle, {
      cursor:'nwse-resize',
      shouldStart:() => overlay.isConnected && !overlay.hasAttribute('inert'),
      onStart(event) {const rect=pin();start={x:event.clientX,y:event.clientY,width:rect.width,height:rect.height};},
      onMove(event) {resize(start.width+event.clientX-start.x,start.height+event.clientY-start.y);}
    });
    function key(event) {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();event.stopPropagation();
      const rect=pin(),step=event.shiftKey?40:10;
      resize(rect.width+(event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0),rect.height+(event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0));
    }
    function viewport() {if(placed){const rect=box.getBoundingClientRect();resize(rect.width,rect.height);}}
    handle.addEventListener('keydown',key);
    window.addEventListener('resize',viewport);
    return {destroy(){drag.destroy();gesture.destroy();handle.removeEventListener('keydown',key);window.removeEventListener('resize',viewport);handle.remove();}};
  }
};
