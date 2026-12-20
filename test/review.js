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
  const scope=vm.createContext({h:(_,fn)=>{scope.handler=fn;},loScans:new Map([['scan-a',{expires:Date.now()+10000,items:new Map([['a',{}]])}],['scan-b',{expires:Date.now()+10000,items:new Map([['b',{}]])}]]),loCleaning:false,prog:()=>{},system:{createCleanupRestorePoint:async()=>({ok:false})},leftovers:{clean:()=>{throw Error('Must not call cleaner');}}});
  vm.runInContext(source.slice(source.indexOf("h('lo:clean'"),source.indexOf("h('lo:undo'")),scope);
  assert.equal((await scope.handler('scan-b',['a'])).error,'loRescan');
  const stopped=await scope.handler('scan-a',['a']);assert.equal(stopped.error,'restorePointRequired');assert.equal(stopped.done,0);
  const orig=win.ps;try{win.ps=async()=>({ok:true,out:'RP_OK unrelated'});assert.equal((await system.createCleanupRestorePoint()).ok,false);win.ps=async(code)=>{assert.match(code,/Description -ceq \$name/);return {ok:true,out:'RP_OK\n'};};assert.equal((await system.createCleanupRestorePoint()).ok,true);}finally{win.ps=orig;}
  // An interrupted transfer must reject and remove its private partial file. A second try can finish.
  const dl = path.join(dir, 'retry'); let attempts = 0;
  const payload = Buffer.from('verified fixture');
  const release = { url: 'fixture', name: 'Setup.exe', size: payload.length, sha256: crypto.createHash('sha256').update(payload).digest('hex') };
  const response = chunks => ({ ok: true, headers: { get: () => String(payload.length) }, body: chunks });
  const download = await updater.download(release, dl, ()=>{}, { sleep: async()=>{}, fetchFn: async()=>response((async function* () {
    if (++attempts === 1) { yield payload.subarray(0,3); throw Error('interrupted'); }
    yield payload;
  })()) });
  assert.equal(attempts, 2); assert.deepEqual(fs.readFileSync(download), payload); assert.deepEqual(fs.readdirSync(dl), ['Setup.exe']);
  const absent = path.join(dir, 'missing', 'Setup.exe');
  await assert.rejects(updater.downloadOnce(release, absent, ()=>{},async()=>response((async function* () { yield payload; })())), { code: 'ENOENT' });

  const scanScope = vm.createContext({ h:(_,fn)=>{scanScope.handler=fn;}, fs,path,lastDupGroups:[{}],prog:()=>{},cleaner:{
    buildTargets:()=>[{id:'duplicates'}],scanDuplicates:async(_t,o)=>{ scanScope.roots=o.roots; return {groups:[],size:0}; }
  }});
  vm.runInContext(source.slice(source.indexOf("h('dup:scan'"),source.indexOf("h('dup:delete'")),scanScope);
  assert.equal((await scanScope.handler({where:'folder',path:path.join(dir,'missing')})).error,'dupUnavailable');
  assert.equal(scanScope.lastDupGroups.length,0); assert.equal(scanScope.roots,undefined);
  await scanScope.handler({where:'folder',path:dir}); assert.equal(scanScope.roots[0],dir);
  await scanScope.handler({where:'common'}); assert.equal(scanScope.roots,null);

  const repair = vm.createContext({ h:(_,fn)=>{repair.handler=fn;}, win:{isAdmin:async()=>true}, prog:()=>{},
    system:{ createCleanupRestorePoint:async(kind)=>{assert.equal(kind,'repair');return {ok:false};} },
    fixes:{byId:()=>({adv:true}),fix:()=>{throw Error('Must not call repair');}} });
  vm.runInContext(source.slice(source.indexOf("h('pb:fix'"),source.indexOf('// ---- registry cleaner')),repair);
  assert.equal((await repair.handler('netreset')).error,'restorePointRequired');
  repair.win.isAdmin=async()=>false; assert.equal((await repair.handler('netreset')).needsAdmin,true);

  const apps = require('../lib/apps'); const saved = [win.isWin,win.psJson];
  try {
    win.isWin=true; win.psJson=async()=>null; assert.equal((await apps.list()).error,'appsReadFailed');
    win.psJson=async()=>({ok:true,entries:[]}); assert.deepEqual(await apps.list(),[]);
    const a={DisplayName:'Alpha',DisplayVersion:'1',PSPath:'key-a',UninstallString:'alpha.exe'};
    const b={DisplayName:'Beta',DisplayVersion:'1',PSPath:'key-b',UninstallString:'beta.exe'};
    win.psJson=async()=>({ok:true,entries:[a,b]}); const first=await apps.list();
    win.psJson=async()=>({ok:true,entries:[b,a]}); const second=await apps.list();
    const edge={Publisher:'Microsoft Corporation',DisplayName:'Microsoft Edge',DisplayVersion:'158.0',PSPath:'HKLM:Edge',EstimatedSize:2516582,UninstallString:'__fixture_not_an_executable__'};
    const beta={...edge,DisplayName:'Microsoft Edge Beta',PSPath:'HKLM:Beta'};
    win.psJson=async()=>({ok:true,entries:[edge,beta]}); const edgeRows=await apps.list();
    const stable=edgeRows.find(x=>x.name===edge.DisplayName);
    assert.equal(stable.sizeKB,edge.EstimatedSize);
    assert.equal(stable.uninstallAvailability,'unverifiedEdge');
    assert.equal(edgeRows.find(x=>x.name===beta.DisplayName).uninstallAvailability,undefined);
    assert.deepEqual(await apps.uninstall(stable.id),{ok:false,reason:'unverifiedEdge'});
    win.psJson=async()=>({ok:true,entries:[{...edge,UninstallString:''}]});
    assert.equal((await apps.list())[0].uninstallAvailability,'unverifiedEdge');

    assert.equal(first[0].id,second[1].id);assert.equal(first[1].id,second[0].id);
  } finally { [win.isWin,win.psJson]=saved; }
  console.log('Review regression tests passed: changing/missing/alias duplicates, missing/changed installer checksum, hard stops before mutations, wrong folder refusal, update I/O recovery, uninstall inventory failures');
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
