'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), os = require('node:os'), P = require('node:path');
const cleaner = require('../lib/clean'), win = require('../lib/win'), legacy = require('../lib/registry'), registry = require('../lib/registry-review'), temp = require('../lib/temp-review');
const err = (code) => Object.assign(new Error(code), {code});
const scope = {sid:'S-1-5-21-1', profile:'C:\\Users\\Example', drives:['C:\\']};
const gone = scope.profile + '\\Fixture\\Gone.exe', present = scope.profile + '\\Fixture\\Present.exe';
const run = (name, data) => ({group:'run', name, data, kind:'String'});
const absent = {status:'absent', items:[]}, reread = (items) => ({status:'read', items});
async function test() {
  // Windows Temp is inside AppData, intentionally excluded from duplicate scans.
  const fixtureRoot = process.platform === 'win32' ? os.homedir() : os.tmpdir();
  const base = await fs.mkdtemp(P.join(fixtureRoot,'BplusTweaksCoverage-'));
  assert.equal(cleaner.dupExcluded(base), false, 'test fixture must be outside excluded system/app-data paths');
  const originalPs = win.ps;
  try {
    const E = { LOCALAPPDATA:base, SystemRoot:base, USERPROFILE:base, APPDATA:base, ProgramData:base, TEMP:P.join(base,'Temp') };
    const explorer = P.join(base,'Microsoft','Windows','Explorer');
    await fs.mkdir(explorer,{recursive:true});
    const target = (id) => cleaner.buildTargets(E).find((t) => t.id === id);
    const thumb = async (api = fs) => (await cleaner.scan(['clean'],()=>{},E,{only:['thumbs'], api})).items[0];
    assert.equal((await thumb()).info.status,'empty');
    const cache = P.join(explorer,'thumbcache_32.db'); await fs.writeFile(cache,'12 KB would fit here');
    await fs.writeFile(P.join(explorer,'keep.txt'),'not a thumbnail');
    const found = await thumb(); assert.equal(found.info.status,'found'); assert.equal(found.count,1); assert.equal(found.info.checked,2); assert.equal(found.info.excluded,1);
    const denied = { ...fs, opendir: async (p) => { if (p === explorer) throw err('EACCES'); return fs.opendir(p); } };
    assert.equal((await thumb(denied)).info.status,'unavailable');
    assert.equal((await thumb({...fs,lstat:async(p)=>{if(p===cache) throw err('EACCES');return fs.lstat(p);}})).info.status,'partial');
    assert.equal((await cleaner.scanTarget({...target('thumbs'), roots:[P.join(base,'nope')]})).info.status,'absent');
    const bin = async (x) => { win.ps = async () => x; return (await cleaner.scan(['clean'],()=>{},E,{only:['recycle']})).items[0]; };
    assert.equal((await bin({ok:false,out:''})).info.status,'unavailable');
    assert.equal((await bin({ok:true,out:'bad input,0'})).info.status,'unavailable');
    assert.equal((await bin({ok:true,out:'0,0'})).info.status,'empty');
    assert.equal((await bin({ok:true,out:'4096,1'})).info.status,'found');
    const priv = async (readRegistry) => (await cleaner.scan(['privacy'],()=>{},E,{only:['typed_paths','clipboard'],readRegistry})).items;
    assert.deepEqual((await priv(async () => absent)).map(x=>x.info.status),['absent','action']);
    assert.deepEqual((await priv(async () => ({status:'failed',items:[]}))).map(x=>x.info.status),['unavailable','action']);
    assert.equal((await priv(async () => reread([{name:'url1'},{name:'MRUList'}])))[0].count,1);
    const dup = P.join(base,'dup'); await fs.mkdir(dup); const D=()=>cleaner.scanDuplicates({}, {roots:[dup],mode:'deep'});
    assert.equal((await D()).info.status,'empty');
    await fs.writeFile(P.join(dup,'first.bin'), Buffer.alloc(1048576,10)); await fs.writeFile(P.join(dup,'second.bin'), Buffer.alloc(1048576,10));
    await fs.writeFile(P.join(dup,'small.bin'), 'skip'); const pairs = await D(); assert.equal(pairs.groups.length,1); assert.equal(pairs.info.excluded,1); assert.equal(pairs.info.status,'found');
    assert.equal((await cleaner.scanDuplicates({}, {roots:[dup], mode:'deep',api:{...fs,opendir:async()=>{throw err('EACCES');}}})).info.status,'unavailable');
    await fs.mkdir(E.TEMP); await fs.writeFile(P.join(E.TEMP,'eligible.tmp'),'sample');
    const temps = temp.target('user',E,P), sample = await temp.scan(temps,{now:()=>Date.now()+2*86400000});
    assert.equal(sample.checked,1); assert.equal(sample.files.size,1); assert.equal((await temp.scan(temps)).recent,1);
    const verifyCoverage = async (state, w, broken) => registry.scan({missing:async(p)=>state(p)==='missing',
      call:async()=>({...scope, failed:[], items:w}),
      diagnostic:()=>legacy.scan({state,read:async(k,mode)=>{
        if (k.startsWith('HKCU') && k.endsWith('\\Run')) return reread(w.map(({name,data})=>({name,data})));
        if (mode === 'app') return k.startsWith('HKLM') && broken ? null : reread([{Key:k+'\\Fixture.exe',Def:present}]);
        if(k.endsWith('SharedDLLs')) return reread([{name:'C:\\Tests\\gone.dll'}]);
        return absent;
      }})});
    const state = (p) => p ? p === present ? 'present' : 'missing' : 'excluded';
    const out = await verifyCoverage(state,[run('gone',`"${gone}" -q`),run('present',present),run('relative','runner.exe')],true);
    assert.equal(out.partial,true); assert.equal(out.categories.app_paths.failed,true); assert.equal(out.categories.run_broken.checked,3); assert.equal(out.categories.run_broken.excluded,1); assert.equal(out.categories.run_broken.eligible,1); assert.equal(out.categories.run_broken.readOnly,0); assert.equal(out.categories.shared_dlls.readOnly,1); assert.deepEqual(out.items.map(x=>x.eligible),[true,false]);
    const empty = await verifyCoverage((p)=>p?'present':'excluded',[],false); assert.equal(empty.partial,false); assert.equal(empty.items.length,0); assert.equal(empty.categories.muicache.absent,1);
    assert.equal((await registry.scan({call:async()=>null,diagnostic:async()=>({items:[],stats:{}})})).error,'twRegScanFailed');
    assert.equal(legacy.pathState(gone,{statSync:()=>({isDirectory:()=>true}),lstatSync:()=>{throw err('EACCES');}}),'failed');
    assert.equal(legacy.pathState(gone,{statSync:()=>({isDirectory:()=>true}),lstatSync:()=>{throw err('ENOENT');}}),'missing');
    assert.equal(await fs.readFile(cache,'utf8'),'12 KB would fit here');
    console.log('PASS: positive, real empty, absent, blocked and incomplete fixture scans; Recycle Bin errors, privacy/manual action, duplicate thresholds, Temp ages and Registry report-only/eligibility. No delete actions called.');
  } finally { win.ps = originalPs; await fs.rm(base,{recursive:true,force:true}); }
}
test().catch((e)=>{console.error(e);process.exitCode=1;});
