'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const road=require('../lib/roadmap'),system=require('../lib/system'),apps=require('../lib/apps');
const safe=(r,check)=>r?.error==='rmUnavailable'?'unavailable':check(r);
(async()=>{
  assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.env.GITHUB_ACTIONS,'true');
  const root=await fs.mkdtemp(path.join(process.env.RUNNER_TEMP,'tweaks-six-'));
  try {
    const snap=path.join(root,'SyntheticFolder'), state=path.join(root,'Settings');await fs.mkdir(snap);
    await fs.writeFile(path.join(snap,'sample.txt'),Buffer.alloc(567));
    const a=await road.scanSpaceRecord(snap);assert.equal(a.total,567);assert.equal(a.partial,false);
    await new Promise(r=>setTimeout(r,25));
    await fs.writeFile(path.join(snap,'sample.txt'),Buffer.alloc(1134));
    const b=await road.scanSpaceRecord(snap);assert.equal(b.total,1134);assert.equal(b.partial,false);
    assert.equal(road.writeSnapshots(state,[a,b]),true);
    const restored=road.readSnapshots(state).items;assert.equal(restored.length,2);assert.equal(road.compare(...restored,'txt').delta,567);
    console.log('PASS native NTFS synthetic folder snapshots, persisted comparison and extension delta; no cleaner run.');
  } finally {await fs.rm(root,{recursive:true,force:true});}
  const [p,e,b,a,appsReading,sys]=await Promise.all([road.processes(),road.reliability(7),road.bootHistory(),road.battery(),apps.list(),system.info()]);
  assert.ok(!p?.error && p.items?.some(x=>x.mem>0) && p.items?.some(x=>Number.isFinite(x.cpu)&&x.cpu>=0&&x.cpu<=100)&&p.diskAvailable===false,'native process CPU/private memory missing');
  assert.ok(Array.isArray(appsReading)&&appsReading.length>0,'Windows registry inventory unavailable');
  const disk=sys?.disk;assert.ok(Number.isFinite(disk.total)&&disk.total>0&&disk.free>=0&&disk.total>=disk.free,'native volume capacity unavailable');
  console.log('PASS native Windows process CPU/private memory, installed-app Registry inventory and system drive capacity; no unsupported per-app disk metric.');
  console.log('Windows event path: '+safe(e,r=>{assert.ok(Array.isArray(r.items));return (r.items.length?'records':'no matching records')+(r.partial?' (partial)':'');}));
  console.log('Windows boot path: '+safe(b,r=>{assert.ok(Array.isArray(r.items));return (r.items.length?'records':'no boot events')+(r.partial?' (partial)':'');}));
  console.log('Windows battery path: '+safe(a,r=>{assert.equal(typeof r.present,'boolean');assert.ok(Array.isArray(r.items));return r.present?(r.items.length?'reported':'present, no capacity readings'):'no battery';}));
})().catch(e=>{console.error('Native smoke failed:',e.message);process.exitCode=1;});
