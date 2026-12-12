'use strict';
// Launch smoke check: run with  xvfb-run -a npx electron --no-sandbox test/smoke.js  (host Linux, no Windows features).
// Starts the real main.js, opens every page, then runs the right-click small window flow against a temp file. Prints errors and exits non-zero on any.
const { app, BrowserWindow } = require('electron');
app.setVersion(require('../package.json').version);
const path = require('path'), fs = require('fs'), os = require('os');
const errors = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
const UD = process.env.SMOKE_UD || path.join(tmp, 'ud'); app.setPath('userData', UD);
if (!process.env.SMOKE_UD) { fs.mkdirSync(UD, { recursive: true }); fs.writeFileSync(path.join(UD,'settings.json'), JSON.stringify({autoCheck:false,trayAsked:true})); }
const fdargs = require('../lib/fdargs'); const realParse = fdargs.parse;
const target = path.join(tmp, 'victim', 'a.txt'); fs.mkdirSync(path.dirname(target)); fs.writeFileSync(target, 'x');
const MODE = process.env.SMOKE_MODE || 'main';
const scanDir = path.join(tmp, 'scandir'); if (process.env.SMOKE_FD === 'scan') { fs.mkdirSync(scanDir); fs.writeFileSync(path.join(scanDir, 'eicar.com'), require('../lib/vscan').EICAR); fs.writeFileSync(path.join(scanDir, 'fine.txt'), 'hello'); }
fdargs.parse = (argv) => ((MODE === 'fd' || (MODE === 'second-fdfirst' && argv === process.argv)) ? [{ mode: process.env.SMOKE_FD || 'force', path: process.env.SMOKE_FD === 'scan' ? scanDir : target }] : realParse(argv));
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (_ev, level, msg, line, src) => { if (level >= 3) errors.push('console: ' + msg + ' @' + path.basename(src || '') + ':' + line); });
  wc.on('render-process-gone', (_ev, d) => errors.push('render gone: ' + d.reason));
  wc.on('did-fail-load', (_ev, code, desc) => errors.push('load fail: ' + desc));
});
process.on('uncaughtException', (e) => errors.push('main uncaught: ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => errors.push('main unhandled: ' + (e && e.stack || e)));
require('../main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (extra) => { if (extra === 'TIMEOUT') errors.push('timeout'); console.log(extra || ''); console.log(errors.length ? 'SMOKE FAIL\n' + errors.join('\n') : 'SMOKE OK'); fs.rmSync(tmp, { recursive: true, force: true }); app.exit(errors.length ? 1 : 0); };
setTimeout(() => finish('TIMEOUT'), 40000); errors.push = ((o) => (...a) => { console.log('ERR', a[0]); return o.apply(errors, a); })(errors.push);
(async () => {
  await app.whenReady(); await sleep(3500); console.log('windows', BrowserWindow.getAllWindows().length);
  const wins = BrowserWindow.getAllWindows();
  if (MODE === 'child') return;
  if (MODE === 'second' || MODE === 'second-fdfirst') { // second launches while the first runs: right-click opens only a small window; a plain launch shows the main window
    const { spawn } = require('child_process'); const launch = (args) => new Promise((r) => { const c = spawn(process.execPath, ['--no-sandbox', '--disable-gpu', __filename, ...args], { env: { ...process.env, SMOKE_MODE: 'child', SMOKE_UD: UD }, stdio: 'ignore' }); c.on('exit', r); setTimeout(() => { try { c.kill(); } catch (e) {} r(-1); }, 15000); });
    const titles = () => BrowserWindow.getAllWindows().map((w) => w.getTitle() + '|' + w.webContents.getURL().split('?')[0].split('/').pop());
    const before = titles();
    if (MODE === 'second') { await launch(['--force-delete', 'C:\\Users\\x\\a.txt', 'C:\\Users\\x\\b.txt']); await sleep(2500); const mid = titles(); await launch(['--secure-wipe', 'C:\\Users\\x\\c.txt']); await sleep(2500); const after = titles(); if (mid.length !== before.length + 1) errors.push('right-click did not open exactly one small window'); if (after.length !== mid.length + 1) errors.push('wipe window missing'); return finish(JSON.stringify({ before, mid, after })); }
    await launch([]); await sleep(2500); const after = titles(); if (!after.some((x) => /index\.html/.test(x))) errors.push('plain launch did not open the main window'); return finish(JSON.stringify({ before, after }));
  }
  if (MODE === 'shot') { // screenshot of the problems page with mocked results, to inspect the layout (found / ok / could not tell / after a fix)
    const wc = wins[0].webContents; const out = process.env.SMOKE_SHOT || '/tmp/problems.png';
    await wc.executeJavaScript(`window.__mock = (ch, id) => { if (ch === 'pb:list') return [{id:'slow',adv:false,admin:false},{id:'disk',adv:false,admin:false},{id:'net',adv:false,admin:false},{id:'audio',adv:false,admin:true},{id:'bt',adv:false,admin:true},{id:'print',adv:false,admin:true},{id:'icons',adv:false,admin:false},{id:'search',adv:true,admin:true}];
      if (ch === 'pb:check') return id === 'slow' ? {id, found:true, facts:[{k:'startup',p:{n:14}},{k:'mem',p:{n:91}}]} : id === 'disk' ? {id, found:false, facts:[{k:'junk',p:{n:120}}]} : id === 'net' ? {id, found:true, facts:[{k:'pingOk'},{k:'dnsFail'}]} : id === 'audio' ? {id, found:false, unknown:true, facts:[]} : id === 'bt' ? {id, found:false, unknown:true, facts:[{k:'svcMissing'}]} : id === 'print' ? {id, found:true, facts:[{k:'svcRunning'},{k:'jobs',p:{n:3}}]} : id === 'icons' ? {id, found:true, facts:[{k:'cache',p:{n:12}}]} : {id, found:false, facts:[{k:'svcRunning'}]};
      if (ch === 'pb:fix') return {id, ok:true, steps:[{k:'iconsCleared',ok:true,p:{n:4,bad:0}},{k:'explorerBack',ok:true}]};
      return null; }; go('problems')`); await sleep(800);
    await wc.executeJavaScript("[...document.querySelectorAll('#main .card .pb-it')].forEach((r)=>r.querySelector('button').click())"); await sleep(1200);
    await wc.executeJavaScript("document.querySelectorAll('#main .pb-it')[6].querySelectorAll('button')[0].click()"); await sleep(400); // icons: Fix -> confirm
    await wc.executeJavaScript("(document.querySelector('#modal button:not(.sec)')||{click(){}}).click()"); await sleep(1200);
    const txt = await wc.executeJavaScript("document.getElementById('main').innerText"); if (/null/.test(txt)) errors.push('the page shows the text null'); 
    const tagW = await wc.executeJavaScript("Math.max(...[...document.querySelectorAll('.pb-tag')].map((t)=>t.getBoundingClientRect().width))"); if (tagW > 140) errors.push('badge stretched: ' + tagW);
    fs.writeFileSync(out, (await wc.capturePage()).toPNG()); await wc.executeJavaScript("document.getElementById('main').scrollTo(0, 99999); window.scrollTo(0, 99999)"); await sleep(300); fs.writeFileSync(out.replace('.png', '-bottom.png'), (await wc.capturePage()).toPNG()); return finish(JSON.stringify({ tagW, shot: out }));
  }
  if (MODE === 'review-nav') {
    const assert = require('node:assert/strict');
    const w = wins[0], wc = w.webContents;
    w.setContentSize(950, 600);
    const run = js => wc.executeJavaScript(js);
    const key = async (keyCode) => { wc.sendInputEvent({type:'keyDown',keyCode}); wc.sendInputEvent({type:'keyUp',keyCode}); await sleep(100); };
    for (const lang of ['ar','en']) {
      await run(`state.boot.settings.lang=${JSON.stringify(lang)}; state.boot.settings.theme=${JSON.stringify(lang==='ar'?'light':'dark')}; applyLang(); state.open={overview:true}; go('dashboard'); document.querySelector('#nav-group-cleanG').focus()`);
      await key('Space');
      assert.equal(await run("document.activeElement.id + ':' + document.activeElement.getAttribute('aria-expanded')"),'nav-group-cleanG:true');
      await key('Tab'); assert.equal(await run('document.activeElement.id'),'nav-route-clean');
      await key('Tab'); await key('Tab'); assert.equal(await run('document.activeElement.id'),'nav-route-duplicates');
      await run(`window.__mock=(ch)=>ch==='dup:drives'?[]:ch==='dup:pickFolder'?'/tmp/removed-folder':ch==='dup:scan'?{error:'dupUnavailable'}:null; void 0`);
      await key('Enter');
      assert.equal(await run("state.page + ':' + document.activeElement.getAttribute('aria-current')"),'duplicates:page');
      await run("(() => { const sel = document.querySelector('#main select'); sel.value='folder';sel.dispatchEvent(new Event('change')); })()"); await sleep(100);
      await run("[...document.querySelectorAll('#main button')].find(e=>e.textContent===T('findDupes')).click()"); await sleep(200);
      assert.equal(await run("document.querySelector('#main [role=status]').textContent === T('dupUnavailable') && !!document.querySelector('#main button')"),true);
      if (process.env.SMOKE_SHOT) fs.writeFileSync(path.join(process.env.SMOKE_SHOT, 'tweaks-review-'+lang+'.png'),(await wc.capturePage()).toPNG());
      await run(`window.__mock=(ch)=>ch==='dup:drives'?[]:ch==='dup:scan'?{total:1,groups:[{files:[{path:'/tmp/fixture-a',size:1000,mtime:1},{path:'/tmp/fixture-b',size:1000,mtime:2}]}]}:null; [...document.querySelectorAll('#main button')].find(e=>e.textContent===T('findDupes')).click()`);
      await sleep(200);
      assert.deepEqual(await run("[...document.querySelectorAll('#main input[type=checkbox]')].map(e=>e.checked)"),[false,false]);
      assert.equal(await run("[...document.querySelectorAll('#main button')].find(e=>e.textContent===T('dupMove')).disabled"),true);
      await run('delete window.__mock');
    }
    return finish('Keyboard group and route navigation, retained focus, localized missing-folder message and unchecked duplicate choices');
  }
  if (MODE === 'settings-nav') {
    const assert = require('node:assert/strict');
    const w = wins[0], wc = w.webContents;
    w.setContentSize(950, 600);
    for (const lang of ['ar','en']) {
      const r = await wc.executeJavaScript(`(() => {
        state.boot.settings.lang = ${JSON.stringify(lang)};
        applyLang(); state.open=Object.fromEntries(groups.map(([g])=>[g,true]));
        go('dashboard'); const links=document.querySelector('#navLinks'); const link=document.querySelector('#navSettings');
        links.scrollTop=links.scrollHeight;
        const before=link.getBoundingClientRect().bottom;
        link.click();
        return {route:state.page, title:document.querySelector('#main h1').textContent, expected:T('setTitle'),
          fixed:before===link.getBoundingClientRect().bottom, visible:link.getBoundingClientRect().bottom<=window.innerHeight,
          overflow:links.scrollHeight>links.clientHeight, duplicate:[...links.querySelectorAll('a')].some(a=>a.textContent===T('nav_settings')),
          current:link.getAttribute('aria-current'), outside:link.parentElement.id==='navFooter', dir:document.documentElement.dir,
          groupIcons:links.querySelectorAll('.grp svg').length, settingsIcons:link.querySelectorAll('svg').length,
          count:pages.length};
      })()`);
      assert.deepEqual(r,{route:'settings',title:r.expected,expected:r.expected,fixed:true,visible:true,overflow:true,duplicate:false,current:'page',outside:true,dir:lang==='ar'?'rtl':'ltr',groupIcons:6,settingsIcons:1,count:26});
      await wc.executeJavaScript("state.open={overview:true,safetyG:true};renderNav()");
      await sleep(200);
      const p=process.env.SMOKE_SHOT; if(p) fs.writeFileSync(path.join(p,'tweaks-0310-settings-'+lang+'.png'),(await wc.capturePage()).toPNG());
    }
    return finish('Settings fixed and visible across scroll and locale; 26 routes retained');
  }
  if (MODE === 'about') { // the About card must not list the other apps, and must keep the developer line
    const wc = wins[0].webContents; await wc.executeJavaScript("go('settings')"); await sleep(900);
    const txt = await wc.executeJavaScript("document.getElementById('main').innerText");
    if (/Media Player|Offline Share/.test(txt)) errors.push('About lists other apps again'); if (!/Basem Helmy/.test(txt)) errors.push('developer line missing');
    return finish('about checked, length ' + txt.length);
  }
  if (MODE === 'shot2') { // mocked renders of the 0.3.7 screens (a drawing of the real UI with fake data, NOT a Windows run). SMOKE_SHOT = output folder
    const wc = wins[0].webContents; const dir = process.env.SMOKE_SHOT || '/tmp'; const snap = async (n) => fs.writeFileSync(path.join(dir, n + '.png'), (await wc.capturePage()).toPNG());
    const clickText = (t, scope) => wc.executeJavaScript(`[...document.querySelectorAll('${scope || 'button'}')].find((b)=>b.textContent.includes(${JSON.stringify(t)})).click()`);
    // 1. Services page: warning for the print service, then the result with Undo
    await wc.executeJavaScript(`window.__mock = (ch, a, b) => { if (ch === 'svc:list') return [{name:'Spooler',display:'Print Spooler',mode:'auto',state:'Running',tag:'careful',reason:true},{name:'Fax',display:'Fax',mode:'manual',state:'Stopped',tag:'safe',reason:true}];
      if (ch === 'svc:set') return a === 'Spooler' && b === 'disabled' ? {ok:true,type:'disabled',state:'Stopped',canUndo:true,steps:[]} : {ok:false,error:'#1058 The service cannot be started, either because it is disabled',type:'disabled',state:'Stopped',steps:[{k:'svcAuto',ok:true,p:{n:a,t:'auto'}},{k:'svcStart',ok:false,p:{n:a},detail:'#1058 The service cannot be started'}]};
      return null; }; go('services')`); await sleep(900);
    await wc.executeJavaScript("[...document.querySelectorAll('.item')].find((i)=>i.textContent.includes('Print Spooler')).querySelector('button').click()"); await sleep(500); await snap('svc-warning');
    await wc.executeJavaScript("(document.querySelector('#modal button:not(.sec)')).click()"); await sleep(700); await snap('svc-undo-bar');
    // 2. printer fix, failed: every step with the real error
    await wc.executeJavaScript(`window.__mock = (ch, id) => { if (ch === 'pb:list') return [{id:'print',adv:false,admin:true}]; if (ch === 'pb:check') return {id, found:true, facts:[{k:'svcStopped',p:{n:'Spooler'}},{k:'svcDisabled',p:{n:'Spooler'}},{k:'jobs',p:{n:0}}]};
      if (ch === 'pb:fix') return {id, ok:false, steps:[{k:'svcAuto',ok:true,p:{n:'Spooler',t:'auto'}},{k:'svcStart',ok:false,p:{n:'Spooler'},detail:'#1068 The dependency service or group failed to start.'},{k:'svcNotRun',ok:false,p:{n:'Spooler'}}], printers:{before:null,after:null}};
      return null; }; state.sys = Object.assign({}, state.sys, { admin: true }); go('problems')`); await sleep(700);
    await wc.executeJavaScript("document.querySelector('.pb-it button').click()"); await sleep(900); await clickText('Fix', '.pb-it button'); await sleep(400); await snap('fix-confirm');
    await wc.executeJavaScript("(document.querySelector('#modal button:not(.sec)')).click()"); await sleep(1000); await snap('fix-failed');
    // 3. printer fix, worked: printers before / after
    await wc.executeJavaScript(`window.__mock = (ch, id) => { if (ch === 'pb:list') return [{id:'print',adv:false,admin:true}]; if (ch === 'pb:check') return {id, found:true, facts:[{k:'svcRunning'},{k:'jobs',p:{n:2}}]};
      if (ch === 'pb:fix') return {id, ok:true, steps:[{k:'clearQueue',ok:true,p:{n:2}},{k:'printersKept',ok:true,p:{n:2}},{k:'svcRunNow',ok:true,p:{n:'Spooler'}}], printers:{before:[{name:'Microsoft Print to PDF',driver:'Microsoft Print To PDF',port:'PORTPROMPT:'},{name:'HP LaserJet',driver:'HP Universal',port:'IP_10.0.0.5'}],after:[{name:'Microsoft Print to PDF',driver:'Microsoft Print To PDF',port:'PORTPROMPT:'},{name:'HP LaserJet',driver:'HP Universal',port:'IP_10.0.0.5'}]}};
      return null; }; state.sys = Object.assign({}, state.sys, { admin: true }); go('problems')`); await sleep(700);
    await wc.executeJavaScript("document.querySelector('.pb-it button').click()"); await sleep(900); await clickText('Fix', '.pb-it button'); await sleep(400);
    await wc.executeJavaScript("(document.querySelector('#modal button:not(.sec)')).click()"); await sleep(1000); await snap('fix-printers');
    const txt = await wc.executeJavaScript("document.getElementById('main').innerText"); if (/null|undefined/.test(txt)) errors.push('the page shows null/undefined');
    return finish('renders written to ' + dir);
  }
  if (MODE === 'main') {
    if (wins.length !== 1) errors.push('expected 1 window, got ' + wins.length);
    const wc = wins[0].webContents;
    const pages = await wc.executeJavaScript("pages.slice()");
    for (const p of pages) { await wc.executeJavaScript(`go('${p}')`); await sleep(900); const n = await wc.executeJavaScript("document.getElementById('main').children.length"); if (!n) errors.push('page empty: ' + p); }
    // dashboard: the temperature card must exist at once (the old loop ended before it was drawn)
    await wc.executeJavaScript("go('settings')"); await sleep(600);
    const upd = await wc.executeJavaScript("document.getElementById('main').innerText.length"); if (upd < 200) errors.push('settings page too empty');
    await wc.executeJavaScript("go('dashboard')"); await sleep(150);
    const early = await wc.executeJavaScript("!!document.getElementById('tempCard') && !!document.getElementById('tempVal')"); if (!early) errors.push('dashboard: temperature card not there 150 ms after opening');
    const probs = await wc.executeJavaScript("go('problems'), 0"); await sleep(600);
    const pc = await wc.executeJavaScript("document.querySelectorAll('#main .card button').length"); if (pc < 3) errors.push('problems page has no buttons');
    return finish('pages opened: ' + pages.length + ', temp card early: ' + early + ', problem buttons: ' + pc);
  }
  if (wins.length !== 1) errors.push('expected only the small window, got ' + wins.length);
  const wc = wins[0].webContents; await sleep(1500);
  if (process.env.SMOKE_FD === 'scan') {
    await sleep(3500); const txt = await wc.executeJavaScript("document.body.innerText"); const btns = await wc.executeJavaScript("[...document.querySelectorAll('#fdBtns button')].map(b=>b.textContent)");
    if (!/eicar/i.test(txt)) errors.push('scan result does not list the EICAR file'); if (/fine\.txt/.test(txt)) errors.push('clean file listed as suspicious'); if (btns.length < 2) errors.push('scan: no quarantine button');
    return finish(JSON.stringify({ btns, text: txt.slice(0, 400) }));
  }
  const click = label => wc.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  await click('Permanent delete options');
  const confirm = await wc.executeJavaScript("document.body.innerText");
  if (!/can’t be undone/.test(confirm) || !fs.existsSync(target)) errors.push('separate confirmation failed or changed fixture');
  await wc.executeJavaScript("[...document.querySelectorAll('#fdBody button')].find(b => b.textContent === 'Cancel').click()");
  await click('Move to the Recycle Bin'); await sleep(750);
  const after = await wc.executeJavaScript("document.body.innerText");
  if (!fs.existsSync(target) || !/didn’t confirm|did not confirm/.test(after) || /in use|Delete permanently/.test(after)) errors.push('Linux fail-closed state incorrect');
  if (process.env.SMOKE_SHOT) fs.writeFileSync(process.env.SMOKE_SHOT, (await wc.capturePage()).toPNG());
  finish('force delete confirmation did not act; non-Windows recycle failed closed');
})();
