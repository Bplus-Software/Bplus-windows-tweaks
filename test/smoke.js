'use strict';
// Launch smoke check: run with  xvfb-run -a npx electron --no-sandbox test/smoke.js  (host Linux, no Windows features).
// Starts the real main.js, opens every page, then runs the right-click small window flow against a temp file. Prints errors and exits non-zero on any.
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const errors = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
const UD = process.env.SMOKE_UD || path.join(tmp, 'ud'); app.setPath('userData', UD);
const fdargs = require('../lib/fdargs'); const realParse = fdargs.parse;
const target = path.join(tmp, 'victim', 'a.txt'); fs.mkdirSync(path.dirname(target)); fs.writeFileSync(target, 'x');
const MODE = process.env.SMOKE_MODE || 'main';
fdargs.parse = (argv) => ((MODE === 'fd' || (MODE === 'second-fdfirst' && argv === process.argv)) ? [{ mode: process.env.SMOKE_FD || 'force', path: target }] : realParse(argv));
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
  if (MODE === 'main') {
    if (wins.length !== 1) errors.push('expected 1 window, got ' + wins.length);
    const wc = wins[0].webContents;
    const pages = await wc.executeJavaScript("[].concat(...groups.map((g)=>g[1]))");
    for (const p of pages) { await wc.executeJavaScript(`go('${p}')`); await sleep(900); const n = await wc.executeJavaScript("document.getElementById('main').children.length"); if (!n) errors.push('page empty: ' + p); }
    return finish('pages opened: ' + pages.length);
  }
  if (wins.length !== 1) errors.push('expected only the small window, got ' + wins.length);
  const wc = wins[0].webContents; await sleep(1500);
  const t1 = await wc.executeJavaScript("document.getElementById('fdTitle').textContent");
  const b1 = await wc.executeJavaScript("[...document.querySelectorAll('#fdBtns button')].map(b=>b.textContent)");
  const h1 = wins[0].getContentSize()[1];
  await wc.executeJavaScript("document.querySelector('#fdBtns button').click()"); await sleep(2500);
  const t2 = await wc.executeJavaScript("document.getElementById('fdTitle').textContent");
  const b2 = await wc.executeJavaScript("[...document.querySelectorAll('#fdBtns button')].map(b=>b.textContent)");
  const open = BrowserWindow.getAllWindows().length;
  if (fs.existsSync(target)) errors.push('file was not deleted');
  if (open !== 1) errors.push('window closed by itself or extra window: ' + open);
  finish(JSON.stringify({ t1, b1, h1, t2, b2, open, deleted: !fs.existsSync(target) }));
})();
