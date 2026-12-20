'use strict';
const rm = k => T('rm'+k);
const rmLocale = () => state.lang==='ar'?'ar-EG-u-nu-arab':'en';
const rmDate = t => new Intl.DateTimeFormat(rmLocale(),{dateStyle:'medium',timeStyle:'short'}).format(t);
const rmNumber = (n,digits=0) => new Intl.NumberFormat(rmLocale(),{maximumFractionDigits:digits}).format(n);
const rmPct = n => new Intl.NumberFormat(rmLocale(),{style:'percent',maximumFractionDigits:1}).format(n/100);
const rmStatus = (text,cl='muted')=>h('p',{class:cl,role:'status'},text);
const rmButton = (k,f,cls)=>twButton(rm(k),f,cls);
const rmError = r=>rmStatus(r?.error&&Object.hasOwn(I18N[state.lang],r.error)?T(r.error):rm('Unavailable'),'wr');
const rmIso = x=>h('bdi',{dir:'auto'}, x);
const rmSize = n => {
  const i=n>=1073741824?3:n>=1048576?2:n>=1024?1:0;
  const unit=(state.lang==='ar'?['بايت','كيبيبايت','ميبيبايت','غيبيبايت']:['B','KiB','MiB','GiB'])[i];
  return rmNumber(n/(1024**i),i?1:0)+' '+unit;
};
const rmDelta = (n,fmt) => n===0?fmt(0):state.lang==='ar'?(n>0?'زيادة ':'انخفاض ')+fmt(Math.abs(n)):(n>0?'+':'−')+fmt(Math.abs(n));
const rmSeconds = n=>n==null?rm('NotAvailable'):new Intl.NumberFormat(rmLocale(),{style:'unit',unit:'second',unitDisplay:'short',maximumFractionDigits:1}).format(n/1000);
const rmTable = (heads,rows,label) => h('div',{class:'rm-table-wrap'},h('table',{class:'rm-table','aria-label':label},h('thead',{},h('tr',{},heads.map(x=>h('th',{scope:'col'},x)))),h('tbody',{},rows.map(cells=>h('tr',{},cells.map((x,i)=>h(i?'td':'th',i?{}:{scope:'row'},x)))))));
function rmPicker(label, values, selected, changed, className='sec') {
  const control=h('select',{'aria-label':label},values.map(([value,text])=>h('option',{value},text)));
  control.value=String(selected??'');control.disabled=!values.length;
  control.addEventListener('change',()=>changed(control.value));
  return h('label',{class:'rm-field '+className},h('span',{class:'muted'},label),control);
}
function rmPlaceTabs(view,tabs) {
  const found=view.querySelector('.tw-head, h1 + .sub, h1');
  const heading=found?.tagName==='H1'&&found.nextElementSibling?.classList.contains('sub')?found.nextElementSibling:found;
  if(heading)heading.after(tabs);else view.prepend(tabs);
}
function rmAlternates(m, mainTitle, extraTitle, original, extra) {
  const tabs=h('div',{class:'row rm-tab-row'}), content=h('div',{});
  let active='base';
  const switchTo=id=>{
    active=id; tabs.replaceChildren(twTabs([['base',mainTitle],['extra',extraTitle]],x=>{if(x!==active)switchTo(x);},active));
    const view=h('section',{});content.replaceChildren(view);
    if(active==='base')void original(view);else void extra(view,()=>switchTo('base'));
    rmPlaceTabs(view,tabs);
  };
  m.append(content);switchTo('base');
}
function roadmapProblems(m) {rmAlternates(m,rm('Diagnostics'),rm('Reliability'),problemsPage,rmTimeline);}
function roadmapApps(m) {rmAlternates(m,T('appsTitle'),rm('Queue'),apps,rmQueuePane);}
async function roadmapDevice(m) {
  // Keep specifications immediately available; add the battery tab only when
  // Windows has identified a battery. Do not infer absence from a read error.
  const top=h('div',{class:'row rm-tab-row'}), content=h('div',{});m.append(content);
  let active='base', bat=null;
  const paintTabs=()=>top.replaceChildren(bat?.present?twTabs([['base',rm('Specs')],['battery',rm('Battery')]],x=>{if(x!==active)switchTo(x);},active):null);
  function switchTo(mode){
    active=mode;paintTabs();const view=h('section',{});content.replaceChildren(view);
    if(mode==='base')void devicePage(view);else rmBatteryPane(view,bat,r=>{if(r?.present)bat=r;});
    rmPlaceTabs(view,top);
  }
  switchTo('base');
  bat=await call('road:battery');if(!m.isConnected)return;
  if (bat?.error) top.append(rmStatus(rm('Battery')+': '+rm('Unavailable')));else paintTabs();
}
function rmTimeline(m) {
  twHead(m,T('grp_toolsG'),rm('Reliability'),rm('ReliabilityIntro'));
  const settings=h('div',{class:'row tw-between'}), body=h('div',{class:'tw-stack','aria-live':'polite'});
  m.append(settings,body);
  let days=7, gen=0;
  async function load(value){
    days=value;const token=++gen;
    settings.replaceChildren(h('span',{class:'muted'},rm('EventScope')),twTabs([[7,rm('Days7')],[30,rm('Days30')]],load,days));
    body.replaceChildren(loading());
    const r=await call('road:reliability',days);if(token!==gen||!m.isConnected)return;
    const monitor=rmButton('OpenReliability',async()=>{if(await call('road:openTool','reliability')!==true)toast(rm('Unavailable'));});
    const tags={crash:'EventApp',hang:'EventApp',restart:'EventSystem',blue:'EventSystem',update:'EventUpdate',install:'EventInstall'};
    const rows=(r?.items||[]).map(e=>twRow(rm(e.kind),h('div',{},rmDate(e.at),' · ',rmIso(e.source+' ('+e.id+')'),e.detail?h('details',{},h('summary',{},rm('EventDetails')),h('div',{class:'rm-event-detail',dir:'auto'},e.detail)):null),twBadge(rm(tags[e.kind]),['crash','blue'].includes(e.kind)?'bad':['hang','restart'].includes(e.kind)?'warning':e.kind==='install'?'good':'')));
    body.replaceChildren(r?.error?rmError(r):null,r?.partial?rmStatus(rm('Partial'),'wr'):null,r?.capped?rmStatus(rm('EventCapped')):null,rows.length?h('div',{class:'tw-items'},rows):!r?.error?rmStatus(rm('Empty')):null,twBar(rm('EventSequence'),rm('ReliabilityIntro'),monitor));
  }
  return load(days);
}
function rmProcessPanel(m) {
  const panel=h('section',{id:'rm-process-panel',class:'card tw-panel rm-process'}), details=h('div',{class:'tw-stack'}), lead=h('div',{class:'row tw-between'});
  m.append(panel);panel.append(lead,details);
  let open=false, paused=false, busy=false, timer=0, generation=0, r=null, order='cpu';
  const active=()=>open&&!paused&&document.visibilityState==='visible'&&panel.isConnected&&state.page==='dashboard';
  const stop=()=>{clearTimeout(timer);timer=0;generation++;};
  const schedule=()=>{clearTimeout(timer);if(active()&&!busy)timer=setTimeout(sample,5500);};
  function setOpen(on){open=on;paused=false;r=null;stop();draw();if(on)void sample();}
  async function sample(){
    if(!active()||busy)return;busy=true;const token=generation;
    try{
      const next=await call('road:processes');
      if(active()&&token===generation){r=next||{error:'rmUnavailable'};draw();}
    }catch{if(active()&&token===generation){r={error:'rmUnavailable'};draw();}}
    finally{busy=false;schedule();}
  }
  const visibility=()=>{
    if(!active()){stop();if(open&&!paused&&r){r=null;draw();}}
    else void sample();
  };
  let lastPanelFocus=null;
  function draw(){
    if(!panel.isConnected)return;
    lastPanelFocus=panel.contains(document.activeElement)?document.activeElement.dataset.focus:null;
    const focusBtn=(key,fn,id)=>{const b=rmButton(key,fn);b.dataset.focus=id;return b;};
    lead.replaceChildren(h('div',{},h('h2',{class:'rm-heading'},rm('Processes')),h('p',{class:'muted'},rm('ProcessHint'))),h('div',{class:'row'},
      open?focusBtn(paused?'ProcessResume':'ProcessPause',()=>{paused=!paused;stop();if(!paused){r=null;void sample();}draw();},'pause'):null,
      focusBtn(open?'ProcessClose':'ProcessOpen',()=>setOpen(!open),'toggle')));
    if(!open){details.replaceChildren();if(lastPanelFocus)lead.querySelector('[data-focus="toggle"]')?.focus();return;}
    const metricTabs=twTabs([['cpu',rm('ProcessCpu')],['mem',rm('ProcessMem')],['disk',rm('ProcessDisk')]],ord=>{order=ord;draw();},order);
    [...metricTabs.querySelectorAll('button')].forEach((b,i)=>{b.dataset.focus='metric-'+i;});
    const sorted=(r?.items||[]).slice().sort((a,b)=>(b[order]??-1)-(a[order]??-1)||a.name.localeCompare(b.name)).slice(0,8);
    const table=rmTable([rm('ProcessName'),rm('ProcessCpu'),rm('ProcessMem'),rm('ProcessDisk')],sorted.map(x=>[h('span',{},rmIso(x.name),h('span',{class:'rm-small muted'},' · ',rm('ProcessPid'),' ',rmNumber(x.pid))),x.cpu==null?rm('NotAvailable'):rmPct(x.cpu),x.mem==null?rm('NotAvailable'):rmSize(x.mem),rm('NotAvailable')]),rm('Processes'));
    const native=key=>async()=>{if(await call('road:openTool',key)!==true)toast(rm('Unavailable'));};
    details.replaceChildren(metricTabs,paused?rmStatus(rm('ProcessPaused')):null,(!r&&!paused&&order!=='disk')?rmStatus(rm('ProcessPending')):null,r?.error&&order!=='disk'?rmError(r):null,
      order==='disk'?rmStatus(rm('ProcessDiskNote')):sorted.length?table:(!r?.error&&r?rmStatus(rm('Empty')):null),r?.partial?rmStatus(rm('Partial'),'wr'):null,
      h('div',{class:'row'},focusBtn('ProcessTask',native('task'),'task'),focusBtn('ProcessResource',native('disk'),'disk')));
    if(lastPanelFocus)panel.querySelector(`[data-focus="${lastPanelFocus}"]`)?.focus({preventScroll:true});
  }
  document.addEventListener('visibilitychange',visibility);
  const ob=new MutationObserver(()=>{if(!panel.isConnected){stop();document.removeEventListener('visibilitychange',visibility);ob.disconnect();}});
  ob.observe(m,{childList:true});const pageOb=new MutationObserver(()=>{if(!m.contains(panel)||!panel.isConnected){stop();document.removeEventListener('visibilitychange',visibility);ob.disconnect();pageOb.disconnect();}});
  pageOb.observe($('#main'),{childList:true});
  draw();
}
async function rmBootPane(m) {
  const header=h('div',{class:'tw-stack'}), out=h('div',{class:'tw-stack','aria-live':'polite'});m.append(header,out);
  let a=null,b=null,r=null,busy=false;
  function draw(){
    reader.disabled=busy;
    const options=(r?.items||[]).map(x=>[x.at,rmDate(x.at)]);
    const first=r?.items?.find(x=>x.at===a),second=r?.items?.find(x=>x.at===b);
    const valid=first&&second&&first.at<second.at;
    header.replaceChildren(twBar(rm('BootHistory'),rm('BootIntro'),reader),options.length>1?h('div',{class:'row'},rmPicker(rm('BootEarlier'),options,a,x=>{a=+x;draw();}),rmPicker(rm('BootLater'),options,b,x=>{b=+x;draw();})):null);
    if(busy){out.replaceChildren(loading());return;}
    if(r?.error){out.replaceChildren(rmError(r));return;}
    out.replaceChildren(r?.partial?rmStatus(rm('Partial'),'wr'):null,
      valid?twMetrics([[rm('BootEarlier'),rmSeconds(first.total)],[rm('BootLater'),rmSeconds(second.total)],[rm('BootDiff'),rmDelta(second.total-first.total,rmSeconds)]]):rmStatus(options.length>1?rm('BootOrder'):rm('BootNeedTwo')),
      options.length?rmTable([rm('BootDate'),rm('BootMain'),rm('BootPost'),rm('BootTotal')],r.items.map(x=>[rmDate(x.at),rmSeconds(x.main),rmSeconds(x.post),rmSeconds(x.total)]),rm('BootHistory')):null,
      rmStatus(rm('BootNote')));
  }
  async function load(){if(busy)return;busy=true;draw();r=await call('road:boot');if(!m.isConnected)return;busy=false;b=r?.items?.[0]?.at??null;a=r?.items?.[1]?.at??null;draw();}
  const reader=twButton(T('refresh'),load);
  await load();
}
function rmBatteryPane(m,first,saved) {
  const pane=h('div',{class:'tw-stack','aria-live':'polite'});m.append(pane);let r=first,busy=false;
  twHead(pane,T('grp_toolsG'),rm('Battery'),rm('BatteryIntro'));
  const box=h('div',{class:'tw-stack'});pane.append(box);
  const refresh=twButton(T('refresh'), async()=>{ if(busy)return;busy=true;draw();r=await call('road:battery');saved(r);busy=false;if(m.isConnected)draw(); });
  const report=rmButton('BatteryReport',async()=>{if(report.disabled)return;report.disabled=true;if(await call('road:batteryReport')!==true)toast(rm('Unavailable'));report.disabled=false;});
  function draw(){
    refresh.disabled=busy;
    if (busy){box.replaceChildren(loading());return;}
    const cards=(r?.items||[]).map(d=>{
      const raw=n=>n==null?rm('NotAvailable'):d.unit==='mWh'?rmNumber(n/1000,1)+' '+rm('BatteryWh'):rmNumber(n)+' '+rm('BatteryRelative');
      const percent=d.ratio==null?rm('NotAvailable'):rmPct(d.ratio);
      return h('section',{class:'card tw-panel'},h('h3',{},d.label?rmIso(d.label):rm('BatteryDevice')+' '+rmNumber(d.number)),
        twMetrics([[rm('BatteryDesign'),raw(d.design)],[rm('BatteryFull'),raw(d.full)],[rm('BatteryRatio'),percent]]),
        d.ratio!=null?h('progress',{class:'rm-battery-progress',max:100,value:Math.min(100,d.ratio),'aria-label':rm('BatteryRatio'),'aria-valuetext':percent}):null,
        h('div',{class:'muted'},rm('BatteryCycles'),': ',d.cycles==null?rm('NotAvailable'):rmNumber(d.cycles)));
    });
    box.replaceChildren(twBar(rm('BatteryFull'),rm('BatteryChargeNote'),refresh,r?.present?report:null),
       r?.error?rmError(r):null,r?.partial?rmStatus(rm('Partial'),'wr'):null,cards.length?cards:!r?.error?rmStatus(rm('Unavailable')):null);
  }
  draw();
}
function rmSpacePane(m, root) {
  if(!root){m.replaceChildren(rmStatus(rm('SpacePick')));return;}
  const top=h('div',{class:'tw-stack'}), area=h('div',{class:'tw-stack','aria-live':'polite'}), adv=h('details',{class:'card tw-panel rm-space-advanced'},h('summary',{},tw('Advanced'))), manage=h('div',{class:'tw-stack'});
  adv.append(manage);m.replaceChildren(top,area,adv);
  let rows=[],current=null, first='', second='', type='a', busy=false, timer=0, extensionChoices=[];
  const decode=t=>t==='a'?null:t.slice(1);
  const save=rmButton('SpaceSave',async()=>{
    if(busy||!m.contains(top))return;
    busy=true;draw();area.replaceChildren(rmStatus(rm('SpaceScan')));let r;
    try{r=await call('road:space:save',root);}catch{r={error:'rmUnavailable'};}
    if(!m.contains(top))return;busy=false;
    if(!r?.item){draw();area.prepend(rmError(r));return;}
    toast(rm(r.item.partial?'SpaceSavedPartial':'SpaceSaved'));await load();
  },'');
  async function load(){
    const tick=++timer;busy=true;draw();const r=await call('road:space:list',root);if(tick!==timer||!m.contains(top))return;busy=false;
    if(!Array.isArray(r?.items)){draw();area.replaceChildren(rmError(r));return;}
    rows=r.items;const complete=rows.filter(x=>!x.partial);second=complete[0]?.id||'';first=complete[1]?.id||'';type='a';extensionChoices=[];await compare();
  }
  async function compare(){
    const tick=++timer;current=null;draw();
    if(!first||!second||busy)return;
    const args=[first,second,decode(type)];const r=await call('road:space:compare',...args);
    if(tick!==timer||!m.contains(top))return;
    current=r||{error:'rmUnavailable'};
    if(!current.error)extensionChoices=current.types||[];
    draw();
  }
  function draw(){
    const complete=rows.filter(x=>!x.partial);const options=complete.map(x=>[x.id,rmDate(x.at)]);
    const picksBusy=busy;
    const firstPicker=rmPicker(rm('SpaceFirst'),options,first,x=>{first=x;type='a';compare();});
    const secondPicker=rmPicker(rm('SpaceLater'),options,second,x=>{second=x;type='a';compare();});
    [firstPicker,secondPicker].forEach(n=>{n.querySelector('select').disabled=picksBusy||!options.length;});
    save.disabled=busy;
    top.replaceChildren(twBar(twPath(root),rm('SpaceIntro'),save),
      complete.length>1?h('div',{class:'row'},firstPicker,secondPicker):null);
    const ext=['a',...extensionChoices.map(x=>'e'+x)].map(x=>[x,x==='a'?rm('SpaceAll'):decode(x)===''?rm('SpaceNoExt'):'.'+decode(x)]);
    const exportBtn=rmButton('SpaceExport',async()=>{
      exportBtn.disabled=true;const z=await call('road:space:export',first,second,decode(type));
      if(z?.ok)toast(rm('SpaceExported'));else if(!z?.canceled)toast(T(z?.error||'rmExportFailed'));
      exportBtn.disabled=false;
    });
    if(busy||!current||current.error)exportBtn.disabled=true;
    manage.replaceChildren(h('div',{class:'row'},ext.length>1?rmPicker(rm('SpaceType'),ext,type,x=>{type=x;compare();}):null,exportBtn),
      h('b',{},rm('SpaceLocal')),rmStatus(rm('SpaceKeep')),
      ...rows.map(x=>twRow(rmDate(x.at),h('span',{},rmSize(x.total),x.partial?' · '+rm('Incomplete'):''),rmButton('SpaceDelete',async()=>{
        if(busy||!(await confirmBox(rm('SpaceDeleteAsk'),[rmDate(x.at)],T('rmSpaceDelete'),true)))return;
        busy=true;draw();const z=await call('road:space:drop',x.id);busy=false;if(!m.contains(top))return;
        if(z?.ok){toast(rm('SpaceDeleted'));await load();}else{draw();area.prepend(rmError(z));}
      }))));
    if(busy)return;
    const data=current;
    area.replaceChildren(!first||!second?rmStatus(rm('SpaceNeedTwo')):data?.error?rmError(data):!data?loading():[
      twMetrics([[rmDate(data.before.at),rmSize(data.old)],[rmDate(data.after.at),rmSize(data.current)],[rm('SpaceChange'),rmIso(rmDelta(data.delta,rmSize))]]),
      rmTable([rm('SpaceFolder'),rm('SpaceFirst'),rm('SpaceLater'),rm('SpaceChange')],data.items.slice(0,60).map(x=>[x.name?rmIso(x.name):rm('SpaceRootFiles'),rmSize(x.old),rmSize(x.current),rmIso(rmDelta(x.delta,rmSize))]),rm('Space')),
      data.items?.length>60?rmStatus(rm('SpaceMore')):null,rmStatus(rm('SpaceUnits'))]);
  }
  return load();
}
async function rmQueuePane(m,openInstalled) {
  twHead(m,T('grp_toolsG'),rm('Queue'),rm('QueueIntro'));
  const pane=h('div',{class:'tw-stack','aria-live':'polite'});m.append(pane);
  let selected=[], all=[], model=null, filter='', busy=true, notice=null;
  const search=h('input',{type:'search',placeholder:rm('QueueFind'),'aria-label':rm('QueueFind')});
  let pickList;
  search.addEventListener('input',()=>{filter=search.value;drawPicks();});
  function drawPicks(){
    if(!pickList)return;
    const term=filter.toLocaleLowerCase();
    const list=all.filter(x=>!x.uninstallAvailability&&!/^b\+ windows tweaks$/i.test(String(x.name).trim())&&(x.name+' '+x.publisher).toLocaleLowerCase().includes(term)).slice(0,90);
    pickList.replaceChildren(list.length?h('div',{class:'tw-items'},list.map(x=>{
      const check=h('input',{type:'checkbox',checked:selected.includes(x.id),'aria-label':x.name,onchange:e=>{
        if(e.target.checked){if(selected.length>=12){e.target.checked=false;toast(rm('QueueMax'));return;}selected.push(x.id);}
        else selected=selected.filter(id=>id!==x.id);
        paint();
      }});
      return h('label',{class:'tw-item'},check,h('div',{class:'tw-info'},h('b',{},rmIso(x.name)),h('span',{class:'muted'},rmIso([x.publisher,x.version].filter(Boolean).join(' · ')))));
    })):rmStatus(rm('Empty')));
  }
  async function run(action,...args){
    if(busy)return;busy=true;notice=null;paint();
    try {
      const r=await call('road:queue:'+action,...args);
      if(r?.error)notice=rmError(r);
      else if(Array.isArray(r?.items)){
        model=r;
        if(action==='verify'&&r.items.some(x=>x.status==='verify'))notice=rmStatus(rm('QueueStill'),'wr');
        if(action==='clear') {selected=[];all=await readAppsInventory();}
      }else notice=rmStatus(rm('Unavailable'),'wr');
    }catch{notice=rmStatus(rm('Unavailable'),'wr');}
    finally{busy=false;if(m.isConnected)paint();}
  }
  function moved(id,d){
    const i=selected.indexOf(id);if(i<0||i+d<0||i+d>=selected.length)return;
    [selected[i],selected[i+d]]=[selected[i+d],selected[i]];paint();
    const moveBtn=[...pane.querySelectorAll('button[data-queue-move]')].find(b=>b.dataset.queueMove===id+':'+d);
    (moveBtn?.disabled?pane.querySelector('button[data-queue-move]'):moveBtn)?.focus();
  }
  function paint(){
    const rows=model?.items||[], visibleBusy=busy||model?.busy;
    const maxNote=h('p',{class:'muted'},rm('QueueLocal'));
    if(!rows.length){
      const stage=rmButton('QueueStage',()=>run('start',selected.slice()),'');stage.disabled=visibleBusy||!selected.length||pendingUninstalls.size>0;
      const queuePreview=selected.map((id,i)=>{
        const x=Array.isArray(all)?all.find(a=>a.id===id):null;if(!x)return null;
        const up=rmButton('QueueUp',()=>moved(id,-1)),down=rmButton('QueueDown',()=>moved(id,1));
        up.disabled=i===0||busy;down.disabled=i>=selected.length-1||busy;
        up.dataset.queueMove=id+':-1';down.dataset.queueMove=id+':1';
        return twRow(rmNumber(i+1)+' · '+x.name,rmIso([x.publisher,x.version].filter(Boolean).join(' · ')),up,down);
      });
      pickList=h('div',{class:'rm-queue-choices'});search.disabled=visibleBusy;
      pane.replaceChildren(maxNote,notice,pendingUninstalls.size>0?rmStatus(rm('QueueBusy'),'wr'):null,
        visibleBusy&&(!Array.isArray(all)||!all.length)?loading():null,
        queuePreview.length?h('div',{class:'tw-items'},queuePreview):null,Array.isArray(all)?h('div',{class:'row'},search,rmStatus(rm('QueueMax'))):rmStatus(rm('Unavailable'),'wr'),
        Array.isArray(all)?pickList:null,twBar(rm('Queue'),rm('QueueIntro'),stage));
      if(Array.isArray(all))drawPicks();return;
    }
    const running=rows.find(x=>x.status==='running'), awaiting=rows.find(x=>x.status==='verify'), next=rows.find(x=>x.status==='ready');
    const halted=rows.some(x=>['failed','changed','unsupported'].includes(x.status));
    const open=next&&rmButton('QueueOpen',()=>run('advance',next.id),'');
    const refresh=rmButton('QueueRead',()=>run('read'));
    const verify=awaiting&&rmButton('QueueVerify',()=>run('verify',awaiting.id),'');
    const stop=!model?.stopped&&rmButton('QueueStop',()=>run('stop'));
    const clear=(!awaiting||model?.stopped)&&!running&&(model?.stopped||halted||!next)&&rmButton('QueueClear',()=>run('clear'));
    if(open)open.disabled=visibleBusy||!!running||!!awaiting||!!halted||!!model?.stopped||pendingUninstalls.size>0;
    [refresh,verify,stop,clear].filter(Boolean).forEach(x=>{x.disabled=visibleBusy;});
    const list=rows.map((x,i)=>twRow(h('span',{},rmNumber(i+1),' · ',rmIso(x.name)),rmIso([x.publisher,x.version].filter(Boolean).join(' · ')),
      twBadge(rm(x.status==='ready'&&(x.id!==next?.id||model?.stopped||halted)?'QueueQueued':'Queue_'+x.status),x.status==='removed'?'good':['failed','changed','unsupported','verify'].includes(x.status)?'warning':''),
      x.status==='removed'?rmButton('QueueLeftovers',()=>{openInstalled();void leftOffer(appKey(x),x.name);}):null));
    pane.replaceChildren(maxNote,notice,model?.stopped?rmStatus(rm('QueueStopNote'),'wr'):null,h('div',{class:'tw-items'},list),
      twBar(running?rm('QueueNoClose'):awaiting?rm('Queue_verify'):next?rmIso(next.name):rm('Queue'),rm('QueueIntro'),
        running?refresh:awaiting?verify:!halted&&!model?.stopped?open:null,stop,clear));
  }
  paint();
  [model,all]=await Promise.all([call('road:queue:read'),readAppsInventory()]).catch(()=>[null,null]);
  if(!m.isConnected)return;busy=false;paint();
}
