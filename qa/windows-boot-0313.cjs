'use strict';
const assert = require('node:assert/strict');
const boot = require('../lib/boot');
const win = require('../lib/win');
const fs = require('node:fs');
const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const name = 'BplusWindowsTweaksBootPopup';
const exe = process.env.TWEAKS_QA_EXE;
(async () => {
  assert.ok(win.isWin && exe && fs.existsSync(exe) && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_TEMP, 'requires disposable Windows CI');
  assert.equal(await boot.registration(exe), 'missing');
  assert.equal(await win.regGet(key,name),null);
  try {
    assert.deepEqual(await boot.setRegistration(exe,true),{ok:true,status:'registered'});
    assert.ok(await win.regSet(key,name,'REG_BINARY','030000000000000000000000'));
    assert.equal(await boot.registration(exe),'disabled');
    assert.deepEqual(await boot.setRegistration(exe,true),{ok:true,status:'disabled'});
    assert.equal((await win.regGet(key,name)).data.toLowerCase(),'030000000000000000000000');
    assert.deepEqual(await boot.setRegistration(exe,false),{ok:true,status:'missing'});
    console.log('PASS native Windows HKCU registration, preserved disabled setting, removed launch entry on opt-out');
  } finally {
    await boot.setRegistration(exe,false);
    await win.regDelete(key,name);
  }
  const reading=await boot.bootInfo();
  assert.ok(reading.bootId, 'native Windows boot id unavailable');
  console.log('PASS native Windows boot identity; ' + (reading.secs == null ? 'no matching Event 100 reading (missing time is expected on Server)' : 'matching native Event 100 time read'));
})().catch(e=>{console.error(e);process.exitCode=1});
