'use strict';
const fs=require('node:fs'),P=require('node:path'),{randomUUID}=require('node:crypto'),win=require('./win'),legacy=require('./optimize');
const explorer='Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', cdm='Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';
const reg=(id,key,name,n,type='DWord',hive='CurrentUser')=>({id,key,name,kind:'reg',value:{type,data:n},hive});
const power=(id,guid)=>({id,kind:'power',value:{type:'Power',data:guid}});
const svc=(id)=>({id,kind:'service',value:{type:'Service',data:'4'}});
const presets={
  power_high:[power('power',legacy.HIGH)], power_balanced_battery:[power('power','381b4222-f694-41f0-9685-ff5bb260df2e')],
  visual_fx:[reg('visual',explorer.replace(/Advanced$/,'VisualEffects'),'VisualFXSetting','2'),reg('minAnimation','Control Panel\\Desktop\\WindowMetrics','MinAnimate','0','String'),reg('taskAnimations',explorer,'TaskbarAnimations','0')],
  game_dvr:[reg('gameRecording','System\\GameConfigStore','GameDVR_Enabled','0'),reg('appCapture','Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR','AppCaptureEnabled','0')],
  ads_tips:[...['SubscribedContent-338388Enabled','SubscribedContent-338389Enabled','SubscribedContent-310093Enabled','SubscribedContent-353694Enabled','SubscribedContent-353696Enabled','SystemPaneSuggestionsEnabled','SoftLandingEnabled','RotatingLockScreenOverlayEnabled','SilentInstalledAppsEnabled'].map(name=>reg(name,cdm,name,'0')),reg('syncAds',explorer,'ShowSyncProviderNotifications','0')],
  bg_apps:[reg('backgroundApps','Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications','GlobalUserDisabled','1')],
  telemetry:[svc('DiagTrack'),svc('dmwappushservice')],sysmain:[svc('SysMain')],indexing:[svc('WSearch')],hibernate:[{kind:'hibernate',id:'hibernation',value:{type:'Hibernate',data:'0'}}]
};
const custom={ extensions:{...reg('extensions',explorer,'HideFileExt','0'),values:['0','1']},hidden:{...reg('hidden',explorer,'Hidden','1'),values:['1','2']},launch:{...reg('launch',explorer,'LaunchTo','1'),values:['1','2']},transparency:{...reg('transparency','Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','EnableTransparency','1'),values:['0','1']} };
const protectedFiles=reg('protected',explorer,'ShowSuperHidden','0');
const q=x=>"'"+String(x).replace(/'/g,"''")+"'";
const exact=(a,b)=>!!a&&!!b&&a.type===b.type&&a.data===b.data;
const unknown={type:'Unknown',data:''},absent={type:'Absent',data:''};
async function nativeRead(items){
  const pack=Buffer.from(JSON.stringify(items),'utf8').toString('base64');
  const r=await win.psJson(`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $items=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${pack}'))); $out=@(foreach($x in @($items)) { try { $h=if($x.hive -eq 'LocalMachine'){[Microsoft.Win32.Registry]::LocalMachine}else{[Microsoft.Win32.Registry]::CurrentUser}; $k=$h.OpenSubKey([string]$x.key); if($null -eq $k){ [pscustomobject]@{type='Absent';data=''};continue }; try { if ($k.GetValueNames() -notcontains [string]$x.name){[pscustomobject]@{type='Absent';data=''};continue}; $type=[string]$k.GetValueKind([string]$x.name); $v=$k.GetValue([string]$x.name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); [pscustomobject]@{type=$type;data=[string]$v} } finally {$k.Close()} } catch {[pscustomobject]@{type='Unknown';data=''}} }); [pscustomobject]@{items=$out}`,{timeout:5500});
  return (r?.items?.length===items.length?r.items:items.map(()=>unknown)).map((v,i)=>v&&typeof v.data==='string'&&v.data.length<=500&&[items[i].value.type,'Absent'].includes(v.type)?v:unknown);
}
async function read(items){
  const rs=items.filter(x=>x.kind==='reg'||x.kind==='service'||x.kind==='hibernate');
  const regItems=rs.map(x=>x.kind==='reg'?x:x.kind==='service'?reg(x.id,'SYSTEM\\CurrentControlSet\\Services\\'+x.id,'Start','4','DWord','LocalMachine'):reg(x.id,'SYSTEM\\CurrentControlSet\\Control\\Power','HibernateEnabled','0','DWord','LocalMachine'));
  const r=regItems.length?await nativeRead(regItems):[];
  let n=0;const p=items.some(x=>x.kind==='power')?await legacy.activeScheme():null;
  return items.map(x=>{if(x.kind==='power')return p?{type:'Power',data:p}:unknown;const v=r[n++]||unknown;
    if(x.kind==='service')return v.type==='DWord'&&/^[234]$/.test(v.data)?{type:'Service',data:v.data}:unknown;
    if(x.kind==='hibernate')return v.type==='DWord'&&/^[01]$/.test(v.data)?{type:'Hibernate',data:v.data}:unknown;
    return v;});
}
async function write(x,v){
  if(x.kind==='reg'){
    const k=(x.hive==='LocalMachine'?'HKLM':'HKCU')+'\\'+x.key;
    if(v.type==='Absent')return win.regDelete(k,x.name);
    if(v.type!==x.value.type)return false;
    return win.regSet(k,x.name,v.type==='DWord'?'REG_DWORD':'REG_SZ',v.data);
  }
  if(x.kind==='power'&&v.type==='Power'&&/^[0-9a-f-]{36}$/i.test(v.data))return (await win.run('powercfg.exe',['/setactive',v.data])).ok;
  if(x.kind==='service'&&v.type==='Service'&&/^[234]$/.test(v.data))return (await win.run('sc.exe',['config',x.id,'start=',({2:'auto',3:'demand',4:'disabled'})[v.data]])).ok;
  if(x.kind==='hibernate'&&v.type==='Hibernate'&&/^[01]$/.test(v.data))return (await win.run('powercfg.exe',['/hibernate',v.data==='1'?'on':'off'])).ok;
  return false;
}
const isSafe=(x,v)=>v.type!=='Unknown'&&(x.kind==='reg'||v.type===x.value.type);
const serial=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const defs=()=>Object.fromEntries([...Object.entries(presets),...Object.entries(custom).map(([k,v])=>['custom:'+k,[v]])]);
function store(dir){
  const file=P.join(dir,'verified-settings-v1.json');
  const value=v=>v&&['DWord','String','Absent','Power','Service','Hibernate','Unknown'].includes(v.type)&&typeof v.data==='string'&&v.data.length<=500;
  const valid=x=>x&&typeof x.uid==='string'&&typeof x.tweak==='string'&&Number.isFinite(x.at)&&Array.isArray(x.steps)&&x.steps.length<=16&&x.steps.every(s=>s&&typeof s.key==='string'&&typeof s.status==='string'&&value(s.old)&&value(s.target));
  const load=()=>{try{if(fs.statSync(file).size>6000000)return null;const data=JSON.parse(fs.readFileSync(file,'utf8'));return Array.isArray(data)&&data.length<=500&&data.every(valid)?data:null;}catch(e){return e.code==='ENOENT'?[]:null;}};
  const save=data=>{const stage=file+'.'+randomUUID()+'.tmp';try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(stage,JSON.stringify(data),{flag:'wx'});fs.renameSync(stage,file);return true;}catch{return false;}finally{try{fs.rmSync(stage,{force:true});}catch{}}};
  return {load,save};
}
function create({dir,readNow=read,writeNow=write,admin=win.isAdmin,writeConfirm=async()=>false,canUse=()=>win.isWin,journal}={}){
 const io=journal||store(dir);let busy=false,offer=null;
 const catalog=defs();
 const readOnly=id=>['telemetry','sysmain','indexing','hibernate'].includes(id);
 const sameField=(a,b)=>a&&b&&a.kind===b.kind&&(a.kind==='reg'?a.hive===b.hive&&a.key===b.key&&a.name===b.name:a.id===b.id);
 const historic=(entries,id)=>entries.find(x=>x.tweak===id&&x.steps.some(s=>['changed','pending','unverified'].includes(s.status)&&!s.restored));
 const rows=async (id,values=null)=>{
   let specs=catalog[id];if(!specs)return [];
   if(id.startsWith('custom:')&&values)specs=specs.map((s,i)=>({...s,value:{...s.value,data:values[i]}}));
   const vals=await readNow(specs);return specs.map((spec,i)=>({spec,old:vals[i]||unknown,target:spec.value}));
 };
 async function list(){
   if(!canUse())return {error:'vdUnavailable'};const saved=io.load();if(!saved)return {error:'vdStorage'};
   const request=Object.entries(presets).flatMap(([id,specs])=>specs.map(s=>({id,s}))), values=await readNow(request.map(x=>x.s));
   const result=legacy.tweaks.map(t=>{const specs=request.map((x,i)=>x.id===t.id?{s:x.s,v:values[i]||unknown}:null).filter(Boolean); const hit=specs.filter(({s,v})=>exact(v,s.value)).length;
    const had=historic(saved,t.id);const state=specs.some(({s,v})=>!isSafe(s,v))?'unknown':hit===specs.length?(had?'applied':'already'):had?'external':hit?'partial':'available';return {id:t.id,admin:!!t.admin,ssdOnly:!!t.ssdOnly,hidden:!!t.hidden,presets:t.presets,state,readOnly:readOnly(t.id)};});
   return {items:result,history:saved.map(({uid,tweak,at,steps})=>({uid,tweak,at,steps:steps.map(({key,status,undo,restored,old,target})=>({key,status,undo,restored,old,target}))}))};
 }
 async function preview(id,input=null){
   if(!canUse()||busy||!Object.hasOwn(catalog,id))return {error:'vdUnavailable'};
   if(!io.load())return {error:'vdStorage'};
   const c=id.startsWith('custom:')?custom[id.slice(7)]:null;
   if(c&&!c.values.includes(input))return {error:'vdUnavailable'};
   if(id==='custom:hidden'&&input==='1'){
     const [prot]=await readNow([protectedFiles]);
     if(!prot||prot.type==='Unknown'||(prot.type!=='Absent'&&prot.data!=='0'))return {error:'vdProtected'};
   }
   const existing=await rows(id,c?[input]:null);
   const needsAdmin=!!legacy.tweaks.find(t=>t.id===id)?.admin;
   const can=!readOnly(id)&&existing.every(x=>isSafe(x.spec,x.old))&&existing.some(x=>!exact(x.old,x.target))&&(!needsAdmin||await admin());
   offer={token:randomUUID(),id,input,existing,expiry:Date.now()+120000,needsAdmin};
   return {token:offer.token,can,rows:existing.map(x=>({key:x.spec.id,before:x.old,after:x.target})),needsAdmin,readOnly:readOnly(id)};
 }
 async function apply(token){
   if(!canUse()||busy||!offer||readOnly(offer.id)||token!==offer.token||offer.expiry<Date.now())return {error:'vdStale'};
   const p=offer;offer=null;busy=true;
   try{
     let data=io.load();if(!data||data.length>=500)return {error:'vdStorage'};
     if(p.needsAdmin&&!await admin())return {error:'needsAdmin'};
     const same=async()=>serial(p.existing,await rows(p.id,p.id.startsWith('custom:')?[p.input]:null));
     const hiddenSafe=async()=>{if(p.id!=='custom:hidden'||p.input!=='1')return true;const [v]=await readNow([protectedFiles]);return v?.type==='Absent'||v?.type==='DWord'&&v.data==='0';};
     if(!p.existing.every(x=>isSafe(x.spec,x.old))||!await same()||!await hiddenSafe())return {error:'vdStale'};
     if(!await writeConfirm('apply',p.id,p.existing.filter(x=>!exact(x.old,x.target)).length)){offer=p;return {canceled:true};}
     if(!await same()||!await hiddenSafe())return {error:'vdStale'};
     const entry={uid:randomUUID(),tweak:p.id,at:Date.now(),steps:p.existing.map(({spec,old,target})=>({key:spec.id,old,target,status:exact(old,target)?'skipped':'pending'}))};
     data=[entry,...data];if(!io.save(data))return {error:'vdStorage'};
     for(let i=0;i<p.existing.length;i++){
       const {spec,old,target}=p.existing[i],out=entry.steps[i];if(out.status==='skipped')continue;
       if(!exact((await readNow([spec]))[0],old)){out.status='stale';if(!io.save(data))return {error:'vdStorage'};continue;}
       await writeNow(spec,target).catch(()=>false);
       const actual=(await readNow([spec]))[0]||unknown;
       out.status=exact(actual,target)?'changed':actual.type==='Unknown'?'unverified':exact(actual,old)?'failed':'unverified';
       if(!io.save(data))return {error:'vdStorage'};
     }
     return {entry:{uid:entry.uid,steps:entry.steps.map(({key,status})=>({key,status}))}};
   }finally{busy=false;}
 }
 async function undo(uid){
   if(!canUse()||busy)return {error:'vdUnavailable'};busy=true;
   try{
    const data=io.load();if(!data)return {error:'vdStorage'};
    const entry=data.find(x=>x.uid===uid),specs=entry&&catalog[entry.tweak];if(!entry||!specs)return {error:'vdStale'};
    const actionable=entry.steps.filter(s=>!s.restored&&['changed','pending','unverified'].includes(s.status));if(!actionable.length)return {error:'vdStale'};
    if(legacy.tweaks.find(t=>t.id===entry.tweak)?.admin&&!await admin())return {error:'needsAdmin'};
    if(!await writeConfirm('undo',entry.tweak,actionable.length))return {canceled:true};
    for(const step of [...actionable].reverse()){
      const spec=specs.find(x=>x.id===step.key);
      if(data.slice(0,data.indexOf(entry)).some(x=>x.steps.some(y=>!y.restored&&['changed','pending','unverified'].includes(y.status)&&sameField(spec,catalog[x.tweak]?.find(z=>z.id===y.key))))){step.undo='external';if(!io.save(data))return {error:'vdStorage'};continue;}
      if(!spec||!isSafe(spec,step.old)||!isSafe(spec,step.target)){step.undo='unverified';continue;}
      const now=(await readNow([spec]))[0]||unknown;
      if(exact(now,step.old)){step.restored=true;step.undo='already';}
      else if(!exact(now,step.target)){step.undo=now.type==='Unknown'?'unverified':'external';}
      else {await writeNow(spec,step.old).catch(()=>false);const after=(await readNow([spec]))[0];step.restored=exact(after,step.old);step.undo=step.restored?'restored':'unverified';}
      if(!io.save(data))return {error:'vdStorage'};
    }
    return {result:entry.steps.map(({key,status,undo,restored})=>({key,status,undo,restored}))};
   }finally{busy=false;}
 }
 async function customState(){if(!canUse())return {error:'vdUnavailable'};const vals=await readNow(Object.values(custom));return {items:Object.keys(custom).map((id,i)=>({id,value:vals[i]?.data||null,type:vals[i]?.type||'Unknown',options:custom[id].values}))};}
 return {list,preview,apply,undo,customState};
}
module.exports={create,presets,custom,exact};
