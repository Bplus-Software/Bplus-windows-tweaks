'use strict';
const fs=require('node:fs'), path=require('node:path'),win=require('./win'),temp=require('./temp-review');
const SAFE=new Set(['oldUser','thumbnails','windows']);
const THUMB=/^thumbcache_(?:[a-z0-9_-]+)\.db$/i;
const INPUT_LIMIT=1500;
const protectedNames=new Set(['prefetch','appdata','windows','program files','program files (x86)','programdata','system volume information','$recycle.bin','windowsapps','recovery','config.msi','$windows.~bt','$winreagent','boot','efi','msocache','perflogs','.git','.svn','node_modules']);
const p=path.win32;
const localPath=x=>typeof x==='string'&&x.length<=INPUT_LIMIT&&/^[a-z]:\\[^\\]/i.test(x)&&!/[:*?"<>|\x00-\x1f]/.test(x.slice(2));
function eligibleRoot(root,denied=[]){
  if(!localPath(root))return false;
  const full=p.resolve(root); if(p.parse(full).root===full||full.slice(3).split('\\').some(x=>protectedNames.has(x.toLowerCase())||/[. ]$/.test(x)))return false;
  return !denied.some(x=>{if(!localPath(x))return false; const r=p.relative(p.resolve(x),full);return !r||(!r.startsWith('..'+p.sep)&&r!=='..'&&!p.isAbsolute(r));});
}
const presetTarget=(id,E=process.env,P=path)=>{
  if(id==='oldUser'){const t=temp.target('user',E,P);return t?{...t,age:7,denyPrefetch:true}:null;}
  if(id==='windows'){const t=temp.target('windows',E,P);return t?{...t,denyPrefetch:true}:null;}
  if(id==='thumbnails'&&E.LOCALAPPDATA&&P.isAbsolute(E.LOCALAPPDATA)&&(P!==path.win32||localPath(E.LOCALAPPDATA)))return {scope:id,root:P.join(E.LOCALAPPDATA,'Microsoft','Windows','Explorer'),age:0,flat:true,filter:THUMB,denyPrefetch:true};
  return null;
};
const script=fs.readFileSync(path.join(__dirname,'empty-review.ps1'),'utf8');
const psq=s=>"'"+s.replace(/'/g,"''")+"'";
const types=x=>x&&typeof x.folders==='boolean'&&typeof x.files==='boolean'&&(x.folders||x.files);
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=20001?v:0;
const driveRoot=x=>typeof x==='string'&&/^[A-Z]:\\$/i.test(x);
const serialOk=x=>typeof x==='string'&&/^[0-9a-f]{8}$/i.test(x);
const partitionScript=String.raw`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8
$items=@(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Where-Object {$_.FileSystem -eq 'NTFS' -and $_.VolumeSerialNumber} | ForEach-Object {[pscustomobject]@{root=$_.DeviceID+'\';name=[string]$_.VolumeName;serial=[string]$_.VolumeSerialNumber}}); [pscustomobject]@{items=$items}`;
async function partitions(read=win.psJson){
  const r=await read(partitionScript,{timeout:6500});
  if(!Array.isArray(r?.items))return {error:'clScanUnavailable'};
  const values=new Map();for(const x of r.items.slice(0,26))if(driveRoot(x?.root)&&serialOk(x.serial)){
    const root=x.root.toUpperCase(),name=typeof x.name==='string'?x.name.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,70):'';
    values.set(root,{root,name,serial:x.serial.toUpperCase()});
  }
  return {items:[...values.values()].sort((a,b)=>a.root.localeCompare(b.root))};
}
async function scanEmpty(root,options,{denied=[],read=win.psJson,physical=temp.physicalDir,partition=null}={}){
  const isPartition=partition!==null;
  const allow=x=>isPartition?driveRoot(x)&&serialOk(partition):eligibleRoot(x,denied);
  if(!types(options)||!allow(root))return {error:'clScopeBlocked'};
  let checkedRoot;
  try {checkedRoot=await physical(root,fs.promises,p);}catch{}
  if(!checkedRoot||!allow(checkedRoot)||p.resolve(root).toLowerCase()!==p.resolve(checkedRoot).toLowerCase())return {error:'clScopeBlocked'};
  const exclusions=denied.filter(localPath).slice(0,24).map(x=>psq(p.resolve(x)));
  const response=await read('$scope='+psq(checkedRoot)+'; $wantFolders=$'+options.folders+'; $wantFiles=$'+options.files+'; $partition=$'+isPartition+'; $serial='+psq(partition||'')+'; $denyPaths=@('+exclusions.join(',')+');\n'+script,{timeout:30000});
  if(response?.reason==='ntfs')return {error:'clNtfs'};
  if(response?.reason==='scope')return {error:'clScopeBlocked'};
  if(!response?.ok||!Array.isArray(response.items))return {error:'clScanUnavailable'};
  const items=response.items.slice(0,1000).filter(x=>{
    const v=x?.relative;
    return typeof v==='string'&&v.length>0&&v.length<=INPUT_LIMIT&&!p.isAbsolute(v)&&!v.split('\\').some(s=>!s||s==='.'||s==='..'||protectedNames.has(s.toLowerCase())||/[. :*?"<>|\x00-\x1f]$/.test(s))&&!/[:*?"<>|\x00-\x1f]/.test(v)&&(x.kind==='folder'?options.folders:x.kind==='file'&&options.files);
  }).map(({kind,relative})=>({kind,relative}));
  const unread=count(response.unread), limited=response.limited===true||items.length!==response.items.length;
  return {root:checkedRoot,items,checked:count(response.checked),protected:count(response.protected),unread,limited,partial:!!unread||limited,reviewOnly:true};
}
module.exports={SAFE,THUMB,eligibleRoot,presetTarget,types,scanEmpty,partitions,driveRoot};
