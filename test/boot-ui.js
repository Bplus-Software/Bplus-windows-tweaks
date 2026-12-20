'use strict';
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
app.setVersion(require('../package.json').version + '-local-review');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tweaks-boot-ui-'));
const mode = process.env.BOOT_CASE || 'preview';
const marker = path.join(tmp, 'boot-popup-shown'), trace = path.join(tmp, 'boot-popup-status.json');
const fresh = ['fresh','fresh-en','fresh-mixed'].includes(mode);
const windowsLang = ['fresh','fresh-mixed'].includes(mode) ? 'ar-EG' : 'en-US';
const winBoot = String(Date.now() - 90000), actualSession='S-1-5-5-0-42';
app.setPath('userData', tmp);
fs.writeFileSync(path.join(tmp,'settings.json'), JSON.stringify({autoCheck:false,trayAsked:true,bootPopup:mode !== 'off',lang:mode === 'fresh' ? 'auto' : 'en',theme:mode === 'fresh-en' ? 'light' : 'dark'}));
const errors = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg) => { if (level >= 3) errors.push(msg); });
  wc.on('did-fail-load', (_ev, code, desc) => errors.push('load fail: ' + desc));
});
if (mode !== 'preview') {
  process.argv.push('--boot-popup');
  require('../lib/win').isWin = true; // Only the host integration test; no Windows operations run.
  const boot = require('../lib/boot');
  require('../lib/boot-card').readDevice = async () => mode === 'missing' ? { windowsLang } : { windowsLang, cpuMHz:3200, ramBytes:17179869184 };
  const wait = boot.waitForBoot;
  boot.waitForBoot = (opts) => wait({ ...opts, read: async () => ({bootId:winBoot, secs:mode === 'missing' ? null : 29, mainSecs:21, postSecs:8}), session: async () => actualSession, delays: [0,0] });
  if (mode === 'duplicate' || mode === 'relogin') fs.writeFileSync(marker,JSON.stringify({bootId:winBoot,identity:boot.popupIdentity(winBoot,mode === 'duplicate' ? actualSession : 'S-1-5-5-0-41')}));
}
require('../main');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const snap = async (name, w, rect) => { if (process.env.BOOT_SHOTS) { await sleep(350); fs.writeFileSync(path.join(process.env.BOOT_SHOTS, name + '.png'), (await w.capturePage(rect)).toPNG()); } };
const pop = () => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/boot.html'));
const until = async (pred, desc) => {
  for (let i=0; i<80; i++) { const v = await pred(); if (v) return v; await sleep(100); }
  throw Error('Timed out: ' + desc);
};
const finish = (e) => { if (e) errors.push(e.stack || String(e)); console.log(errors.length ? errors.join('\n') : 'BOOT UI OK: ' + mode); process.exitCode = errors.length ? 1 : 0; fs.rmSync(tmp,{recursive:true,force:true}); };
let passed = false;
app.on('will-quit', (e) => {
  if (mode === 'preview') return;
  e.preventDefault(); // Inspect final state before exiting the test harness.
  if (mode === 'off' || mode === 'duplicate') {
    if (mode === 'duplicate' && JSON.parse(fs.readFileSync(trace,'utf8')).phase !== 'alreadyShown') errors.push('Duplicate trace not recorded');
    if (mode === 'off' && fs.existsSync(trace)) errors.push('Opted-out helper wrote trace');
    if (BrowserWindow.getAllWindows().length) errors.push('Popup unexpectedly created');
    passed = true;
  }
  if (!passed) errors.push('Popup quit before successful UI check');
  finish(); app.exit(process.exitCode);
});
(async () => {
  await app.whenReady();
  if (['off','duplicate'].includes(mode)) return;
  if (mode === 'preview') {
    const w = await until(() => BrowserWindow.getAllWindows()[0], 'main window');
    const wc = w.webContents;
    await until(() => wc.executeJavaScript("typeof state !== 'undefined' && !!state.boot"), 'renderer');
    for (const lang of ['en','ar']) {
      await wc.executeJavaScript(`state.boot.settings.lang='${lang}'; applyLang(); window.__calls=[]; window.__mock=(ch)=>{ window.__calls.push(ch); if(ch==='apps:list')return [{id:'sample',name:'Firefox',version:'Example',publisher:'Mozilla'}]; return null; }; go('apps'); void 0`);
      await until(() => wc.executeJavaScript("document.querySelector('#main .item button')?.textContent"), 'example app row');
      const label = await wc.executeJavaScript("document.querySelector('#main .item button').click(); document.querySelector('#modalBtns button:not(.sec)').textContent");
      assert.equal(label,lang === 'ar' ? 'فتح أداة الإزالة' : 'Open uninstaller');
      await snap('tweaks-confirm-real-'+lang,w);
      await wc.executeJavaScript("document.querySelector('#modalBtns .sec').click(); void 0");
      assert.equal(await wc.executeJavaScript("window.__calls.includes('apps:uninstall')"),false);
    }
    await wc.executeJavaScript(`state.boot.settings.lang='en'; applyLang(); window.__mock=(ch)=>ch==='apps:list'?[{id:'edge-fixture',name:'Microsoft Edge',version:'Example',sizeKB:2516582,publisher:'Microsoft Corporation',uninstallAvailability:'unverifiedEdge'}]:null; go('apps'); void 0`);
    await until(() => wc.executeJavaScript("!!document.querySelector('.edgeInventory')"), 'Edge guard shown');
    const edge = await wc.executeJavaScript("(() => { const row=document.querySelector('.edgeInventory'); return { text:row.innerText, hasAction:!!row.querySelector('button,.spin') }; })()");
    assert.match(edge.text,/Windows lists Edge/); assert.match(edge.text,/Windows estimate/); assert.equal(edge.hasAction,false);
    await snap('tweaks-followup-edge',w,{x:210,y:69,width:894,height:243});
    await wc.executeJavaScript(`state.boot.isWin=true; state.boot.settings.bootPopup=true; window.__mock=(ch)=>ch==='boot:status'?{status:'registered',trace:{phase:'shownNoReading',at:Date.now()}}:null; go('settings'); void 0`);
    await until(() => wc.executeJavaScript("document.querySelector('#main').innerText.includes('Last automatic card')"), 'startup trace shown');
    await wc.executeJavaScript("[...document.querySelectorAll('#main h3')].find(e=>e.textContent===T('bootTitle')).scrollIntoView({block:'center'}); void 0");
    const settingsClip = await wc.executeJavaScript("(() => {const p=[...document.querySelectorAll('#main h3')].find(e=>e.textContent===T('bootTitle')).parentElement.getBoundingClientRect(); return {x:Math.floor(p.x-8),y:Math.floor(p.y-8),width:Math.ceil(p.width+16),height:Math.ceil(p.height+16)};})()");
    await snap('tweaks-followup-boot-status',w,settingsClip);
    await wc.executeJavaScript("delete window.__mock; state.boot.isWin=false; state.boot.settings.lang='en'; applyLang(); go('settings'); void 0");
    await wc.executeJavaScript("[...document.querySelectorAll('#main button')].find(b=>b.textContent===T('bootPreview')).click(); void 0");
    const p = await until(() => pop()?.isVisible() && pop(), 'preview shown');
    assert.equal(await p.webContents.executeJavaScript("document.querySelector('#sample').textContent"), 'Preview · Sample');
    assert.match(await p.webContents.executeJavaScript('document.body.innerText'),/Example startup time\s+27 sec/);
    assert.ok(!fs.existsSync(marker)); assert.ok(!fs.existsSync(trace));
    await snap('tweaks-startup-preview-real', p);
    await p.webContents.executeJavaScript("document.querySelector('#open').click(); void 0");
    await until(() => !pop(), 'review app opened and preview closed');
    assert.equal(await wc.executeJavaScript('state.page'),'startup');
    assert.equal(BrowserWindow.getAllWindows().length,1);
    finish(); return app.exit(process.exitCode);
  }
  const p = await until(() => pop()?.isVisible() && pop(), 'sign-in card shown');
  const seen = JSON.parse(fs.readFileSync(marker,'utf8'));
  assert.equal(seen.identity, require('../lib/boot').popupIdentity(winBoot,actualSession));
  assert.equal(JSON.parse(fs.readFileSync(trace,'utf8')).phase, fresh ? 'shownWithReading' : 'shownNoReading');
  const text = await p.webContents.executeJavaScript('document.body.innerText');
  if (fresh) {
    assert.match(text,mode === 'fresh' ? /(?:٢٩|29) ثانية/ : /29 sec/);
    assert.equal(await p.webContents.executeJavaScript('document.documentElement.dir'),mode === 'fresh' ? 'rtl' : 'ltr');
    assert.match(await p.webContents.executeJavaScript("document.querySelector('#mainSecs').textContent"),mode === 'fresh' ? /٢١/ : /21 sec/);
    assert.match(await p.webContents.executeJavaScript("document.querySelector('#postSecs').textContent"),mode === 'fresh' ? /٨/ : /8 sec/);
    assert.match(await p.webContents.executeJavaScript("document.querySelector('#cpu').textContent"),mode === 'fresh' ? /٣٫٢٠/ : /3.20 GHz/);
    assert.match(await p.webContents.executeJavaScript("document.querySelector('#ram').textContent"),mode === 'fresh' ? /١٦/ : /16 GiB/);
  } else {
    assert.match(text,/Startup time unavailable/);
    assert.doesNotMatch(text,/\d+ sec/);
    assert.equal(await p.webContents.executeJavaScript("document.querySelector('#mainSecs').textContent"),'Not available');
    assert.equal(await p.webContents.executeJavaScript("!!document.querySelector('.mid svg')"),false);
  }
  const wa = require('electron').screen.getPrimaryDisplay().workArea, b = p.getBounds();
  assert.equal(b.x, windowsLang.startsWith('ar') ? wa.x + 12 : wa.x + wa.width - b.width - 12);
  assert.ok(b.y >= wa.y && b.y + b.height < wa.y + wa.height);
  assert.equal(await p.webContents.executeJavaScript("document.querySelector('#card').scrollHeight <= innerHeight"),true);
  await snap('tweaks-startup-'+mode+'-real',p);
  passed = true;
  await until(() => !pop(), 'card auto-close after display');
})().catch((e) => { finish(e); app.exit(process.exitCode); });
setTimeout(() => { finish(Error('timeout')); app.exit(process.exitCode); },18000).unref();
