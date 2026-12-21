'use strict';
const assert=require('node:assert/strict'),p=require('node:path').win32;
const cleaner=require('../lib/cleaner-review'),prefetch=require('../lib/prefetch-review');
(async()=>{
 const input=[{root:'d:\\',name:'Data\u202e',serial:'112233aa'},{root:'C:\\',name:'Windows',serial:'55667788'},{root:'\\\\network\\share',serial:'AABBCCDD'},{root:'F:\\',serial:'invalid'},{root:'E:\\other',serial:'AABBCCDD'}];
 const vols=await cleaner.partitions(async script=>{assert.match(script,/DriveType=3/);assert.match(script,/NTFS/);return {items:input};});
 assert.deepEqual(vols.items,[{root:'C:\\',name:'Windows',serial:'55667788'},{root:'D:\\',name:'Data',serial:'112233AA'}]);
 assert.equal((await cleaner.partitions(async()=>null)).error,'clScanUnavailable');
 assert.equal((await cleaner.scanEmpty('C:\\',{folders:true,files:false})).error,'clScopeBlocked');
 assert.equal((await cleaner.scanEmpty('C:\\Data',{folders:true,files:false},{partition:'55667788'})).error,'clScopeBlocked');
 const scans=await cleaner.scanEmpty('C:\\',{folders:true,files:true},{partition:'55667788',denied:['C:\\Users\\Fixture\\Private'],physical:async x=>x,read:async script=>{
   assert.match(script,/\$partition=\$true/);assert.match(script,/55667788/);assert.match(script,/Users\\Fixture\\Private/);assert.match(script,/TrimEnd/);assert.doesNotMatch(script,/\b(Remove-Item|DeleteFile|DeleteDirectory)\b/);
   return {ok:true,checked:24,protected:4,unread:0,limited:true,items:[{kind:'file',relative:'stuff\\empty.txt'},{kind:'folder',relative:'System Volume Information\\Do not show'},{kind:'folder',relative:'Data\\No items'}]};
 }});
 assert.deepEqual(scans.items,[{kind:'file',relative:'stuff\\empty.txt'},{kind:'folder',relative:'Data\\No items'}]);assert.ok(scans.partial&&scans.reviewOnly);
 const ordinary='EXAMPLE.EXE-A1B2C3D4.pf',other='EDITOR.EXE-AABBCCDD.pf',boot='NTOSBOOT-A1B2C3D4.pf',root='C:\\Windows\\Prefetch';
 assert.ok(prefetch.safeName.test(ordinary));
 for(const name of [boot,'layout.ini','READYBOOT-A1B2C3D4.pf','../EXAMPLE.EXE-A1B2C3D4.pf','EXAMPLE.PF:ads','EXAMPLE\u202e.EXE-A1B2C3D4.pf'])assert.ok(!prefetch.safeName.test(name),name);
 let seen=[];
 const r=await prefetch.scan({read:async script=>{assert.match(script,/GetFolderPath/);assert.match(script,/Select-Object -First 1501/);assert.doesNotMatch(script,/Remove-Item/);return {root,names:[ordinary,boot,other]};},scanTemp:async t=>{
   assert.ok(t.flat&&t.age===7&&t.root===root);assert.equal(t.filter.test(boot),false);assert.equal(t.filter.test(ordinary),true);
   return {t,partial:false,files:new Map([[ordinary,{file:p.join(root,ordinary)}],[other,{file:p.join(root,other)}],[boot,{file:p.join(root,boot)}]])};
 }});
 assert.equal((await prefetch.remove(r,[ordinary],{read:async()=>({root:'D:\\Windows\\Prefetch',names:[ordinary]})})).error,'clScanUnavailable');
 assert.equal((await prefetch.remove({...r,partial:true},[ordinary],{read:async()=>({root,names:[ordinary]})})).error,'twRescan');
 const res=await prefetch.remove(r,[ordinary,other,boot],{read:async()=>({root,names:[ordinary,boot]}),cleanTemp:async (future,ids)=>{seen=ids;assert.equal(future.t.filter.test(boot),false);return {deleted:1,protectedCount:0};}});
 assert.deepEqual(seen,[ordinary]);assert.deepEqual(res,{result:{deleted:1,protectedCount:2}});assert.ok(!cleaner.SAFE.has('prefetch'));
 console.log('PASS advanced cleaner: fixed NTFS identity and read-only bounds; separate Prefetch scope, no boot or changed candidates, reread before mutation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
