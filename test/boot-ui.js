'use strict';
const assert = require('node:assert/strict');
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tweaks-boot-ui-'));
const mode = process.env.BOOT_CASE || 'preview';
const marker = path.join(tmp, 'boot-popup-shown');
app.setPath('userData', tmp);
fs.writeFileSync(path.join(tmp,'settings.json'), JSON.stringify({autoCheck:false,trayAsked:true,bootPopup:mode !== 'off',lang:mode === 'fresh' ? 'ar' : 'en'}));
const errors = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg) => { if (level >= 3) errors.push(msg); });
  wc.on('did-fail-load', (_ev, code, desc) => errors.push('load fail: ' + desc));
});
if (mode !== 'preview') {
  process.argv.push('--boot-popup');
  require('../lib/win').isWin = true; // Only the host integration test; no Windows operations run.
  const boot = require('../lib/boot');
  const wait = boot.waitForBoot;
  boot.waitForBoot = (opts) => wait({ ...opts, read: async () => ({bootId:'98765', secs:mode === 'fresh' ? 29 : null}), delays: [0,0] });
  if (mode === 'duplicate') fs.writeFileSync(marker,'98765');
}
require('../main');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const snap = async (name, w) => { if (process.env.BOOT_SHOTS) { await sleep(350); fs.writeFileSync(path.join(process.env.BOOT_SHOTS, name + '.png'), (await w.capturePage()).toPNG()); } };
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
    await wc.executeJavaScript("delete window.__mock; state.boot.settings.lang='en'; applyLang(); go('settings'); void 0");
    await wc.executeJavaScript("[...document.querySelectorAll('#main button')].find(b=>b.textContent===T('bootPreview')).click(); void 0");
    const p = await until(() => pop()?.isVisible() && pop(), 'preview shown');
    assert.equal(await p.webContents.executeJavaScript("document.querySelector('#sample').textContent"), 'Preview · Sample');
    assert.match(await p.webContents.executeJavaScript('document.body.innerText'),/Example startup time\s+27 seconds/);
    assert.ok(!fs.existsSync(marker));
    await snap('tweaks-startup-preview-real', p);
    await p.webContents.executeJavaScript("document.querySelector('#open').click(); void 0");
    await until(() => !pop(), 'review app opened and preview closed');
    assert.equal(await wc.executeJavaScript('state.page'),'startup');
    assert.equal(BrowserWindow.getAllWindows().length,1);
    finish(); return app.exit(process.exitCode);
  }
  const p = await until(() => pop()?.isVisible() && pop(), 'sign-in card shown');
  assert.equal(fs.readFileSync(marker,'utf8'),'98765');
  const text = await p.webContents.executeJavaScript('document.body.innerText');
  if (mode === 'fresh') {
    assert.match(text,/(?:٢٩|29) ثانية/);
    assert.equal(await p.webContents.executeJavaScript('document.documentElement.dir'),'rtl');
  } else {
    assert.match(text,/Startup time unavailable/);
    assert.doesNotMatch(text,/\d+ seconds/);
  }
  assert.equal(await p.webContents.executeJavaScript("document.querySelector('#card').scrollHeight <= innerHeight - 8"),true);
  await snap('tweaks-startup-'+mode+'-real',p);
  passed = true;
  await until(() => !pop(), 'card auto-close after display');
})().catch((e) => { finish(e); app.exit(process.exitCode); });
setTimeout(() => { finish(Error('timeout')); app.exit(process.exitCode); },18000).unref();
