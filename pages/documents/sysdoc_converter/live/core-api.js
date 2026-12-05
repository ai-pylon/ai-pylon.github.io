// AppUI owns request timeouts and cancellation; the editor retains its endpoint contract.
SDE.callTool = async function(name, params = {}, options = {}) {
  const url=(window.SysDocRuntime?.base||'')+'/api/'+name.replace(/\./g,'/');
  const timeout=name==='sysdoc_converter.convert'?310000:name==='editor.preview'?90000:35000;
  const result=await AppUI.services.api.post(url,params,{timeout,signal:options.signal});
  return result?._error?{...result,error:result.error||result._error}:result;
};

// Native PPTX load: the editable runs + the render model in ONE locked server call (editor.pptx_state). The page keeps
// the last model per session + version and sends if_version, so an unchanged model is not shipped again.
// -> [runsResult, modelResult] (the shape the two separate calls used to give).
SDE.pptxState = async function(sessionId, options = {}) {
  const held = SDE._pptxModelHeld?.sessionId === sessionId ? SDE._pptxModelHeld : null;
  const r = await SDE.callTool('editor.pptx_state',
    {session_id: sessionId, ...(held ? {if_version: held.model.version} : {})}, options);
  if (!r?.ok) return [r, null];
  let model = r.model;
  if (model?.unchanged && held) model = held.model;
  else if (model?.ok && model.version) SDE._pptxModelHeld = {sessionId, model};
  return [{ok: true, slides: r.slides}, model];
};
