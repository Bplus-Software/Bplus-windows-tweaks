'use strict';
function missingDrivers(m){
 twHead(m,T('grp_toolsG'),T('nav_drivers'),T('drLead'));
 const box=h('div',{class:'tw-stack'});m.append(box);
 let busy='',scan=null,selected=null,error=null,result=null;
 async function doScan(){
  if(busy)return;busy='scan';error=result=selected=scan=null;draw();
  try{const r=await call('drivers:scan');if(Array.isArray(r?.items))scan=r;else error=r?.error||'drReadFailed';}catch{error='drReadFailed';}
  finally{busy='';draw();}
 }
 async function install(){
  if(busy||!selected)return;busy='install';error=result=null;draw();
  try{const r=await call('drivers:install',selected);
   if(r?.canceled)return;
   if(r?.error){error=r.error;if(!['needsAdmin','twBusy'].includes(r.error))scan=selected=null;return;}
   if(typeof r?.ok!=='boolean')error='drOutcomeUnknown';else result=r;
   scan=selected=null;
  }catch{error='drOutcomeUnknown';scan=selected=null;}
  finally{busy='';draw();}
 }
 function draw(){
   const start=twButton(T('drScan'),doScan,'');start.disabled=!!busy;
   const review=twButton(T('drReview'),install,'');review.disabled=!!busy||!selected;
   const rows=scan?.items.map(x=>{
    const row=twRow(x.name,h('div',{},T('drFound'),x.title?h('div',{class:'muted'},[x.title,x.vendor].filter(Boolean).join(' · ')):null),twBadge(T(x.state==='ready'?'drMatch':x.state==='terms'?'drTerms':scan.sourceOk?'drNoMatch':'drUnchecked'),x.state==='ready'?'good':''));
    if(x.token){const check=h('input',{type:'checkbox',checked:selected===x.token,'aria-label':x.name,disabled:!!busy,onchange:e=>{selected=e.target.checked?x.token:null;draw();[...box.querySelectorAll('input')].find(el=>el.getAttribute('aria-label')===x.name)?.focus();}});row.prepend(check);}
    return row;
   });
   const status=busy?h('p',{role:'status'},T(busy==='scan'?'drScanNote':'drWorking')):null;
   const restart=result?.reboot?twCallout(T('drReboot'),'',true):null;
   const summary=result?twCallout(T(!result.ok?'drInstallFailed':result.code===0?'drInstalled':'drUnknownDevice'),'',!result.ok||result.code!==0):null;
   const fallback=scan?.items.some(x=>x.state!=='ready')?twBar(T('drFallback'),'',twButton(T('drWindows'),()=>call('drivers:windows'))):null;
   box.replaceChildren(twBar(T('nav_drivers'),T('drNotice'),start),status,error?twError({error}):null,summary,restart,
     scan?.sourceOk===false?twCallout(T('drSourceUnavailable'),'',true):null,
     rows?.length?h('div',{class:'tw-items'},rows):scan?h('p',{role:'status'},T('drNone')):null,
     rows?.length&&scan.items.some(x=>x.token)?twBar(T('drOne'),'',review):null,fallback);
 }
 draw();
}
