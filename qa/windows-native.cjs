'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const win=require('../lib/win'),boot=require('../lib/boot'),driver=require('../lib/driver-review');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(require('../package.json').version,'0.3.22');
(async()=>{
 const summary={pnp:false,boot:false};
 try{
  // Invoke only the exact production scan entry point. The install API is never invoked natively.
  const native=driver.create(),out=await native.scan();
  assert.ok(Array.isArray(out.items)&&typeof out.sourceOk==='boolean');
  console.log('PASS NATIVE PNP: read-only Code 28 inventory completed; missing devices='+out.items.length+', selectable matches='+out.items.filter(x=>x.state==='ready').length+'. No driver download or installation.');
  if(!out.items.length)console.log('LIMIT NATIVE MATCH: no Code 28 devices; the production scan correctly does not search when there are no candidates.');
  else if(!out.sourceOk)console.log('LIMIT NATIVE MATCH: configured update service did not return verifiable metadata.');
  summary.pnp=true;
 }catch(e){console.error('FAIL native PnP integration:',e.message);}
 try{
  const meta=await win.psJson(String.raw`$ErrorActionPreference='Stop';$s=New-Object -ComObject Microsoft.Update.Session;$search=$s.CreateUpdateSearcher();$search.Online=$false;$r=$search.Search("IsInstalled=0 and IsHidden=0 and Type='Driver'"); [pscustomobject]@{result=[int]$r.ResultCode; count=[int]$r.Updates.Count}`,{timeout:25000});
  if(meta?.result===2&&Number.isInteger(meta.count))console.log('PASS WUA METADATA: Windows Update Agent COM accepted the driver filter using local metadata; offers='+meta.count+'. No download or install.');
  else console.log('LIMIT WUA METADATA: the runner did not expose a completed local metadata search. No download or installation attempted.');
 }catch(e){console.log('LIMIT WUA METADATA: local service check did not complete.');}
 try{
  const start=Date.now(),r=await boot.bootInfo(6000,true),elapsed=Date.now()-start;
  assert.ok(r&&r.bootId&&/^\d+$/.test(r.bootId),'Windows boot identity unavailable');
  assert.ok(r.secs===null||Number.isSafeInteger(r.secs)&&r.secs>0);
  if(r.secs!==null)console.log('PASS NATIVE BOOT SOURCE: matching current Event Log duration read from existing runner session; lookup time '+elapsed+'ms, not desktop-to-card timing.');
  else console.log('LIMIT NATIVE BOOT DURATION: Windows boot identity read; runner had no current matching performance event. No old duration substituted.');
  const kind=await boot.bootKind(r.bootId);
  assert.ok(kind===null||kind==='full'||kind==='hybrid');
  console.log(kind?'PASS NATIVE BOOT TYPE: Windows reported '+kind+' for this runner boot.':'LIMIT NATIVE BOOT TYPE: no verified matching type event. No speed label assigned.');
  summary.boot=true;
 }catch(e){console.error('FAIL native boot integration:',e.message);}
 fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'tweaks-0322-native.json'),JSON.stringify(summary));
})().catch(e=>{console.error(e);process.exitCode=1;});
