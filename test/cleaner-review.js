'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const r=require('../lib/cleaner-review'),temp=require('../lib/temp-review'),p=path.win32;
(async()=>{
  assert.deepEqual([...r.SAFE],['oldUser','thumbnails','windows']);
  const E={LOCALAPPDATA:'C:\\Users\\Example\\AppData\\Local',TEMP:'C:\\Users\\Example\\AppData\\Local\\Temp',SystemRoot:'C:\\Windows'};
  assert.equal(r.presetTarget('oldUser',E,p).age,7);assert.equal(r.presetTarget('windows',E,p).age,2);assert.equal(r.presetTarget('prefetch',E,p),null);
  assert.ok(r.THUMB.test('thumbcache_256.db'));for(const n of ['iconcache_128.db','thumbcache.aux','mythumbcache_256.db','thumbcache_256.db.exe'])assert.ok(!r.THUMB.test(n));
  assert.ok(r.eligibleRoot('C:\\Users\\Example\\Downloads\\Archive'));
  for(const bad of ['C:\\','\\\\server\\share\\dir','C:\\Windows\\Prefetch','C:\\Users\\Example\\AppData\\Local','D:\\Data\\Prefetch','D:\\Data\\x.','D:\\Data\\x:stream','D:\\Program Files\\Fixture'])assert.equal(r.eligibleRoot(bad),false,bad);
  assert.ok(!r.eligibleRoot('D:\\Synced\\Archive',['D:\\Synced']));assert.ok(r.eligibleRoot('D:\\SyncedOther\\Archive',['D:\\Synced']));
  const root='C:\\Users\\Example\\Downloads\\Scan';const physical=async x=>x;
  const result=await r.scanEmpty(root,{folders:true,files:false},{physical,read:async s=>{
    assert.match(s,/BPLUS_EMPTY_ITEMS/);assert.match(s,/\$wantFolders=\$true; \$wantFiles=\$false/); assert.doesNotMatch(s,/Remove-Item|DeleteFile|DeleteDirectory/);
    return {ok:true,checked:20,protected:2,unread:1,items:[{kind:'folder',relative:'One'},{kind:'file',relative:'zero.txt'},{kind:'folder',relative:'..\\unsafe'},{kind:'folder',relative:'Prefetch'}]};
  }});
  assert.deepEqual(result.items,[{kind:'folder',relative:'One'}]);assert.ok(result.partial&&result.reviewOnly);
  assert.equal((await r.scanEmpty(root,{folders:false,files:false},{physical,read:()=>{throw Error('not expected');}})).error,'clScopeBlocked');
  assert.equal((await r.scanEmpty(root,{folders:false,files:true},{physical,read:async()=>({reason:'ntfs'})})).error,'clNtfs');
  const d=await fs.mkdtemp(path.join(os.tmpdir(),'tweaks-preset-test-'));
  try{
    const E2={LOCALAPPDATA:d,TEMP:path.join(d,'Temp'),SystemRoot:path.join(d,'Windows')};
    await fs.mkdir(path.join(E2.TEMP,'Prefetch'),{recursive:true});await fs.writeFile(path.join(E2.TEMP,'Prefetch','sentinel.tmp'),'preserve');
    const old=path.join(E2.TEMP,'old.tmp');await fs.writeFile(old,'review');
    const t=await temp.scan(r.presetTarget('oldUser',E2),{now:()=>Date.now()+8*86400000});assert.equal(t.files.size,1);assert.equal([...t.files.values()][0].file,old);
    assert.equal((await temp.scan(r.presetTarget('oldUser',E2))).files.size,0);
    const thumbs=r.presetTarget('thumbnails',E2);await fs.mkdir(path.join(thumbs.root,'child'),{recursive:true});
    for(const n of ['thumbcache_96.db','iconcache_96.db','child/thumbcache_256.db'])await fs.writeFile(path.join(thumbs.root,n),'bytes');
    const tr=await temp.scan(thumbs);assert.equal(tr.files.size,1);assert.match([...tr.files.values()][0].file,/thumbcache_96\.db$/);
    const protectedPath=path.join(thumbs.root,'iconcache_96.db');tr.files.set('bad',{file:protectedPath});
    const out=await temp.clean(tr,[...tr.files.keys()]);assert.equal(out.deleted,1);assert.equal(out.protectedCount,1);
    assert.equal(await fs.readFile(protectedPath,'utf8'),'bytes');assert.equal(await fs.readFile(path.join(E2.TEMP,'Prefetch','sentinel.tmp'),'utf8'),'preserve');
  }finally{await fs.rm(d,{recursive:true,force:true});}
  console.log('PASS exact recommendation allowlist, seven-day age, thumbnail-only scope, Prefetch protection, fixed local review bounds and no empty-item mutation path.');
})().catch(e=>{console.error(e);process.exitCode=1;});
