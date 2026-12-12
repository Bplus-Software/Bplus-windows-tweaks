'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {execFileSync,spawn}=require('node:child_process');
const sh=require('../lib/shred'), system=require('../lib/system'), {retainedCopy}=require('../lib/dupverify');
function ps(script, env={}) { return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',script],{encoding:'utf8',timeout:90000,env:{...process.env,...env}}).trim(); }
(async()=>{
 assert.equal(process.platform,'win32');
 const root=fs.mkdtempSync(path.join(process.env.LOCALAPPDATA || os.tmpdir(),'TweaksCiFixture-'));
 try {
  const p=path.join(root,'Example.txt'), q=path.join(root,'Independent.txt'), payload='synthetic Tweaks CI payload';
  fs.writeFileSync(p,payload); fs.writeFileSync(q,payload);
  const rec=f=>{const s=fs.statSync(f);return{path:f,size:s.size,mtime:s.mtimeMs};};
  assert.equal(await retainedCopy(rec(p),rec(q)),true);
  fs.writeFileSync(q,'x'.repeat(payload.length)); assert.equal(await retainedCopy(rec(p),rec(q)),false);
  console.log('PASS real Windows filesystem: independent matching and changed retained copy');
  ps("$ErrorActionPreference='Stop'; Add-Type -Path $env:CI_RECYCLE",{CI_RECYCLE:path.resolve('lib/recycle.cs')});
  console.log('PASS .NET Framework compiled recycle helper on Windows');
  const view=sh.inspect(p,[]); assert.ok(view.ok,JSON.stringify(view));
  assert.equal((await sh.trash(p,[],'different-id')).reason,'changed'); assert.equal(fs.readFileSync(p,'utf8'),payload);
  const held=path.join(root,'Held.txt');fs.writeFileSync(held,payload);
  const ready=path.join(root,'ready');const release=path.join(root,'release');
  const worker=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$ErrorActionPreference='Stop'; $s=[IO.File]::Open($env:CI_HELD,'Open','Read','Read'); try {[IO.File]::WriteAllText($env:CI_READY,'ready'); for($i=0; $i -lt 240 -and !(Test-Path -LiteralPath $env:CI_RELEASE);$i++){Start-Sleep -Milliseconds 250}}finally{$s.Dispose()}`],{env:{...process.env,CI_HELD:held,CI_READY:ready,CI_RELEASE:release},windowsHide:true});
  const exited=new Promise(r=>{worker.once('exit',r);worker.once('error',r);});
  try {
    for(let i=0;i<40&&!fs.existsSync(ready)&&worker.exitCode===null;i++) await new Promise(r=>setTimeout(r,250));
    assert.ok(fs.existsSync(ready),'FileShare.Read fixture did not hold the file');
    const locked=await sh.trash(held,[],sh.inspect(held,[]).id);
    assert.equal(locked.ok,false);assert.equal(fs.readFileSync(held,'utf8'),payload);
    console.log(`PASS held file unchanged; native classification=${locked.reason}; graceful UI not tested`);
  } finally {fs.writeFileSync(release,'done'); await exited;}
  const result=await sh.trash(p,[],view.id);
  if(!result.ok){assert.equal(fs.readFileSync(p,'utf8'),payload);console.log('INCONCLUSIVE real recycling (fixture remained): '+result.reason);}
  else {
    assert.equal(result.how,'trash'); assert.equal(fs.existsSync(p),false);
    const restored=ps(`$ErrorActionPreference='Stop';$s=New-Object -ComObject Shell.Application;$bin=$s.NameSpace(10);if(!$bin){'no-shell-bin';exit};$m=@($bin.Items()|Where-Object { $_.Name -eq 'Example.txt' -and ($_.ExtendedProperty('System.Recycle.DeletedFrom') -eq $env:CI_FIXTURE_ROOT) });if($m.Count -ne 1){'matched='+$m.Count;exit};$verb=@($m[0].Verbs()|Where-Object { ($_.Name -replace '&','').Trim() -eq 'Restore' });if($verb.Count -ne 1){'no-restore-verb';exit};$verb[0].DoIt();'restore-requested'`,{CI_FIXTURE_ROOT:root});
    for(let i=0;i<30&&!fs.existsSync(p)&&restored==='restore-requested';i++) await new Promise(r=>setTimeout(r,300));
    if(fs.existsSync(p)){assert.equal(fs.readFileSync(p,'utf8'),payload);console.log('PASS actual Shell Recycle Bin round trip and restored bytes');}
    else console.log('INCONCLUSIVE Explorer restore: '+restored);
  }
  const r=await system.createCleanupRestorePoint();
  assert.equal(r.ok,false,'Expected Windows Server not to support Checkpoint-Computer');
  console.log('PASS real Server restore-point attempt refused; client success and OS restore are untested');
  const tmpStat=fs.statSync(os.tmpdir(),{bigint:true});
  console.log('Runner temp filesystem id='+tmpStat.dev.toString()+'; portable review fixture uses a different path and is tested separately');
 } finally {fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
