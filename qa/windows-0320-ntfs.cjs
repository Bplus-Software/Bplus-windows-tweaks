'use strict';
const assert=require('node:assert/strict'),fsp=require('node:fs/promises'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const empty=require('../lib/cleaner-review');
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.env.GITHUB_ACTIONS,'true');
const attrib=(args)=>execFileSync('attrib.exe',args,{windowsHide:true,stdio:'pipe'});
(async()=>{
 const root=await fsp.mkdtemp(path.join(process.env.RUNNER_TEMP,'TweaksEmptyQA-'));
 try{
  const d=async name=>fsp.mkdir(path.join(root,name)),f=async(name,data='')=>fsp.writeFile(path.join(root,name),data);
  await d('empty-dir');await d('nonempty-dir');await f('nonempty-dir/hidden.txt');attrib(['+H',path.join(root,'nonempty-dir','hidden.txt')]);
  await f('zero.txt');await f('nonzero.txt','unchanged');await f('hidden-zero.txt');attrib(['+H',path.join(root,'hidden-zero.txt')]);
  await f('system-zero.txt');attrib(['+S',path.join(root,'system-zero.txt')]);
  await f('ads-zero.txt');await f('ads-zero.txt:stream','fixture alternate data');
  await d('ads-dir');await f('ads-dir:stream','directory alternate data');
  await d('Prefetch');await f('Prefetch/sentinel.txt');
  await fsp.symlink(path.join(root,'empty-dir'),path.join(root,'linked-dir'),'junction');
  const read=opts=>empty.scanEmpty(root,opts);
  const files=await read({folders:false,files:true});assert.ok(!files.error&&!files.partial,JSON.stringify({error:files.error,checked:files.checked,unread:files.unread,limited:files.limited}));
  assert.deepEqual(files.items,[{kind:'file',relative:'zero.txt'}]);
  const folders=await read({folders:true,files:false});assert.ok(!folders.error&&!folders.partial,JSON.stringify({error:folders.error,checked:folders.checked,unread:folders.unread,limited:folders.limited}));
  assert.deepEqual(folders.items,[{kind:'folder',relative:'empty-dir'}]);
  const mixed=await read({folders:true,files:true});assert.ok(mixed.reviewOnly&&!mixed.error&&!mixed.partial);
  assert.deepEqual(mixed.items.map(x=>x.relative).sort(),['empty-dir','zero.txt']);assert.ok(mixed.protected>=7);
  assert.equal((await empty.scanEmpty(path.parse(root).root,{folders:true,files:true})).error,'clScopeBlocked');
  assert.equal((await empty.scanEmpty(path.join(root,'linked-dir'),{folders:true,files:true})).error,'clScopeBlocked');
  assert.equal(await fsp.readFile(path.join(root,'ads-zero.txt:stream'),'utf8'),'fixture alternate data');
  assert.equal(await fsp.readFile(path.join(root,'ads-dir:stream'),'utf8'),'directory alternate data');
  assert.equal(await fsp.readFile(path.join(root,'nonzero.txt'),'utf8'),'unchanged');
  assert.equal((await fsp.stat(path.join(root,'zero.txt'))).size,0);
  assert.equal((await fsp.readdir(path.join(root,'empty-dir'))).length,0);
  console.log('PASS CLEANER NATIVE: fixed NTFS review scanned folders/files independently and together, excluded hidden/system/reparse/Prefetch and both kinds of alternate data streams, rejected drive and linked roots, and left every test item intact.');
 }finally{for(const name of ['nonempty-dir/hidden.txt','hidden-zero.txt','system-zero.txt']){try{attrib(['-H','-S',path.join(root,name)]);}catch{}} await fsp.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error('Native cleaner fixture failed: '+e.message);process.exitCode=1;});
