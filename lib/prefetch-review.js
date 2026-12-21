'use strict';
const win=require('./win'),temp=require('./temp-review'),path=require('node:path');
const P=path.win32;
const safeName=/^(?!(?:BOOT|NTOSBOOT|READYBOOT|WINSAT)-)[^\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]{1,170}-[a-f0-9]{8}\.pf$/i;
// Ask Windows for its real system directory, not a renderer parameter or TEMP override.
// Inspect only ordinary top-level app cache files; no recursion, boot caches, junctions or hidden/offline/system items.
const readScript=String.raw`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8
$windows=[Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)
if(!$windows){throw 'No Windows directory'}
$root=Join-Path $windows 'Prefetch'; $dir=Get-Item -LiteralPath $root -Force
if(!$dir.PSIsContainer -or ($dir.Attributes.value__ -band 0x5c5400)){throw 'Protected directory'}
$files=@(Get-ChildItem -LiteralPath $root -Force -File | Select-Object -First 1501)
if($files.Count -gt 1500){throw 'Prefetch review incomplete'}
$names=@(foreach($f in $files) {if(-not ($f.Attributes.value__ -band 0x5c5406)){$f.Name}})
[pscustomobject]@{root=$root;names=$names}`;
async function inventory(read=win.psJson){
 const r=await read(readScript,{timeout:6500});
 if(!r||typeof r.root!=='string'||!(/^[A-Z]:\\[^\\]/i.test(r.root))||P.basename(r.root).toLowerCase()!=='prefetch'||/[:*?"<>|\x00-\x1f]/.test(r.root.slice(2))||!Array.isArray(r.names)||r.names.length>1500)return null;
 return {root:r.root,names:new Set(r.names.filter(n=>typeof n==='string'&&safeName.test(n)).map(n=>n.toLowerCase()))};
}
async function scan({read,scanTemp=temp.scan}={}){
 const x=await inventory(read);if(!x)return {error:'clScanUnavailable'};
 const t={root:x.root,scope:'prefetch',age:7,flat:true,filter:{test:n=>safeName.test(n)&&x.names.has(n.toLowerCase())}};
 const r=await scanTemp(t,{P});
 if(r.error||r.t?.root?.toLowerCase()!==x.root.toLowerCase())return {error:'clScanUnavailable'};
 return r;
}
async function remove(r,ids,{read,cleanTemp=temp.clean}={}){
 const x=await inventory(read);if(!x||r?.t?.root?.toLowerCase()!==x.root.toLowerCase())return {error:'clScanUnavailable'};
 if(r.partial||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!r.files.has(id)))return {error:'twRescan'};
 const stillSafe=ids.filter(id=>{const f=r.files.get(id);const name=P.basename(f.file);return P.dirname(f.file).toLowerCase()===x.root.toLowerCase()&&safeName.test(name)&&x.names.has(name.toLowerCase());});
 const result=stillSafe.length?await cleanTemp({...r,t:{...r.t,filter:{test:n=>safeName.test(n)&&x.names.has(n.toLowerCase())}}},stillSafe,{P}):{deleted:0,bytes:0,changed:0,unreadable:0,locked:0,protectedCount:0,missing:0};
 result.protectedCount+=ids.length-stillSafe.length;return {result};
}
module.exports={scan,remove,safeName};
