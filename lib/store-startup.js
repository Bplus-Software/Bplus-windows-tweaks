'use strict';
const win=require('./win');
// A package manifest can declare a startup task without proving it is enabled,
// registered, or user-configurable. Inspect only current user's packages.
const script=String.raw`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8
$packages=@(Get-AppxPackage -PackageTypeFilter Main); $max=350; $failed=0; $out=New-Object 'System.Collections.Generic.List[object]'; $clock=[Diagnostics.Stopwatch]::StartNew(); $limited=$packages.Count -gt $max
foreach($p in ($packages | Select-Object -First $max)) {
 if($clock.ElapsedMilliseconds -gt 12500 -or $out.Count -gt 300){$limited=$true;break}
 try {
  $doc=Get-AppxPackageManifest -Package $p.PackageFullName
  foreach($node in $doc.SelectNodes('//*[local-name()="Extension" and @Category="windows.startupTask"]/*[local-name()="StartupTask"]')) {
   $id=$node.GetAttribute('TaskId'); if(-not $id){continue}; $name=$node.GetAttribute('DisplayName'); if(!$name -or $name -like 'ms-resource:*'){$name=$p.Name}
   $out.Add([pscustomobject]@{name=$name;id=$id;family=$p.PackageFamilyName})
  }
 }catch{$failed++}
}; [pscustomobject]@{ok=$true;items=$out.ToArray();failed=$failed;checked=$packages.Count;limited=$limited}`;
const clean=(x,len)=>typeof x==='string'?x.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,len):'';
async function list(read=win.psJson){
 const r=await read(script,{timeout:17000});if(!r?.ok||!Array.isArray(r.items))return {error:'vdUnavailable'};
 if(Number.isInteger(r.failed)&&r.failed>0&&r.checked===r.failed)return {error:'vdUnavailable'};
 const uniq=new Map();for(const raw of r.items.slice(0,300)){const name=clean(raw.name,130),id=clean(raw.id,120),family=clean(raw.family,150);if(name&&id&&family)uniq.set(family+'|'+id,{name,id,family,state:'unknown'});}
 const items=[...uniq.values()].sort((a,b)=>a.name.localeCompare(b.name));return {items,partial:r.limited===true||!!r.failed||r.items.length>300};
}
module.exports={list};
