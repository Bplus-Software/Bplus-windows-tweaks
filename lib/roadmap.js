'use strict';
const win = require('./win');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const DAY = 86400000;
const num = (v, max = Number.MAX_SAFE_INTEGER) => {
  if (typeof v !== 'number' && !(typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v))) return null;
  const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};
const clean = (v, n = 160) => typeof v === 'string' ? v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n) : '';
const time = (s) => typeof s === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(s) ? (Number.isFinite(Date.parse(s)) ? Date.parse(s) : null) : null;
const prelude = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ";
const eventGroups = [
  ['crash','Application','Application Error',1000], ['hang','Application','Application Hang',1002],
  ['restart','System','Microsoft-Windows-Kernel-Power',41], ['blue','System','Microsoft-Windows-WER-SystemErrorReporting',1001],
  ['update','System','Microsoft-Windows-WindowsUpdateClient',19], ['install','Application','MsiInstaller',11707],
];
async function reliability(days, read = win.psJson) {
  if (![7, 30].includes(days)) return { error: 'rmUnavailable' };
  const groups = eventGroups.map(([kind, log, provider, id]) => `@{Kind='${kind}';Log='${log}';Provider='${provider}';Id=${id}}`).join(',');
  const script = prelude + `# BPLUS_RELIABILITY\n$since=(Get-Date).AddDays(-${days}); $items=@(); $failed=0; $limited=$false;
  foreach ($g in @(${groups})) { try {
    $result=@(Get-WinEvent -FilterHashtable @{LogName=$g.Log;ProviderName=$g.Provider;Id=$g.Id;StartTime=$since} -MaxEvents 61);
    if ($result.Count -gt 60) { $limited=$true }; foreach ($e in ($result | Select-Object -First 60)) { $detail=''; try { $detail=[string]$e.Message; if($detail.Length -gt 640) { $detail=$detail.Substring(0,640) } } catch {};
      $items += [pscustomobject]@{ kind=$g.Kind; provider=$e.ProviderName; id=$e.Id; record=$e.RecordId; date=$e.TimeCreated.ToUniversalTime().ToString('o'); detail=$detail }
    }
  } catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound,*') { $failed++ } } };
  [pscustomobject]@{ok=$true;items=@($items);failed=$failed;limited=$limited}`;
  const x = await read(script, { timeout: 16000 });
  if (!x?.ok || !Array.isArray(x.items) || Number(x.failed) >= eventGroups.length) return { error: 'rmUnavailable' };
  let invalid = false;
  const items = x.items.map(e => {
    const match = eventGroups.find(g => e?.kind === g[0] && e.provider === g[2] && e.id === g[3]);
    const at = time(e?.date);
    if (!match || at === null) { invalid = true; return null; }
    return { kind:e.kind, source:clean(e.provider), id:e.id, record:num(e.record), at, detail:clean(e.detail,640) };
  }).filter(Boolean).sort((a,b)=>b.at-a.at);
  return { items:items.slice(0,120), partial:invalid || !!x.failed, capped:!!x.limited || items.length > 120 };
}
function bootRows(items) {
  const out=new Map();
  for (const raw of items || []) {
    const at=time(raw?.date), total=num(raw?.total,DAY); if(at===null||!total||out.has(at))continue;
    out.set(at,{at,total,main:num(raw.main,total),post:num(raw.post,total)});
  }
  return [...out.values()].sort((a,b)=>b.at-a.at).slice(0,30);
}
async function bootHistory(read=win.psJson) {
  const script=prelude+`# BPLUS_BOOT_HISTORY
    $items=@(); $partial=$false;
    try { $events=@(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Diagnostics-Performance/Operational';Id=100} -MaxEvents 38); foreach($e in $events) {
      try { $data=@{}; ([xml]$e.ToXml()).Event.EventData.Data | ForEach-Object { $data[[string]$_.Name]=[string]$_.'#text' };
        $items += [pscustomobject]@{date=$data['BootStartTime'];total=$data['BootTime'];main=$data['MainPathBootTime'];post=$data['BootPostBootTime']};
      } catch { $partial=$true }
    }} catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound,*') { throw } };
    [pscustomobject]@{ok=$true;items=@($items);partial=$partial}`;
  const x=await read(script,{timeout:12000}); if(!x?.ok||!Array.isArray(x.items)) return {error:'rmUnavailable'};
  const items=bootRows(x.items); return {items,partial:!!x.partial||x.items.some(r=>!bootRows([r]).length)};
}
function processRows(x) {
  const count=num(x?.count,4096); const elapsed=num(x?.elapsed,10000);
  if (!x?.ok || !Array.isArray(x.items) || !count || !elapsed) return {error:'rmUnavailable'};
  const items=x.items.map(p=>{
    const pid=num(p?.id,0xffffffff),name=clean(p?.name),delta=num(p?.delta),mem=num(p?.memory);
    if (!pid||!Number.isInteger(pid)||!name||(delta==null&&mem==null))return null;
    const percent=delta==null?null:delta*100/elapsed/count;
    return {pid,name,cpu:percent!=null&&percent<=103?Math.min(100,percent):null,mem};
  }).filter(Boolean);
  return { items:items.slice(0,2048), partial:!!x.partial||items.length!==x.items.length||items.length>2048, diskAvailable:false };
}
async function processes(read=win.psJson) {
  const script=prelude+`# BPLUS_PROCESSES
    function Read-Cpu($p) { try { $v=$p.TotalProcessorTime; if($null -eq $v){return $null}; return [double]$v.TotalMilliseconds } catch { return $null } };
    function Read-Start($p) { try { return ([DateTime]$p.StartTime).ToUniversalTime().Ticks } catch { return $null } };
    $sw=[Diagnostics.Stopwatch]::StartNew(); $before=@{};
    foreach ($p in @(Get-Process)) { if($p.Id -le 4 -or $p.Id -eq $PID) { continue }; $before[$p.Id]=@{cpu=(Read-Cpu $p);started=(Read-Start $p);t=$sw.Elapsed.TotalMilliseconds} };
    Start-Sleep -Milliseconds 650; $window=$sw.Elapsed.TotalMilliseconds; $items=@();
    foreach ($p in @(Get-Process)) { if($p.Id -le 4 -or $p.Id -eq $PID) { continue }; $old=$before[$p.Id]; $started=Read-Start $p; $c=Read-Cpu $p; $delta=$null; $memory=$null;
      if($old -and $null -ne $started -and $old.started -eq $started -and $null -ne $c -and $null -ne $old.cpu -and $c -ge $old.cpu) { $span=$sw.Elapsed.TotalMilliseconds-$old.t; if($span -gt 0) { $delta=($c-$old.cpu)*$window/$span } };
      try { if($p.PrivateMemorySize64 -gt 0){ $memory=[int64]$p.PrivateMemorySize64 } } catch {};
      $items += [pscustomobject]@{id=$p.Id;name=$p.ProcessName;delta=$delta;memory=$memory};
    }; [pscustomobject]@{ok=$true;count=[Environment]::ProcessorCount;elapsed=$window;items=@($items)}`;
  return processRows(await read(script,{timeout:8000}));
}
function batteryRows(x) {
  if(!x?.ok||!Array.isArray(x.devices)) return {error:'rmUnavailable'};
  const existing=x.present===true || x.devices.length>0;
  const items = x.devices.slice(0,12).map((r,i)=>{
    const capacity=(v)=>{const n=num(v,10000000);return n>0?n:null;};
    const design=capacity(r?.design), full=capacity(r?.full), cycles=num(r?.cycles,1000000);
    return {label:clean(r?.label,80),number:i+1,design,full,cycles:Number.isInteger(cycles)&&cycles>0?cycles:null,unit:r?.unit==='mWh'?'mWh':null,ratio:design&&full?full/design*100:null};
  });
  return { present: existing, items, partial:!!x.partial || x.devices.length>12 || (existing && !items.length) };
}
async function battery(read=win.psJson) {
  const script=prelude+`# BPLUS_BATTERY
    $had=$false; $present=$false; $static=@(); $full=@(); $cycle=@();
    try { $present=@(Get-CimInstance Win32_Battery).Count -gt 0 } catch { $had=$true };
    try { $static=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData | Where-Object { $_.Active }) } catch { if([string]$_.Exception.NativeErrorCode -ne 'InvalidClass') { $had=$true } };
    if ($static.Count) {
      try { $full=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity | Where-Object { $_.Active }) } catch { $had=$true };
      try { $cycle=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryCycleCount | Where-Object { $_.Active }) } catch {};
    };
    $items=@(foreach ($b in $static) { $f=@($full | Where-Object InstanceName -eq $b.InstanceName); $c=@($cycle | Where-Object InstanceName -eq $b.InstanceName);
      [pscustomobject]@{label=$b.DeviceName;design=$b.DesignedCapacity;unit=$(if($null -ne $b.Capabilities -and -not ([uint32]$b.Capabilities -band 1073741824)){'mWh'});full=$(if ($f.Count -eq 1){$f[0].FullChargedCapacity});cycles=$(if ($c.Count -eq 1){$c[0].CycleCount})} });
    [pscustomobject]@{ok=($present -or $static.Count -gt 0 -or -not $had);present=$present;devices=$items;partial=$had}`;
  return batteryRows(await read(script,{timeout:14000}));
}
const keyOf = (p, P=path) => P===path.win32 ? p.toLowerCase() : p;
const extOf = (name,P=path) => { const v=P.extname(name).slice(1).toLowerCase();return v.length>40?'*':v; };
async function scanSpaceRecord(root, {api=fsp,P=path,now=Date.now,budget=22000,limit=150000}={}) {
  const deadline=now()+budget; let seen=0, skipped=0, partial=false, capped=false;
  const real=await api.realpath(root).catch(()=>null);
  if(!real||keyOf(P.resolve(root),P)!==keyOf(real,P))return {error:'rmUnavailable'};
  const sameDir=async p=>{
    const s=await api.lstat(p,{bigint:true});
    if(!s.isDirectory()||s.isSymbolicLink()||!s.ino||keyOf(await api.realpath(p),P)!==keyOf(p,P))return null;
    return `${s.dev}:${s.ino}:${s.birthtimeNs}`;
  };
  let identity; try{identity=await sameDir(real);}catch{} if(!identity)return {error:'rmUnavailable'};
  const rows=new Map(); rows.set('',{name:'',size:0,extensions:Object.create(null)});
  const todo=[{dir:real,top:''}];
  while(todo.length) {
    const {dir,top}=todo.pop();
    try {
      if(!(await sameDir(dir))){partial=true;skipped++;continue;}
      const stream=await api.opendir(dir);
      for await (const e of stream) {
        if(now()>=deadline||++seen>limit){partial=true;capped=true;break;}
        if(e.isSymbolicLink()){skipped++;continue;}
        const full=P.join(dir,e.name),rel=P.relative(real,full);
        if(!rel||rel==='..'||rel.startsWith('..'+P.sep)||P.isAbsolute(rel)){partial=true;continue;}
        if(e.isDirectory()) {
          const id=top||keyOf(e.name,P);
          if(!top){if(rows.size>=2000){partial=true;capped=true;break;} rows.set(id,{name:e.name,size:0,extensions:Object.create(null)});}
          todo.push({dir:full,top:id});
        } else if(e.isFile()) {
          try {
            const s=await api.lstat(full); if(!s.isFile()||!Number.isSafeInteger(s.size)||s.size<0){partial=true;continue;}
            const r=rows.get(top);r.size+=s.size;
            const ext=extOf(e.name,P), eligible=ext in r.extensions||Object.keys(r.extensions).length<96;
            const bucket=eligible?ext:'*'; r.extensions[bucket]=(r.extensions[bucket]||0)+s.size;
          }catch{partial=true;skipped++;}
        } else skipped++;
      }
      if(capped)break;
    }catch{partial=true;skipped++;}
  }
  try{if(await sameDir(real)!==identity)return {error:'rmChanged'};}catch{return {error:'rmChanged'};}
  const items=[...rows.values()], total=items.reduce((s,r)=>s+r.size,0);
  if(!Number.isSafeInteger(total)||items.some(r=>!Number.isSafeInteger(r.size)))return {error:'rmUnavailable'};
  return {root:real,identity,items,total,partial,capped,skipped,at:now(),id:randomUUID()};
}
const snapFile = dir => path.join(dir,'space-comparison-v1.json');
const SIZE_LIMIT=14*1024*1024;
function validSnapshot(r) {
  const entries=r?.items;
  return typeof r?.id==='string' && /^[\da-f-]{36}$/i.test(r.id) && typeof r.root==='string' && r.root.length<32768 && typeof r.identity==='string' && Number.isSafeInteger(r.at) && Number.isSafeInteger(r.total) && r.total>=0 && typeof r.partial==='boolean' && Array.isArray(entries) && entries.length<=2000 && entries.every(e=>e&&typeof e.name==='string'&&Number.isSafeInteger(e.size)&&e.size>=0&&e.extensions&&typeof e.extensions==='object'&&!Array.isArray(e.extensions)&&Object.values(e.extensions).every(v=>Number.isSafeInteger(v)&&v>=0));
}
function readSnapshots(dir){
  const file=snapFile(dir); try {
    const meta=fs.lstatSync(file); if(!meta.isFile()||meta.size>SIZE_LIMIT)return {error:'rmUnavailable'};
    const v=JSON.parse(fs.readFileSync(file,'utf8'));
    return v?.version===1&&Array.isArray(v.items)&&v.items.length<=15&&v.items.every(validSnapshot)?{items:v.items}:{error:'rmUnavailable'};
  } catch(e){return e?.code==='ENOENT'?{items:[]}:{error:'rmUnavailable'};}
}
function writeSnapshots(dir,items){
  const file=snapFile(dir), tmp=file+'.'+randomUUID()+'.tmp';
  const data=JSON.stringify({version:1,items}); if(Buffer.byteLength(data)>SIZE_LIMIT)return false;
  try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);return true;}
  catch{return false;}finally{try{fs.rmSync(tmp,{force:true});}catch{}}
}
function summary({id,root,total,at,partial,capped,skipped}){return {id,root,total,at,partial,capped,skipped};}
function compare(a,b,extension=null,P=path){
  if(!a||!b||a.id===b.id||a.at>=b.at||a.identity!==b.identity||keyOf(a.root,P)!==keyOf(b.root,P))return {error:'rmScopeMismatch'};
  if(a.partial||b.partial)return {error:'rmIncomplete'};
  if(extension!==null&&(typeof extension!=='string'||extension.length>40||extension==='*'))return {error:'rmUnavailable'};
  if(extension!==null&&[a,b].some(r=>r.items.some(x=>Object.hasOwn(x.extensions,'*'))))return {error:'rmIncompleteTypes'};
  const before=new Map(a.items.map(x=>[keyOf(x.name,P),x])),after=new Map(b.items.map(x=>[keyOf(x.name,P),x]));
  const sizes=x=>extension===null?(x?.size||0):(x&&Object.hasOwn(x.extensions,extension)?x.extensions[extension]:0);
  const all=[...new Set([...before.keys(),...after.keys()])].map(k=>{
    const x=before.get(k),y=after.get(k),old=sizes(x),current=sizes(y);return {name:y?.name||x?.name||'',old,current,delta:current-old};
  }).filter(x=>extension===null||x.old||x.current);
  all.sort((x,y)=>y.delta-x.delta||x.name.localeCompare(y.name));
  const types=[...new Set([...a.items,...b.items].flatMap(x=>Object.keys(x.extensions)))].filter(x=>x!=='*').sort().slice(0,200);
  const old=all.reduce((s,x)=>s+x.old,0),current=all.reduce((s,x)=>s+x.current,0);
  return {before:summary(a),after:summary(b),old,current,delta:current-old,types,items:all};
}
module.exports={reliability,bootHistory,bootRows,processes,processRows,battery,batteryRows,scanSpaceRecord,readSnapshots,writeSnapshots,summary,compare,keyOf};
