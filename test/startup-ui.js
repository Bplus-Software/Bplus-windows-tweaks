'use strict';
// Exercise real renderer, preload and main IPC against deterministic Windows read fixtures.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tweaks-startup-ui-'));
app.setPath('userData', root);
fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({autoCheck:false, trayAsked:true, fdCtx:false, lang:'en'}));
const target = process.env.TWEAKS_SOURCE || path.join(__dirname, '..');
const win = require(path.join(target, 'lib/win'));
// Isolate the app's delayed Explorer-menu sync even if this test runs on a Windows runner.
require(path.join(target, 'lib/shred')).ctxSet = async () => false;
const mode = process.env.STARTUP_BASELINE;
const value = data => ({type:'REG_SZ', data});
const reg = String.raw`Software\Microsoft\Windows\CurrentVersion\Run`;
const approved = String.raw`Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`;
const helper = 'BplusWindowsTweaksBootPopup';
const command = String.raw`"C:\Program Files\Bplus Software\Tweaks.exe" --boot-popup`;
const fixture = {
  ['HKCU\\' + reg]: { [mode ? helper : helper.toLowerCase()]: value(command), 'Example Quick Launch': value(String.raw`"C:\Example\QuickLaunch.exe"`) },
  ['HKLM\\' + reg]: { 'Example Sync': value(String.raw`"C:\Example\Sync.exe" --background`) },
  ['HKLM\\' + approved]: { 'Example Sync': {type:'REG_BINARY',data:'030000000000000000000000'} }
};
const psReads = [], regWrites = [];
win.regQuery = async key => fixture[key] || {};
win.regSet = async (...args) => { regWrites.push(args); return false; };
win.regDelete = async (...args) => { regWrites.push(args); return false; };
win.psJson = async script => {
  if (script.includes('MSFT_TaskBootTrigger')) {
    psReads.push('inventory');
    return {tasks:[{name:'Example Sign-in Task',id:'\\Example\\Sign-in',logon:true,enabled:true}],services:[{name:'Example Update Service',id:'ExampleUpdater',delayed:true,running:true}]};
  }
  if (script.includes('Diagnostics-Performance/Operational')) {
    psReads.push('phases');
    return {LastBoot:'2026-12-19T10:42:00.000Z', EventBoot:'2026-12-19T10:42:00.000Z',BootMs:27000,MainMs:16000,PostMs:11000};
  }
  return null;
};
require(path.join(target, 'main'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (probe, label) => {
  for (let i = 0; i < 100; i++) { const result = await probe(); if (result) return result; await sleep(75); }
  throw Error('Timed out: ' + label);
};
function finish(code) { fs.rmSync(root,{recursive:true,force:true}); app.exit(code); }
app.whenReady().then(async () => {
  const w = await until(() => BrowserWindow.getAllWindows()[0], 'app window');
  w.setContentSize(1120, 720);
  const wc = w.webContents;
  const js = s => wc.executeJavaScript(s);
  const page = () => js("document.querySelector('#main').innerText");
  const click = label => js(`[...document.querySelectorAll('#main button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click(); void 0`);
  const snap = async name => {
    if (process.env.TWEAKS_SHOTS) {
      await sleep(150);
      fs.writeFileSync(path.join(process.env.TWEAKS_SHOTS, name + '.png'), (await wc.capturePage()).toPNG());
    }
  };
  await until(async () => js("typeof state !== 'undefined' && !!state.boot").catch(() => false), 'app preload/boot');
  await js("go('startup'); void 0");
  if (mode === 'broken') {
    await until(async () => /BOOT_RUN_NAME is not defined/.test(await page()), 'original 0.3.14 page error');
    console.log('Reproduced the original 0.3.14 UI error from a non-empty registry fixture.');
    return finish(0);
  }
  await until(async () => (await page()).includes('Example Quick Launch'), 'Startup common programs');
  const rows = await js("[...document.querySelectorAll('#main .list .item')].map(r=>[r.querySelector('b').innerText,r.querySelector('input').checked])");
  assert.deepEqual(rows,[['Example Quick Launch',true],['Example Sync',false]]);
  assert.doesNotMatch(await page(), /BOOT_RUN_NAME|BootPopup/i);
  if (mode === 'working') { console.log('0.3.12 displays both common entries and hides the boot helper.'); return finish(0); }
  if (process.env.TWEAKS_SHOTS) await js("const caption=document.createElement('p'); caption.className='muted'; caption.textContent='Test preview · sample Windows entries'; document.querySelector('#main .sub').after(caption); void 0");
  await snap('tweaks-startup-common');
  await click('Advanced');
  await until(async () => (await page()).includes('Example Update Service'), 'Advanced inventory');
  let text = await page();
  assert.match(text, /Example Sign-in Task/); assert.match(text, /27 seconds/); assert.match(text, /16 seconds/); assert.match(text, /11 seconds/);
  assert.doesNotMatch(text, /BOOT_RUN_NAME|Example Quick Launch/);
  await snap('tweaks-startup-advanced');
  await click('Scheduled tasks');
  text = await page(); assert.match(text, /Example Sign-in Task/); assert.doesNotMatch(text, /Example Update Service/);
  await click('Automatic services');
  text = await page(); assert.match(text, /Example Update Service/); assert.doesNotMatch(text, /Example Sign-in Task/);
  await click('Refresh');
  await until(async () => (await page()).includes('Example Update Service'), 'Advanced refresh');
  assert.deepEqual(psReads.sort(), ['inventory','inventory','phases','phases']);
  await click('Common programs');
  assert.match(await page(), /Example Quick Launch/);
  assert.deepEqual(regWrites, []);
  console.log('Real Electron IPC: both Startup tabs, enabled/disabled entries, hidden popup helper, task/service filters, boot phases and refresh. No registry writes.');
  finish(0);
}).catch(e => { console.error(e); finish(1); });
setTimeout(() => {console.error('Startup UI timed out'); finish(1);}, 20000).unref();
