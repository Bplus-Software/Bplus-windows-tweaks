'use strict';
const {app, BrowserWindow} = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const win = require('../lib/win');
if (!win.isWin || process.env.GITHUB_ACTIONS !== 'true') throw Error('Use only on a disposable Windows GitHub Actions runner');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-startup-qa-'));
const key = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;
const name = 'Bplus Startup read fixture ' + randomUUID();
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile,'settings.json'), JSON.stringify({autoCheck:false, trayAsked:true, fdCtx:false, lang:'en'}));
require('../lib/shred').ctxSet = async () => false;
require('../main');
async function until(f,label) { for(let i=0;i<220;i++){ if(await f())return; await new Promise(r=>setTimeout(r,150)); } throw Error('Timed out: '+label); }
let created = false;
app.whenReady().then(async () => {
  assert.equal(await win.regGet(key,name),null);
  created = await win.regSet(key,name,'REG_SZ',String.raw`C:\Bplus-Startup-QA-Never-Run.exe`);
  assert.equal(created,true);
  await until(()=>BrowserWindow.getAllWindows().length>0,'app window');
  const wc=BrowserWindow.getAllWindows()[0].webContents, js=s=>wc.executeJavaScript(s);
  const btn=label=>js(`[...document.querySelectorAll('#main button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click(); void 0`);
  const shown=()=>js(`Array.from(document.querySelectorAll('#main .list .item b')).some(x=>x.textContent===${JSON.stringify(name)})`);
  await until(()=>js("typeof state!=='undefined' && !!state.boot").catch(()=>false),'app initialization');
  await js("go('startup'); void 0");
  await until(shown,'real HKCU entry in Common programs');
  const items=await js("window.api.invoke('startup:list')");
  assert.ok(items.some(item=>item.name===name && item.enabled===true));
  assert.ok(items.every(item=>item.id.toLowerCase()!=='hkcu|bpluswindowstweaksbootpopup'));
  await btn('Advanced');
  await until(()=>js("!!document.querySelector('#main .tw-panel')"),'Advanced tab');
  const advanced=await js("window.api.invoke('startup:inventory')");
  assert.equal(advanced.error,undefined); assert.equal(advanced.taskError,false); assert.equal(advanced.serviceError,false);
  assert.ok(Array.isArray(advanced.tasks)); assert.ok(Array.isArray(advanced.services)); assert.ok(advanced.services.length>0);
  assert.ok(await js("document.querySelectorAll('#main .tw-items .tw-item').length")>0);
  await btn('Common programs'); await until(shown,'return to Common programs');
  console.log('PASS Windows Startup UI: real HKCU list, Task Scheduler and automatic services. Source-only; no installer built, uploaded or executed.');
}).catch(err=>{ console.error(err); process.exitCode=1; }).finally(async()=>{
  if(created && (!await win.regDelete(key,name) || await win.regGet(key,name)!==null)){ console.error('Fixture registry cleanup failed'); process.exitCode=1; }
  if(!process.exitCode) console.log('PASS fixture cleanup and native smoke completion');
  app.exit(process.exitCode || 0);
});
