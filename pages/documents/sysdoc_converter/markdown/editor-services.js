/* Markdown tool adapter; AppUI owns JSON requests, timeout and cancellation. */
window.SysDocEditorServices={create({getEditor}={}) {
  function aborted(){return new DOMException('Request cancelled','AbortError');}
  function waitForReload(signal){return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(aborted());return;}
    const cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(aborted());};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve();},2000);
    signal?.addEventListener('abort',cancel,{once:true});
  });}
  async function call(name,params={},attempt=0,signal){
    let options = {};
    if (attempt && typeof attempt === 'object') {
      options = attempt;
      signal = options.signal ?? signal;
      attempt = options.attempt ?? 0;
    }
    const url=(window.SysDocRuntime?.base||'')+'/api/'+name.replace(/\./g,'/');
    const result=await AppUI.services.api.post(url,params,{signal,timeout:options.timeout ?? (name==='sysdoc_converter.convert'?310000:120000)});
    if(signal?.aborted||result?.code==='cancelled')throw aborted();
    // Only retry when the gateway explicitly rejected the request during reload.
    if(result?.status===503&&result.response?.status==='loading'&&attempt<3){
      await waitForReload(signal);return call(name,params,{...options,attempt:attempt+1,signal});
    }
    if(result?.error||result?._error||result?.ok===false)throw new Error(result.error||result._error||'Request failed');
    const value=result&&typeof result==='object'&&'result' in result?result.result:result;
    if(value?.error||value?._error)throw new Error(value.error||value._error);
    return value;
  }
  function normalizePath(value, preferredExtension) {
    let path = String(value || '').trim().replace(/\\/g, '/');
    if (!path) throw new Error('Enter a file name or path.');
    const extension = preferredExtension || (binding(getEditor?.()?.getValue() || '').marp ? '.marp.md' : '.md');
    if (!/\.md$/i.test(path)) path += extension;
    return path;
  }
  function binding(text) {
    const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
    const value = key => {
      let raw = fm.match(new RegExp('^' + key + ':\\s*(.+)$', 'm'))?.[1]?.trim() || '';
      try { return JSON.parse(raw); } catch (_) { return raw.replace(/^'(.*)'$/, '$1').replace(/\s+#.*$/, ''); }
    };
    return {template: value('template'), output: value('output') || 'pptx', marp: value('marp') === true};
  }

  return {call,binding,normalizePath};
}};
