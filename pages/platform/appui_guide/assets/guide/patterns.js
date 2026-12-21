import { api, btn, el, esc, load } from "./state.js";

// Architecture text stays in its canonical, automatically discovered AppUI doc.
export function renderPatterns(host) {
  host.replaceChildren();
  const wrap=el('div',{class:'g-wrap','data-guide-patterns':''});
  wrap.append(el('h2',null,'Layouts &amp; patterns'),el('p',null,'Shared presentation, app adapters and service ownership.'));
  const demo=el('section',{class:'g-card'});
  demo.append(el('h3',null,'One workflow, two catalog adapters'),el('p',null,'Fixture example: no provider requests, downloads or background jobs are submitted. Choose an adapter and open the actual shared pipeline controls.'));
  const select=el('select',{'aria-label':'Example catalog adapter',class:'g-filter'});
  for(const name of ['AMovie','AVideo'])select.append(el('option',{value:name.toLowerCase()},name));
  const output=el('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere','aria-live':'polite'});
  let destroyed=false,overlay=null;
  const open=btn('Open shared pipeline',async()=>{
    try {
      await load('mediaWorkflow');if(destroyed)return;
      const movie=select.value==='amovie';
      const options={appId:movie?'personal/library/amovie':'personal/library/avideo',label:movie?'AMovie':'AVideo',
        torrentSources:(movie?['yts','1moreseed']:['sukebei','javplace']).map(id=>({id,label:id})),
        tell(message){if(!destroyed)output.textContent=message;},
        async api(op,args){
          if(op==='auto_pipeline_status')return {ok:true,job:null};
          if(op==='auto_pipeline_start'){if(!destroyed)output.textContent='Fixture payload (not submitted):\n'+JSON.stringify({app:options.appId,op,args},null,2);return {ok:true,job_id:'fixture-only'};}
          throw Error('Unsupported fixture operation');
        },onStarted(jobId,payload){if(!destroyed)output.textContent='Fixture payload (not submitted):\n'+JSON.stringify({app:options.appId,op:'auto_pipeline_start',args:payload},null,2)+'\nNo job was created.';}
      };
      overlay=AppUI.features.MediaWorkflow.openAutoPipeline(options);
    }catch(error){if(!destroyed)output.textContent=error.message;}
  });
  demo.append(select,open,output);wrap.append(demo);
  const article=el('article',{class:'g-card g-doc-md',style:'margin-top:12px','data-pattern-document':''},'Loading architecture...');wrap.append(article);host.append(wrap);
  api('docs',{path:'framework/appui/APP_PATTERNS.md'}).then(result=>{
    if(destroyed)return;
    if(!result?.ok)throw Error(result?._error||'Architecture document unavailable');
    article.innerHTML=AppUICore.renderMarkdown(result.text||'');
  }).catch(error=>{if(!destroyed)article.textContent=error.message;});
  return {destroy(){destroyed=true;if(overlay)AppUIDialog.close(overlay);}};
}
