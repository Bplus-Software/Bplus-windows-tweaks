'use strict';
// Optional real Windows checks. Only create/modify files and a uniquely named HKCU value owned by this fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs').promises;
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const native = require('../lib/win');
const tune = require('../lib/tune');
const reg = require('../lib/registry-review');
const temp = require('../lib/temp-review');
const boot = require('../lib/boot');
(async () => {
  if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) throw Error('Only run on a disposable Windows QA runner');
  const health = await tune.driveHealth(), drives = await tune.volumes(), advanced = await tune.startupInventory();
  assert.ok(Array.isArray(health.drives), JSON.stringify(health));
  assert.ok(Array.isArray(drives.items) && drives.items.length > 0, JSON.stringify(drives));
  assert.ok(Array.isArray(advanced.services) && advanced.services.length > 0 && !advanced.serviceError, JSON.stringify(advanced).slice(0,300));
  assert.ok(Array.isArray(advanced.tasks) && !advanced.taskError, JSON.stringify(advanced).slice(0,300));
  const phase = await boot.bootInfo(8000, true);
  console.log('PASS read-only Windows disks, volumes, scheduled tasks, automatic services; current boot reading:', phase.secs === null ? 'not available' : 'reported');
  const scopeRead = await reg.pscall({mode:'scan'});
  assert.ok(scopeRead?.sid && scopeRead.profile && scopeRead.drives.length);
  const suffix = crypto.randomUUID();
  const folder = await fs.mkdtemp(path.join(scopeRead.profile, 'TweaksQA-'));
  const file = path.join(folder, 'missing.exe');
  const key = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache';
  const name = file + '.FriendlyAppName';
  const value = 'B+ test قيمة ' + suffix;
  assert.equal(await native.regSet(key, name, 'REG_SZ', value), true);
  try {
    const reviewed = await reg.scan({diagnostic:async () => ({items:[],stats:{}})});
    const x = reviewed.items.find((i) => i.name === name);
    assert.ok(x?.eligible, 'expected exact fixture to qualify');
    assert.equal(x.data, value);
    const [r] = await reg.remove([x], reviewed.scope, folder);
    assert.equal(r.status, 'removed', JSON.stringify(r));
    assert.equal(await native.regGet(key, name), null);
    assert.equal((await reg.restore(folder, r.backup)).status, 'restored');
    assert.equal((await reg.restore(folder, r.backup)).status, 'present');
    assert.equal(await native.regSet(key, name, 'REG_SZ', 'newer fixture'), true);
    assert.equal((await reg.restore(folder, r.backup)).status, 'changed');
    console.log('PASS real Windows HKCU Unicode value scan, verification, exact backup, deletion, restoration and no overwrite (isolated fixture only)');
  } finally { assert.equal(await native.regDelete(key, name), true); await fs.rm(folder, {recursive:true,force:true}); }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'TweaksTempQA-'));
  try {
    await fs.writeFile(path.join(root,'reviewed.tmp'),'fixture');
    const t = {scope:'user',root,age:1}, now = () => Date.now()+3*86400000;
    const r = await temp.scan(t,{now});
    if (r.error) console.log('Windows fixture paths', JSON.stringify({ root, canonical: await fs.realpath(root) }));
    assert.ok(!r.error && r.files.size === 1, JSON.stringify(r));
    assert.equal((await temp.clean(r,[...r.files.keys()],{now})).deleted,1);
    assert.ok((await fs.stat(root)).isDirectory());
    console.log('PASS real Windows Temp checks and removal (disposable fixture only)');
  } finally { await fs.rm(root,{recursive:true,force:true}); }
})().catch(e => { console.error(e); process.exitCode = 1; });
