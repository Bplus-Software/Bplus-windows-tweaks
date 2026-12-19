'use strict';
// Source-only; run on a disposable, dedicated GitHub Actions Windows job only.
// This never runs an uninstaller, edits a real application key, writes to the
// Recycle Bin, invokes cleanup IPC, or installs any binary.
const assert = require('node:assert/strict');
const fs = require('node:fs').promises;
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const win = require('../lib/win');
const legacy = require('../lib/registry');
const review = require('../lib/registry-review');
const clean = require('../lib/clean');

async function main() {
  assert.equal(process.platform, 'win32', 'Windows runner required');
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Disposable GitHub Actions runner required');
  assert.equal(process.env.BPLUS_CLEANER_QA_DISPOSABLE, '1', 'The dedicated job must intentionally opt in');
  assert.match(process.env.USERPROFILE || '', /^[a-z]:\\[^\\]/i);
  const profile = process.env.USERPROFILE;
  const id = 'BplusTweaksCleanerQA-' + randomUUID();
  const sub = 'Software\\' + id, root = 'HKCU\\' + sub, fixtureFolder = path.join(profile, id);
  const present = path.join(fixtureFolder, 'present.exe'), gone = path.join(fixtureFolder, 'missing.exe');
  const fixtureName = 'BplusSyntheticGone', presentName = 'BplusSyntheticPresent';
  const reg = async (...args) => (await win.run('reg.exe', args)).ok;
  const addKey = (k) => reg('add', k, '/f');
  const put = (k, name, type, data) => reg('add', k, ...(name ? ['/v',name] : ['/ve']), '/t', type, '/d', data, '/f');
  const rawCall = win.psJson;
  let madeFolder = false, madeKey = false;
  let comStatus;
  try {
    assert.equal((await legacy.readRegistry(root)).status, 'absent');
    await fs.mkdir(fixtureFolder); madeFolder = true;
    await fs.writeFile(present, 'synthetic text, never executed', { flag:'wx' });
    assert.equal(await addKey(root), true); madeKey = true;
    for (const k of ['RunFixture','EmptyFixture','CacheFixture','AppsFixture','UninstallFixture','OpenWithFixture']) {
      const child = root+'\\'+k;
      assert.equal(await addKey(child),true);
      // reg.exe can create an actual default value with an otherwise empty key.
      // Remove that value only inside the new fixture so empty really means no values.
      await reg('delete',child,'/ve','/f');
    }
    assert.equal(await put(root+'\\RunFixture', fixtureName,'REG_SZ',gone),true);
    assert.equal(await put(root+'\\RunFixture', presentName,'REG_SZ',present),true);
    assert.equal(await put(root+'\\RunFixture', 'BplusSyntheticExpand','REG_EXPAND_SZ','%BPLUS_CLEANER_QA_UNKNOWN%\\skip.exe'),true);
    assert.equal(await put(root+'\\AppsFixture\\Synthetic.exe', null,'REG_SZ',gone),true);
    assert.equal(await put(root+'\\UninstallFixture\\Synthetic', 'DisplayName','REG_SZ','BplusSyntheticExample'),true);
    assert.equal(await put(root+'\\UninstallFixture\\Synthetic', 'UninstallString','REG_SZ',gone),true);
    assert.equal(await put(root+'\\OpenWithFixture\\Synthetic.exe\\shell\\open\\command',null,'REG_SZ',gone),true);
    assert.equal((await legacy.readRegistry(root+'\\EmptyFixture')).items.length,0);
    assert.equal((await legacy.readRegistry(root+'\\EmptyFixture')).status,'read');
    assert.equal((await legacy.readRegistry(root+'\\NotCreated')).status,'absent');
    assert.equal((await legacy.readRegistry(root+'\\RunFixture')).items.find((r)=>r.name==='BplusSyntheticExpand')?.data,'%BPLUS_CLEANER_QA_UNKNOWN%\\skip.exe');
    assert.equal((await legacy.readRegistry(root+'\\AppsFixture','app')).items[0]?.Def,gone);
    assert.equal((await legacy.readRegistry(root+'\\UninstallFixture','uninstall')).items[0]?.Name,'BplusSyntheticExample');
    assert.equal((await legacy.readRegistry(root+'\\OpenWithFixture','open')).items[0]?.Cmd,gone);
    const fakeKey = (key, mode) => {
      if (key.endsWith('\\Run') && key.startsWith('HKCU')) return root+'\\RunFixture';
      if (mode === 'app') return root+'\\AppsFixture';
      if (mode === 'uninstall') return root+'\\UninstallFixture';
      if (mode === 'open') return root+'\\OpenWithFixture';
      return root+'\\NotCreated';
    };
    // Redirect the two hard-coded *read* locations into the disposable subtree
    // before sending the otherwise unchanged production .NET script to Windows.
    const runProductionPolicyAgainstFixture = async (q) => {
      assert.deepEqual(q,{mode:'scan'});
      win.psJson = (script, opt) => rawCall(script
        .replace('Software\\Microsoft\\Windows\\CurrentVersion\\Run', sub+'\\RunFixture')
        .replace('Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache',sub+'\\CacheFixture'),opt);
      try { return await review.pscall(q); } finally { win.psJson = rawCall; }
    };
    // Re-point the test diagnostic data only. No production read destinations or removal code are altered.
    const r = await review.scan({call:runProductionPolicyAgainstFixture,diagnostic:()=>legacy.scan({read:(k,m)=>legacy.readRegistry(fakeKey(k,m),m,rawCall)})});
    assert.equal(r.partial,false);
    assert.ok(r.items.some((x)=>x.name===fixtureName && x.eligible));
    assert.ok(!r.items.some((x)=>x.name===presentName || x.name==='BplusSyntheticExpand'));
    assert.equal(r.categories.run_broken.checked,3);
    assert.equal(r.categories.run_broken.eligible,1);
    assert.ok(r.items.some((x)=>x.cat==='app_paths' && !x.eligible));
    assert.ok(r.items.some((x)=>x.cat==='uninstall_orphan' && !x.eligible));
    assert.ok(r.items.some((x)=>x.cat==='open_with' && !x.eligible));
    console.log('PASS: real Windows registry providers recognized seeded missing/present values, did not expand unresolved REG_EXPAND_SZ, differentiated absent/empty, and kept diagnostic hits report-only.');
    // Query the runner's existing Recycle Bin totals read-only. No items, paths,
    // counts, profile names or machine details are printed. A headless runner may not expose it.
    const {items} = await clean.scan(['clean'],()=>{}, {LOCALAPPDATA:fixtureFolder,APPDATA:fixtureFolder,USERPROFILE:fixtureFolder,TEMP:fixtureFolder,SystemRoot:fixtureFolder,ProgramData:fixtureFolder},{only:['recycle']});
    comStatus = items[0]?.info?.status;
    assert.ok(['found','empty','unavailable'].includes(comStatus), 'Unexpected Recycle Bin status');
    console.log(comStatus==='unavailable' ? 'REVIEW: Windows Shell COM Recycle Bin totals unavailable on this runner; surfaced as unavailable, never empty.' : 'PASS: real Windows Shell COM successfully returned readable Recycle Bin totals.');
  } finally {
    win.psJson = rawCall;
    const keyRemoved = !madeKey || await reg('delete',root,'/f');
    if (madeFolder) await fs.rm(fixtureFolder,{recursive:true,force:true});
    assert.equal(keyRemoved,true,'Cannot remove isolated registry fixture');
    if (madeKey) assert.equal((await legacy.readRegistry(root)).status,'absent','Isolated registry key was not removed');
    if (madeFolder) await assert.rejects(fs.stat(fixtureFolder),{code:'ENOENT'});
    if (madeKey && madeFolder) console.log('PASS: isolated registry subtree and temporary files removed; absence verified.');
  }
}
main().catch((e)=>{
  const line = String(e.stack).match(/windows-cleaner-coverage\.js:(\d+):\d+/)?.[1] || 'unknown';
  const status = s => ['absent','read','failed','found','empty','unavailable','partial'].includes(s) ? s : typeof s === 'boolean' || typeof s === 'number' ? String(s) : typeof s;
  console.error('Windows cleaner smoke failed:', e.name, e.code || '', 'test line', line, 'actual class', status(e.actual), 'expected class', status(e.expected));
  process.exitCode=1;
});
