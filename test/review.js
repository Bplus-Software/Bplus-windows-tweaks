'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), vm=require('node:vm'), crypto=require('node:crypto'), assert=require('node:assert/strict');
const updater=require('../lib/updater'), system=require('../lib/system'), win=require('../lib/win'), {retainedCopy}=require('../lib/dupverify');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tweaks-review-'));
 try {
  const a=path.join(dir,'a'),b=path.join(dir,'b'), c=path.join(dir,'c'), buf=Buffer.alloc(2500000,97);
  const rec=p=>{const s=fs.statSync(p);return{path:p,size:s.size,mtime:s.mtimeMs};};
  fs.writeFileSync(a,buf);fs.writeFileSync(b,buf);fs.linkSync(a,c);
  assert.equal(await retainedCopy(rec(a),rec(b)),true);assert.equal(await retainedCopy(rec(a),rec(c)),false);
  const old=rec(b);buf[1234567]=98;fs.writeFileSync(b,buf); fs.utimesSync(b,new Date(),old.mtime/1000);
  assert.equal(await retainedCopy(rec(a),rec(b)),false);fs.unlinkSync(b);assert.equal(await retainedCopy(rec(a),old),false);
  const sha=crypto.createHash('sha256').update(fs.readFileSync(a)).digest('hex');let launches=0;const deps={launch:async()=>{launches++;return{ok:true};}};
  assert.equal((await updater.installVerified({file:a,sha256:''},deps)).reason,'checksum');assert.equal(launches,0);
  assert.equal((await updater.installVerified({file:a,sha256:sha},deps)).ok,true);assert.equal(launches,1);
  fs.appendFileSync(a,'changed');assert.equal((await updater.installVerified({file:a,sha256:sha},deps)).reason,'checksum');assert.equal(launches,1);
  await assert.rejects(updater.download({name:'test.exe'},dir,()=>{},{fetchFn:async()=>{throw Error('unexpected fetch');}}),/Missing SHA/);
  const source=fs.readFileSync(require.resolve('../main'),'utf8');
  const scope=vm.createContext({h:(_,fn)=>{scope.handler=fn;},loItems:new Map([['a',{}]]),prog:()=>{},system:{createCleanupRestorePoint:async()=>({ok:false})},leftovers:{clean:()=>{throw Error('Must not call cleaner');}}});
  vm.runInContext(source.slice(source.indexOf("h('lo:clean'"),source.indexOf("h('lo:undo'")),scope);
  const stopped=await scope.handler(['a']);assert.equal(stopped.error,'restorePointRequired');assert.equal(stopped.done,0);
  const orig=win.ps;try{win.ps=async()=>({ok:true,out:'RP_OK unrelated'});assert.equal((await system.createCleanupRestorePoint()).ok,false);win.ps=async(code)=>{assert.match(code,/Description -ceq \$name/);return {ok:true,out:'RP_OK\n'};};assert.equal((await system.createCleanupRestorePoint()).ok,true);}finally{win.ps=orig;}
  console.log('Review regression tests passed: changing/missing/alias duplicates, missing/changed installer checksum, hard stop before leftover mutation');
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
