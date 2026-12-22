'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const win = require('./lib/win');
const cleaner = require('./lib/clean');
const optimize = require('./lib/optimize');
const verifiedSettings = require('./lib/verified-settings');
const storeStartup = require('./lib/store-startup');
const progress = require('./lib/native-progress').create(()=>win.isWin?mainWin:null);
const startup = require('./lib/startup');
const apps = require('./lib/apps');
const system = require('./lib/system');
const updater = require('./lib/updater');
const registry = require('./lib/registry-review');
const legacyRegistry = require('./lib/registry');
const tempReview = require('./lib/temp-review');
const cleanReview = require('./lib/cleaner-review');
const prefetchReview = require('./lib/prefetch-review');
const tune = require('./lib/tune');
const tools = require('./lib/tools');
const { game } = require('./lib/game');
const pawnio = require('./lib/pawnio');
const netdiag = require('./lib/netdiag');
const guard = require('./lib/guard');
const shred = require('./lib/shred');
const fdargs = require('./lib/fdargs');
const vscan = require('./lib/vscan');
const crypto = require('crypto');
const boot = require('./lib/boot');
const bootCard = require('./lib/boot-card');
const devinfo = require('./lib/devinfo');
const msapps = require('./lib/msapps');
const leftovers = require('./lib/leftovers');
const fixes = require('./lib/fixes');
const roadmap = require('./lib/roadmap');
const appQueue = require('./lib/app-queue');
const driverReview = require('./lib/driver-review');

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const logFile = () => path.join(dataDir(), 'clean-log.jsonl');
const defaults = { lang: 'auto', theme: 'dark', autoCheck: true, includePre: true, updFreq: 'start', updSkip: '', updDownloadOnly: false, updOnClose: false, updLast: 0, ramAuto: 0, bootPopup: false, tray: false, trayStart: false, trayAsked: false };
function readSettings() { try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch (e) { return { ...defaults }; } }
function writeSettings(s) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const file = settingsFile();
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try { fs.writeFileSync(temp, JSON.stringify(s, null, 1), { flag: 'wx' }); fs.renameSync(temp, file); }
  finally { try { fs.rmSync(temp, { force: true }); } catch (_) {} }
}
function logLine(o) { try { fs.appendFileSync(logFile(), JSON.stringify(o) + '\n'); } catch (e) {} }

let mainWin = null;
let lastScan = new Map();
const canBulkClean = (i) => i.info?.status === 'found' && (i.size > 0 || i.count > 0);
const bulkChoice = new Map();
const manualTemp = new Set(['user_temp', 'win_temp']);
let lastBig = new Map(), bigScan = null;
const bigChoices = { drive: new Set(), folder: new Set() };
let lastRelease = null;
const prog = (p) => send('job:progress', p);
const send = (ch, d) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, d); };

app.setAppUserModelId('com.bplussoftware.windowstweaks');
const POPUP = process.argv.includes('--boot-popup');
if (!POPUP && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  const items = fdargs.parse(argv || []);
  if (items.length) { app.whenReady().then(() => openFd(items)); return; } // right-click: only the small window opens
  app.whenReady().then(() => { const fresh = !mainWin || mainWin.isDestroyed(); showMain(); if (fresh) { if (readSettings().tray) ensureTray(true); startRamTimer(); } if ((argv || []).includes('--open-startup')) send('nav', 'startup'); });
});

async function autoClean() {
  const { items, store } = await cleaner.scan(['clean'], () => {}, process.env, { skip: ['duplicates', ...manualTemp] });
  const ids = items.filter((i) => i.safety === 'safe' && !manualTemp.has(i.id) && canBulkClean(i)).map((i) => i.id);
  const r = await cleaner.clean(ids, store, { log: (o) => logLine({ ...o, auto: true }) });
  logLine({ t: Date.now(), auto: true, summary: { freed: r.freed, deleted: r.deleted, skipped: r.skipped } });
}

// ---- Optional tray mode: off by default, asked once on the first close ----
let quitting = false, tray = null;
app.on('before-quit', () => { try { pawnio.stopSession(); } catch (e) {} quitting = true; });
const TL = {
  ar: { open: 'فتح B+ Windows Tweaks', ram: 'تحسين الذاكرة', exit: 'خروج', tip: 'B+ Windows Tweaks', q: 'هل تريد إبقاء البرنامج يعمل بجانب الساعة؟', d: 'إذا أبقيته فسيستمر في الخلفية (يعمل التحسين التلقائي للذاكرة) ويمكنك إغلاقه من الأيقونة الموجودة بجانب الساعة. يمكنك تغيير ذلك من الإعدادات.', keep: 'إبقاؤه بجانب الساعة', quit: 'إغلاقه' },
  en: { open: 'Open B+ Windows Tweaks', ram: 'Free RAM', exit: 'Exit', tip: 'B+ Windows Tweaks', q: 'Keep running next to the clock?', d: 'If you keep it, it stays in the background (automatic RAM optimize works) and you can quit from the icon next to the clock. You can change this in Settings.', keep: 'Keep in tray', quit: 'Quit' }
};
// Right-click "force delete" / "secure wipe": a small window (not the main window) shows the confirmation, the programs holding the file and the progress. Nothing is deleted until the user confirms there.
let fdQueue = [];
const fdWins = new Map(); // webContents id -> { win, mode, items:Set, started }
function openFd(items) {
  const mode = items[0].mode;
  const same = [...fdWins.values()].find((w) => w.mode === mode && !w.started && !w.win.isDestroyed());
  if (same) { // several selected files arrive as several launches: they share one window until the user confirms
    const add = items.filter((i) => !same.items.has(i.path)); add.forEach((i) => same.items.add(i.path));
    if (add.length) same.win.webContents.send('fdw:add', add);
    if (same.win.isMinimized()) same.win.restore(); same.win.focus(); return;
  }
  const w = new BrowserWindow({ width: 640, height: 480, minWidth: 520, minHeight: 200, backgroundColor: '#181a1f', title: 'B+ Windows Tweaks', autoHideMenuBar: true, center: true, show: false,
    icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.setMenu(null);
  const rec = { win: w, mode, items: new Set(items.map((i) => i.path)), started: false, id: w.webContents.id };
  fdWins.set(rec.id, rec);
  w.on('closed', () => { fdWins.delete(rec.id); fdRecs.delete(rec.id); });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.once('ready-to-show', () => { w.show(); w.focus(); });
  const st = readSettings(); const lang = (st.lang === 'auto' ? (/^ar/i.test(app.getLocale()) ? 'ar' : 'en') : st.lang) === 'ar' ? 'ar' : 'en';
  w.loadFile(path.join(__dirname, 'renderer', 'fd.html'), { search: new URLSearchParams({ lang, mode, theme: st.theme === 'light' ? 'light' : 'dark' }).toString() });
}
const selfDirs = () => [dataDir(), path.dirname(process.execPath)];
const ctxLabels = () => (tl() === TL.ar ? { title: 'B+ Windows Tweaks', force: 'حذف قسري للملف', wipe: 'مسح قسري للملف', scan: 'فحص الفيروسات' } : { title: 'B+ Windows Tweaks', force: 'Force delete file', wipe: 'Force wipe file', scan: 'Scan for viruses' });

const tl = () => { const l = readSettings().lang; return TL[(l === 'auto' ? (/^ar/i.test(app.getLocale()) ? 'ar' : 'en') : l) === 'ar' ? 'ar' : 'en']; };
function showMain() { if (!mainWin || mainWin.isDestroyed()) { createWindow(); return; } if (!mainWin.isVisible()) mainWin.show(); if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); }
// build/icon.png is packaged (package.json "files") and asar-unpacked: Chromium reads images
// from the real filesystem, so an in-asar path loads as an empty image in the installed app
// (the invisible tray icon bug; the .ico was never even packaged).
function iconPath() {
  const p = path.join(__dirname, 'build', 'icon.png');
  return app.isPackaged ? p.replace('app.asar', 'app.asar.unpacked') : p;
}
function appIcon() {
  const src = nativeImage.createFromPath(iconPath());
  const img = nativeImage.createEmpty();
  for (const [scale, w] of [[1, 16], [1.25, 20], [1.5, 24], [2, 32], [3, 48]]) img.addRepresentation({ scaleFactor: scale, width: w, height: w, buffer: src.resize({ width: w, height: w }).toPNG() });
  return img;
}
function ensureTray(on) {
  if (!on) { if (tray) { tray.destroy(); tray = null; } return; }
  if (tray || !win.isWin) return;
  try {
    tray = new Tray(appIcon());
    const build = () => { const t = tl(); tray.setToolTip(t.tip); tray.setContextMenu(Menu.buildFromTemplate([
      { label: t.open, click: showMain },
      { label: t.ram, click: async () => { try { const r = await tools.freeRam(); if (r && r.ok) send('ram:auto', r); } catch (e) {} } },
      { type: 'separator' }, { label: t.exit, click: () => { quitting = true; app.quit(); } }])); };
    build(); tray.on('click', showMain); tray.on('double-click', showMain);
  } catch (e) { tray = null; }
}
async function askTray() {
  const t = tl();
  const r = await dialog.showMessageBox(mainWin, { type: 'question', buttons: [t.keep, t.quit], defaultId: 0, cancelId: 1, message: t.q, detail: t.d, noLink: true });
  const keep = r.response === 0;
  writeSettings({ ...readSettings(), tray: keep, trayAsked: true });
  if (keep) { ensureTray(true); mainWin.hide(); } else { quitting = true; app.quit(); }
}
const TRAY_RUN_NAME = 'BplusWindowsTweaksTray';
async function setTrayStart(on) {
  if (!win.isWin) return false;
  if (on) return win.regSet(BOOT_RUN_KEY, TRAY_RUN_NAME, 'REG_SZ', '"' + process.execPath + '" --tray');
  await win.regDelete(BOOT_RUN_KEY, TRAY_RUN_NAME); return true;
}

function createWindow() {
  mainWin = new BrowserWindow({
    show: !process.argv.includes('--tray'), width: 1120, height: 720, minWidth: 900, minHeight: 600, backgroundColor: '#181a1f', title: 'B+ Windows Tweaks',
    icon: iconPath(), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWin.setMenu(null);
  mainWin.on('close', (e) => { if (quitting || POPUP) return; if (!readSettings().tray) { if (!readSettings().trayAsked) { e.preventDefault(); askTray(); } return; } e.preventDefault(); mainWin.hide(); });
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  mainWin.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.argv.includes('--open-startup')) mainWin.webContents.once('did-finish-load', () => setTimeout(() => send('nav', 'startup'), 400));
}

// ---- Boot popup (opt-in, separate per-user sign-in helper) ----
let popWin = null;
const shownBoot = () => path.join(dataDir(), 'boot-popup-shown');
function lastShownBoot() {
  try {
    const saved = fs.readFileSync(shownBoot(), 'utf8').trim();
    if (/^\d+$/.test(saved)) return { bootId: saved, identity: null }; // migrate v0.3.13 marker
    return JSON.parse(saved);
  } catch (_) { return null; }
}
const bootTraceFile = () => path.join(dataDir(), 'boot-popup-status.json');
function recordBootTrace(phase, timing={}) {
  try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(bootTraceFile(), JSON.stringify({ phase, at: Date.now(), ...timing })); } catch (_) {}
}
function readBootTrace() { try { return JSON.parse(fs.readFileSync(bootTraceFile(), 'utf8')); } catch (_) { return null; } }

function showBootCard({ secs = null, mainSecs = null, postSecs = null, device = {}, preview = false, loading = false, speed = null, onWindow = () => {}, onShown = () => {} } = {}) {
  if (popWin && !popWin.isDestroyed()) return true;
  const s = readSettings();
  // Placement tracks the Windows display language, not an app language override
  // or date/number formatting locale. Use Electron's language preferences only
  // when Windows did not return a UI language.
  const windowsLang = device.windowsLang || app.getPreferredSystemLanguages()[0] || app.getLocale();
  const lang = bootCard.cardLang(s.lang, windowsLang);
  const anchor = bootCard.position(require('electron').screen.getPrimaryDisplay(), bootCard.isArabic(windowsLang));
  const w = popWin = new BrowserWindow({ ...anchor, frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: true, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const qs = new URLSearchParams({ secs: secs ?? '', mainSecs: mainSecs ?? '', postSecs: postSecs ?? '', cpuMHz: device.cpuMHz ?? '', ramBytes: device.ramBytes ?? '', preview: preview ? '1' : '0', loading: loading?'1':'0', speed: speed||'', lang, theme: s.theme === 'light' ? 'light' : 'dark' });
  let loaded = false, visible = false;
  const startWhenReady = () => {
    if (!loaded || !visible || w.isDestroyed()) return;
    try { onShown(); } catch (e) { logLine({ t: Date.now(), bootPopup: 'couldNotRecordDisplay' }); }
    w.webContents.send('boot:visible');
  };
  w.webContents.once('did-finish-load', () => { loaded = true; startWhenReady(); });
  w.once('ready-to-show', () => w.showInactive());
  w.once('show', () => { visible = true; startWhenReady(); });
  w.on('closed', () => { if (popWin === w) popWin = null; if (POPUP) app.quit(); });
  onWindow(w);
  w.loadFile(path.join(__dirname, 'renderer', 'boot.html'), { search: qs.toString() }).catch(() => { if (!preview) recordBootTrace('windowFailed'); if (!w.isDestroyed()) w.close(); });
  return true;
}
const bootHistoryPath=()=>path.join(dataDir(),'boot-reading-history.json');
function bootHistory(){
 try {
  if(fs.statSync(bootHistoryPath()).size>40000)return [];
  const r=JSON.parse(fs.readFileSync(bootHistoryPath(),'utf8'));
  return Array.isArray(r)?r.filter(x=>x&&/^\d{10,16}$/.test(x.id)&&['full','hybrid'].includes(x.kind)&&Number.isSafeInteger(x.secs)&&x.secs>0&&x.secs<=1800).slice(-24):[];
 }catch{return [];}
}
function saveBootReading(rows){
 const tmp=bootHistoryPath()+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(rows),{flag:'wx'});fs.renameSync(tmp,bootHistoryPath());}
 catch{}finally{try{fs.rmSync(tmp,{force:true});}catch{}}
}
async function runBootPopup() {
  const enabled=()=>win.isWin&&readSettings().bootPopup;
  if(!enabled()){app.quit();return;}
  const began=Date.now();recordBootTrace('started');
  // Launch both native reads before waiting for the logon id. Neither may block card creation.
  const lookup=()=>Promise.resolve().then(()=>boot.bootInfo(2800,true)).catch(()=>null);
  const first=lookup(),hardware=Promise.resolve().then(()=>bootCard.readDevice()).catch(()=>({}));
  const logon=await boot.logonId().catch(()=>null);
  const session=typeof logon==='string'&&/^S-1-5-5-\d+-\d+$/i.test(logon)?logon.toUpperCase():null;
  if(!enabled()){app.quit();return;}
  const previous=lastShownBoot();
  const launchBoot=Date.now()-Math.round(require('node:os').uptime()*1000);
  const oldBoot=Number(previous?.launchBoot||previous?.bootId);
  if(session&&Number.isFinite(oldBoot)&&Math.abs(launchBoot-oldBoot)<60000&&(previous?.session===session||previous?.identity?.endsWith('-'+session))){recordBootTrace('alreadyShown');app.quit();return;}
  const lock=path.join(dataDir(),'boot-popup-'+(session||'active')+'.lock');
  fs.mkdirSync(dataDir(),{recursive:true});
  try{if(Date.now()-fs.statSync(lock).mtimeMs>180000)fs.unlinkSync(lock);}catch{}
  try{fs.writeFileSync(lock,'',{flag:'wx'});}catch(e){if(e.code==='EEXIST'){app.quit();return;}throw e;}
  app.once('will-quit',()=>{try{fs.unlinkSync(lock);}catch{}});
  const data={pending:true,hardwarePending:true,secs:null,mainSecs:null,postSecs:null};let window,visible=false,shownAt=null,activeId=null;
  const publish=()=>{
   if(!window||window.isDestroyed()||!visible||!enabled())return;
   window.webContents.send('boot:data',{...data});
  };
  showBootCard({loading:true,onWindow:w=>{window=w;},onShown:()=>{
   shownAt=Date.now();visible=true;
   recordBootTrace(data.secs?'shownWithReading':data.pending?'shownPending':'shownNoReading',{firstFrameMs:shownAt-began,readingMs:data.secs?shownAt-began:null});
   if(session)try{fs.writeFileSync(shownBoot(),JSON.stringify({session,launchBoot,bootId:activeId||previous?.bootId||null}));}catch{}
   publish();
  }});
  void hardware.then(device=>{data.hardwarePending=false;data.cpuMHz=device?.cpuMHz;data.ramBytes=device?.ramBytes;publish();});
  const stillOpen=()=>window&&!window.isDestroyed()&&enabled();
  for(let i=0;i<3&&stillOpen();i++){
   if(i)await new Promise(resolve=>setTimeout(resolve,900));
   if(!stillOpen())return;
   const r=await (i?lookup():first);
   if(!stillOpen())return;
   const bootMs=Number(r?.bootId),age=Date.now()-bootMs;
   if(!r?.bootId||!Number.isFinite(bootMs)||age<0||age>600000||r.bootId===previous?.bootId)continue;
   if(!Number.isSafeInteger(r.secs)||r.secs<=0||r.secs>1800)continue;
   activeId=r.bootId;Object.assign(data,{pending:false,secs:r.secs,mainSecs:r.mainSecs,postSecs:r.postSecs});
   publish();
   if(shownAt){recordBootTrace('shownWithReading',{firstFrameMs:shownAt-began,readingMs:Date.now()-began});if(session)try{fs.writeFileSync(shownBoot(),JSON.stringify({session,launchBoot,bootId:activeId}));}catch{}}
   void boot.bootKind(r.bootId).then(kind=>{
    if(!kind||!enabled())return;
    const history=bootHistory();data.speed=boot.speedLabel(r.secs,history.filter(x=>x.kind===kind&&x.id!==r.bootId).slice(-8).map(x=>x.secs));
    if(!history.some(x=>x.id===r.bootId))saveBootReading([...history,{id:r.bootId,kind,secs:r.secs}].slice(-24));
    publish();
   }).catch(()=>{});
   return;
  }
  if(stillOpen()){data.pending=false;publish();if(shownAt)recordBootTrace('shownNoReading',{firstFrameMs:shownAt-began,readingMs:null});}
}

app.whenReady().then(async () => {
  if (process.argv.includes('--auto-clean')) { try { await autoClean(); } catch (e) {} app.quit(); return; }
  if (POPUP) { runBootPopup().catch(() => { recordBootTrace('windowFailed'); logLine({ t: Date.now(), bootPopup: 'helperFailed' }); app.quit(); }); return; }
  const fdItems = fdargs.parse(process.argv);
  if (fdItems.length) { openFd(fdItems); setTimeout(async () => { try { const st = readSettings(); if (st.fdCtx) await shred.ctxSet(true, process.execPath, ctxLabels()); } catch (e) {} }, 4000); return; } // right-click start: no main window
  createWindow();
  // Right-click entries (force delete, secure wipe): added once for this user, kept in step with the program path, removable from the page.
  setTimeout(async () => { try { const st = readSettings(); if (st.fdCtx === undefined) { if (await shred.ctxSet(true, process.execPath, ctxLabels())) { const now = readSettings(); if (now.fdCtx === undefined) writeSettings({ ...now, fdCtx: true }); } } else if (st.fdCtx) await shred.ctxSet(true, process.execPath, ctxLabels()); } catch (e) {} }, 4000);
  setTimeout(() => { tools.cpuTempFast().then(() => logLine({ t: Date.now(), tempRead: tools.tempTimings[tools.tempTimings.length - 1] })).catch(() => {}); }, 1500); // warm up the temperature reader so the dashboard shows a number quickly
  if (readSettings().tray) ensureTray(true);
  startRamTimer();
});
app.on('window-all-closed', () => { if (!POPUP && !(readSettings().tray && tray && !quitting)) app.quit(); });

const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => { try { return await fn(...a); } catch (err) { return { error: String((err && err.message) || err) }; } });

h('app:boot', async () => ({ version: app.getVersion(), locale: app.getLocale(), settings: readSettings(), isWin: win.isWin, exe: process.execPath, dataDir: dataDir() }));
h('settings:set', (s) => {
  const patch = { ...s };
  if ('updFreq' in patch && !['start', 'daily', 'weekly'].includes(patch.updFreq)) patch.updFreq = 'start';
  if ('ramAuto' in patch) patch.ramAuto = [0, 5, 10, 30, 60].includes(+patch.ramAuto) ? +patch.ramAuto : 0;
  const cur = { ...readSettings(), ...patch }; writeSettings(cur);
  if ('ramAuto' in patch) startRamTimer();
  return cur;
});
// Optional automatic RAM optimize: runs while the app is running (window open or kept in the tray), off by default.
let ramTimer = null, ramBusy = false;
function startRamTimer() {
  if (ramTimer) clearInterval(ramTimer); ramTimer = null;
  const min = readSettings().ramAuto;
  if (!min || !win.isWin) return;
  ramTimer = setInterval(async () => {
    if (ramBusy) return; ramBusy = true;
    try { const r = await tools.freeRam(); if (r && r.ok) send('ram:auto', r); } finally { ramBusy = false; }
  }, min * 60000);
}
h('sys:info', () => system.info());
h('sys:relaunchAdmin', async () => {
  if (!win.isWin) return false;
  const r = await win.ps(`Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}' -Verb RunAs`);
  if (r.ok) app.quit();
  return r.ok;
});

h('clean:scan', async (groups, only) => {
  const g = Array.isArray(groups) && groups.every((x) => ['clean', 'privacy'].includes(x)) ? groups : ['clean'];
  const { items, store } = await progress.track(1,()=>cleaner.scan(g, (p) => send('clean:progress', p), process.env, { skip: only ? [...manualTemp] : ['duplicates', ...manualTemp], only: only || undefined }));
  for (const i of items) {
    const files = store.get(i.id) || [];
    lastScan.set(i.id, files);
    bulkChoice.delete(i.id);
    if (canBulkClean(i) || i.info?.status === 'action') bulkChoice.set(i.id, files);
  }
  return items;
});
h('clean:run', async (ids) => {
  const valid = cleaner.buildTargets().map((t) => t.id).filter((x) => x !== 'duplicates' && !manualTemp.has(x)); // duplicates go through dup:delete (per-file choice)
  const sel = [...new Set(Array.isArray(ids) ? ids : [])];
  if (!sel.length || sel.some((x) => !valid.includes(x) || !bulkChoice.has(x))) return { error: 'twRescan' };
  const reviewed = new Map(sel.map((id) => [id, bulkChoice.get(id)]));
  for (const id of sel) bulkChoice.delete(id);
  const r = await cleaner.clean(sel, reviewed, { trash: (p) => shell.trashItem(p), log: logLine });
  logLine({ t: Date.now(), summary: { freed: r.freed, deleted: r.deleted, skipped: r.skipped }, ids: sel });
  for (const id of sel) lastScan.delete(id);
  return r;
});
h('clean:reveal', (p) => { for (const f of lastScan.values()) if (f.some((x) => x.path === p)) { shell.showItemInFolder(p); return true; } return false; });
h('clean:log', () => { try { return fs.readFileSync(logFile(), 'utf8').trim().split('\n').slice(-200).map((l) => JSON.parse(l)).filter((x) => x.summary).slice(-20); } catch (e) { return []; } });

const cleanReviewRuns=new Map(); let cleanReviewBusy=false, emptyReviewBusy=false, emptyReviewScope=null;
const scanClSummary=r=>({token:r.token,root:r.t.root,count:r.files.size,bytes:r.bytes,partial:r.partial,checked:r.checked,unreadable:r.unreadable,protectedCount:r.protectedCount,recent:r.recent});
h('cl:scan',async ids=>{
  if(!win.isWin)return {error:'clScanUnavailable'};
  if(cleanReviewBusy)return {error:'twBusy'};
  if(!Array.isArray(ids)||!ids.length||ids.length>3||new Set(ids).size!==ids.length||ids.some(id=>!cleanReview.SAFE.has(id)))return {error:'clScanUnavailable'};
  cleanReviewBusy=true;const badge=progress.begin(1);
  try {
    const byId={}; cleanReviewRuns.clear();
    for(const id of ids){
      if(id==='windows'&&!await win.isAdmin()){byId[id]={error:'needsAdmin'};continue;}
      const r=await tempReview.scan(cleanReview.presetTarget(id));
      if(r.error){byId[id]=r;continue;}
      const entry={...r,token:crypto.randomUUID(),expires:Date.now()+600000};
      cleanReviewRuns.set(id,entry);byId[id]=scanClSummary(entry);
    }
    return {byId};
  } finally{cleanReviewBusy=false;badge.done();}
});
h('cl:files',(id,token,offset)=>{
  const r=cleanReviewRuns.get(id);
  if(!r||r.token!==token||r.expires<Date.now()||!Number.isSafeInteger(offset)||offset<0||offset>30000)return {error:'twRescan'};
  return {count:r.files.size,items:[...r.files.values()].slice(offset,offset+35).map(({file,bytes,modified})=>({file,bytes,modified}))};
});
h('cl:commit',async choices=>{
  if(!win.isWin||!mainWin)return {error:'clScanUnavailable'};
  if(cleanReviewBusy)return {error:'twBusy'};
  if(!Array.isArray(choices)||!choices.length||choices.length>3||choices.some(x=>!x||!cleanReview.SAFE.has(x.id))||new Set(choices.map(x=>x.id)).size!==choices.length)return {error:'twRescan'};
  const jobs=choices.map(({id,token})=>({id,token,r:cleanReviewRuns.get(id)}));
  const valid=()=>jobs.every(({id,token,r})=>r?.files.size&&!r.partial&&r.expires>Date.now()&&r.token===token&&cleanReviewRuns.get(id)===r);
  if(!valid())return {error:'twRescan'};
  cleanReviewBusy=true;
  try{
    if(jobs.some(j=>j.id==='windows')&&!await win.isAdmin())return {error:'needsAdmin'};
    const ar=tl()===TL.ar;
    const messages=ar?{oldUser:'ملفات الحساب المؤقتة القديمة',thumbnails:'ذاكرة الصور المصغّرة',windows:'ملفات ويندوز المؤقتة'}:{oldUser:'Old account temporary files',thumbnails:'Thumbnail cache',windows:'Windows temporary files'};
    const answer=await dialog.showMessageBox(mainWin,{type:'warning',noLink:true,defaultId:1,cancelId:1,buttons:ar?['احذف المحدد','إلغاء']:['Delete selected','Cancel'],
      message:ar?'حذف الملفات المحدّدة نهائيًا؟':'Permanently delete the selected files?',
      detail:jobs.map(({id,r})=>messages[id]+' ('+new Intl.NumberFormat(ar?'ar-EG':'en').format(r.files.size)+')\n'+r.t.root).join('\n\n')});
    if(answer.response!==0)return {canceled:true};
    if(!valid())return {error:'twRescan'};
    const result={deleted:0,bytes:0,changed:0,unreadable:0,locked:0,protectedCount:0,missing:0};
    for(const {id,r} of jobs){cleanReviewRuns.delete(id);const part=await tempReview.clean(r,[...r.files.keys()]);for(const k of Object.keys(result))result[k]+=part[k];}
    logLine({t:Date.now(),recommendedReview:result});return {result};
  }finally{cleanReviewBusy=false;}
});
const emptyExclusions=()=>[process.env.SystemRoot,process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.ProgramData,process.env.APPDATA,process.env.LOCALAPPDATA,process.env.OneDrive,process.env.OneDriveCommercial,process.env.OneDriveConsumer,app.getPath('userData'),path.dirname(process.execPath)];
let prefetchRun=null, partitionOffers=new Map();
const listedPrefetch=(token)=>prefetchRun?.token===token&&prefetchRun?.expires>Date.now()?prefetchRun:null;
const cleanerMain=(ch,fn)=>ipcMain.handle(ch,async(e,...args)=>{
  if(!win.isWin||!mainWin||mainWin.isDestroyed()||e.sender!==mainWin.webContents||e.senderFrame!==e.sender.mainFrame)return {error:'clScanUnavailable'};
  try{return await fn(...args);}catch{return {error:'clScanUnavailable'};}
});
cleanerMain('cl:prefetchScan',async()=>{
  if(cleanReviewBusy)return {error:'twBusy'};
  prefetchRun=null;cleanReviewBusy=true;
  try {
    if(!await win.isAdmin())return {error:'needsAdmin'};
    const r=await progress.track(1,()=>prefetchReview.scan());if(r.error)return r;
    prefetchRun={...r,token:crypto.randomUUID(),expires:Date.now()+600000};return scanClSummary(prefetchRun);
  } finally{cleanReviewBusy=false;}
});
cleanerMain('cl:prefetchFiles',(token,offset)=>{
  const r=listedPrefetch(token);
  if(!r||!Number.isSafeInteger(offset)||offset<0||offset>1500)return {error:'twRescan'};
  return {count:r.files.size,items:[...r.files.values()].slice(offset,offset+35).map(({id,file,bytes,modified})=>({id,file,bytes,modified}))};
});
cleanerMain('cl:prefetchCommit',async(token,ids)=>{
  if(cleanReviewBusy)return {error:'twBusy'};
  const r=listedPrefetch(token);
  if(!r||r.partial||!Array.isArray(ids)||!ids.length||ids.length>1500||new Set(ids).size!==ids.length||ids.some(x=>!r.files.has(x)))return {error:'twRescan'};
  cleanReviewBusy=true;
  try {
    if(!await win.isAdmin())return {error:'needsAdmin'};
    const ar=tl()===TL.ar;
    const ask=await dialog.showMessageBox(mainWin,{type:'warning',noLink:true,defaultId:1,cancelId:1,
      buttons:ar?['احذف ملفات Prefetch','إلغاء']:['Delete Prefetch files','Cancel'],
      message:ar?'حذف ملفات Prefetch المحدّدة نهائيًا؟':'Permanently delete the selected Prefetch files?',
      detail:(ar?'قد يصبح أول تشغيل لويندوز أو فتح التطبيقات أبطأ مؤقتًا.':'The next startup or first app launches may be slower while Windows rebuilds the cache.')+'\n'+new Intl.NumberFormat(ar?'ar-EG':'en').format(ids.length)+' · '+r.t.root});
    if(ask.response!==0)return {canceled:true};
    if(!await win.isAdmin()||listedPrefetch(token)!==r)return {error:'twRescan'};
    prefetchRun=null;
    const out=await prefetchReview.remove(r,ids);
    if(out.result)logLine({t:Date.now(),prefetchReview:out.result});return out;
  } finally{cleanReviewBusy=false;}
});
cleanerMain('cl:partitions',async()=>{
  if(emptyReviewBusy)return {error:'twBusy'};
  emptyReviewBusy=true;partitionOffers=new Map();
  try {
    const r=await cleanReview.partitions();if(r.error)return r;
    return {items:r.items.map(x=>{const token=crypto.randomUUID();partitionOffers.set(token,{...x,expires:Date.now()+600000});return {root:x.root,name:x.name,token};})};
  } finally{emptyReviewBusy=false;}
});
cleanerMain('cl:scanPartitions',async(tokens,options)=>{
  if(emptyReviewBusy)return {error:'twBusy'};
  if(!cleanReview.types(options)||!Array.isArray(tokens)||!tokens.length||tokens.length>4||new Set(tokens).size!==tokens.length)return {error:'clScopeBlocked'};
  const selected=tokens.map(x=>partitionOffers.get(x));
  if(selected.some(x=>!x||x.expires<=Date.now()))return {error:'clPartitionChanged'};
  emptyReviewBusy=true;
  try{return await progress.track(1,async()=>{
    const now=await cleanReview.partitions();if(now.error)return now;
    const results=[];for(const d of selected){
      if(!now.items.some(x=>x.root===d.root&&x.serial===d.serial)){results.push({root:d.root,error:'clPartitionChanged'});continue;}
      const r=await cleanReview.scanEmpty(d.root,options,{denied:emptyExclusions(),partition:d.serial});
      results.push({...r,root:d.root});
    }return {results};
  });}finally{emptyReviewBusy=false;}
});
h('cl:chooseEmptyFolder',async()=>{
  if(!win.isWin||!mainWin)return {error:'clScanUnavailable'};
  if(emptyReviewBusy)return {error:'twBusy'};
  emptyReviewBusy=true;
  try {
    const r=await dialog.showOpenDialog(mainWin,{properties:['openDirectory','dontAddToRecent']});
    if(r.canceled)return {canceled:true};
    const denied=emptyExclusions();
    const candidate=r.filePaths[0];
    if(!cleanReview.eligibleRoot(candidate,denied)){emptyReviewScope=null;return {error:'clScopeBlocked'};}
    emptyReviewScope={root:candidate,denied,token:crypto.randomUUID()};return {root:candidate,token:emptyReviewScope.token};
  } finally{emptyReviewBusy=false;}
});
h('cl:scanEmpty',async (token,options)=>{
  if(!win.isWin||!emptyReviewScope||token!==emptyReviewScope.token)return {error:'clScopeBlocked'};
  if(emptyReviewBusy)return {error:'twBusy'};
  emptyReviewBusy=true;
  try{return await progress.track(1,()=>cleanReview.scanEmpty(emptyReviewScope.root,options,{denied:emptyReviewScope.denied}));}
  finally{emptyReviewBusy=false;}
});

h('tray:set', async (o) => {
  const cur = readSettings(); const next = { ...cur, trayAsked: true };
  if ('tray' in o) next.tray = !!o.tray;
  if ('trayStart' in o) { const ok = await setTrayStart(!!o.trayStart && next.tray); if (!ok && o.trayStart) return { ok: false }; next.trayStart = !!o.trayStart && next.tray; }
  if (!next.tray) { next.trayStart = false; await setTrayStart(false); }
  const saved = { ...readSettings(), tray: next.tray, trayAsked: true, trayStart: next.trayStart };
  writeSettings(saved); ensureTray(saved.tray); return { ok: true, settings: saved };
});
const dr=driverReview.create({confirm:async(name,match)=>{
 const ar=tl()===TL.ar;
 const r=await dialog.showMessageBox(mainWin,{type:'warning',noLink:true,defaultId:1,cancelId:1,
  buttons:ar?['نزّل وثبّت التعريف','إلغاء']:['Download and install driver','Cancel'],
  message:ar?'تنزيل وتثبيت التعريف المحدّد من Windows Update؟':'Download and install the selected driver from Windows Update?',
  detail:[name,match.title,match.vendor,'Windows Update'].filter(Boolean).join('\n')});
 return r.response===0;
}});
cleanerMain('drivers:scan',()=>progress.track(1,()=>dr.scan()));
cleanerMain('drivers:install',token=>progress.track(2,()=>dr.install(token)));
cleanerMain('drivers:windows',async()=>{await shell.openExternal('ms-settings:windowsupdate-optionalupdates');return true;});
h('boot:status', async () => ({ status: await boot.registration(process.execPath), trace: readBootTrace() }));
h('boot:set', async (on) => {
  const result = await boot.setRegistration(process.execPath, !!on);
  if (result.ok) writeSettings({ ...readSettings(), bootPopup: !!on });
  return { ...result, trace: readBootTrace() };
});
h('boot:preview', async () => POPUP ? false : showBootCard({ secs: 27, mainSecs: 18, postSecs: 9, device: { windowsLang: (await bootCard.readDevice().catch(() => ({}))).windowsLang, cpuMHz: 3200, ramBytes: 17179869184 }, preview: true,speed:'faster' }));
ipcMain.handle('boot:open', (e) => {
  if (!popWin || popWin.isDestroyed() || popWin.webContents !== e.sender) return false;
  if (!POPUP) { showMain(); send('nav', 'startup'); return true; }
  return new Promise((resolve) => {
    try {
      const child = spawn(process.execPath, ['--open-startup'], { detached: true, stdio: 'ignore' });
      child.once('spawn', () => { child.unref(); resolve(true); });
      child.once('error', () => resolve(false));
    } catch (_) { resolve(false); }
  });
});
ipcMain.handle('boot:close', (e) => {
  if (!popWin || popWin.isDestroyed() || popWin.webContents !== e.sender) return false;
  popWin.close(); return true;
});
h('startup:suggest', async () => boot.suggest(await startup.list()));
h('cpu:temp', (o) => (o && o.live ? tools.cpuTempFast() : tools.cpuTemp()));
h('cpu:stop', () => { pawnio.stopSession(); return true; });
h('pio:status', async () => { const s = await pawnio.status(); return { installed: s.installed, version: s.version || '' }; });
h('pio:install', async () => { const r = await pawnio.install((p) => send('pio:progress', p)); return r; });
h('pio:remove', () => pawnio.remove());
h('sys:drive', () => tools.sysDriveStats());
h('dev:info', () => devinfo.read());
h('dev:save', async (text) => { const r = await dialog.showSaveDialog(mainWin, { defaultPath: 'device-info.txt', filters: [{ name: 'Text', extensions: ['txt'] }] }); if (r.canceled || !r.filePath) return false; fs.writeFileSync(r.filePath, String(text || ''), 'utf8'); return true; });
h('drv:list', () => tools.driveList());
h('drv:frag', (l) => tools.fragmentation(l));
h('drv:opt', (l, mode) => tools.optimizeDrive(prog, l, mode === 'full' ? 'full' : 'quick'));
h('bad:drives', () => tools.fixedDrives());
h('bad:health', (l) => tools.badHealth(l));
h('bad:surface', (l) => tools.chkdskSurface(l, prog));
h('ms:list', () => msapps.list());
h('ms:edge', (ids) => msapps.applyEdge(ids, dataDir()));
h('ms:remove', async (names) => {
  const chosen = [...new Set(Array.isArray(names) ? names.filter(n => msapps.APPS.some(([id]) => id === n)) : [])];
  if (!chosen.length) return [];
  const point = await system.createCleanupRestorePoint('appRemoval').catch(() => null);
  if (point?.ok !== true) return { ok: false, error: 'msRpRequired' };
  return msapps.removeApps(chosen);
});
h('ms:store', (family) => { if (/^[A-Za-z0-9._-]+_[a-z0-9]+$/.test(family || '')) { shell.openExternal('ms-windows-store://pdp/?PFN=' + family); return true; } return false; });
h('ram:free', () => tools.freeRam());
h('opt:list', () => optimize.list());
let vdController;
const vdNames={power_high:['High-performance power plan','خطة الأداء العالي'],power_balanced_battery:['Balanced power plan','خطة الطاقة المتوازنة'],visual_fx:['Visual performance','الأداء المرئي'],game_dvr:['Background game recording','التسجيل في الخلفية'],ads_tips:['Windows suggestions','اقتراحات ويندوز'],bg_apps:['Background apps','تطبيقات الخلفية'],telemetry:['Diagnostic services','خدمات التشخيص'],sysmain:['SysMain','SysMain'],indexing:['Search indexing','فهرسة البحث'],hibernate:['Hibernation','الإسبات'],'custom:extensions':['File name extensions','امتدادات الملفات'],'custom:hidden':['Ordinary hidden files','الملفات المخفية العادية'],'custom:launch':['File Explorer start page','صفحة بدء مستكشف الملفات'],'custom:transparency':['Transparency effects','تأثيرات الشفافية']};
const vd=()=>vdController||=verifiedSettings.create({dir:dataDir(),writeConfirm:async(mode,id,n)=>{
  if(!mainWin||mainWin.isDestroyed())return false;
  const ar=tl()===TL.ar,back=mode==='undo', labels=vdNames[id];if(!labels)return false;
  const result=await dialog.showMessageBox(mainWin,{type:back?'question':'warning',noLink:true,cancelId:1,defaultId:1,
    message:back?(ar?'التراجع عن هذا التعديل؟':'Undo this change?'):(ar?'تطبيق هذا التعديل؟':'Apply this change?'),detail:labels[ar?1:0]+' · '+new Intl.NumberFormat(ar?'ar-EG':'en').format(n),buttons:[back?(ar?'تراجع':'Undo'):(ar?'تطبيق':'Apply'),ar?'إلغاء':'Cancel']});return result.response===0;
}});
h('vd:list',()=>vd().list());h('vd:preview',(id,v)=>vd().preview(id,v));h('vd:apply',token=>vd().apply(token));h('vd:undo',uid=>vd().undo(uid));h('vd:custom',()=>vd().customState());
const vdLegacyIds=new Set(['telemetry','sysmain','indexing','hibernate']);let vdLegacyBusy=false;
h('vd:legacy',async id=>{
 if(!win.isWin||!vdLegacyIds.has(id)||!mainWin||mainWin.isDestroyed())return {error:'vdUnavailable'};
 if(vdLegacyBusy)return {error:'busy'};
 vdLegacyBusy=true;
 try{
  if(!await win.isAdmin())return {error:'needsAdmin'};
  const ar=tl()===TL.ar;
  const confirmation=await dialog.showMessageBox(mainWin,{type:'warning',defaultId:1,cancelId:1,noLink:true,
    message:ar?'تطبيق الإجراء السابق؟':'Apply this legacy action?',detail:vdNames[id][ar?1:0]+'\n'+(ar?'تُحفظ نسخة التراجع بالنظام السابق. لا يتوفّر تحقّق كامل ولا تراجع فردي آمن لهذا الإجراء.':'Uses the earlier Restore backup. Full verification and safe individual undo are not available for this action.'),buttons:ar?['تطبيق الإجراء السابق','إلغاء']:['Apply legacy action','Cancel']});
  if(confirmation.response!==0)return {canceled:true};
  if(!await win.isAdmin())return {error:'needsAdmin'};
  const r=await optimize.apply([id],dataDir());return {legacy:true,reported:r[0]?.ok===true};
 }finally{vdLegacyBusy=false;}
});
h('vd:startup',()=>win.isWin?storeStartup.list():{error:'vdUnavailable'});
h('vd:startupSettings',async()=>{if(!win.isWin)return false;await shell.openExternal('ms-settings:startupapps');return true;});
h('opt:undoLast', () => optimize.undoLast(dataDir()));
h('opt:undoAll', () => optimize.undoAll(dataDir()));
h('opt:undoCount', () => optimize.readUndo(dataDir()).length);
h('opt:action', (name) => (name === 'trim' ? tools.optimizeDrive(prog) : optimize.actions[name] ? optimize.actions[name]() : { ok: false }));

h('startup:list', async () => (await startup.list()).filter((e) => !boot.isPopupRunEntry(e)));
h('startup:set', (id, en) => startup.setEnabled(id, !!en));
h('apps:list', () => apps.list());
// Separate, explicitly staged queue. Never shell-interpret a registry command here.
const queueLang = () => tl() === TL.ar;
async function queueExecutable(id, original) {
  if (!win.isWin) return null;
  const entry = apps.queueEntry(id);
  const cmd = appQueue.visibleCommand(entry?.cmd);
  if (!cmd) return null;
  if (path.win32.basename(cmd.exe).toLowerCase()==='msiexec.exe' && String(entry?.regPath||'').split('\\').at(-1).toLowerCase()!==cmd.args[1].toLowerCase()) return null;
  try {
    const st = await fs.promises.lstat(cmd.exe, { bigint:true });
    const real = await fs.promises.realpath(cmd.exe);
    if (!st.isFile() || st.isSymbolicLink() || path.win32.normalize(real).toLowerCase() !== cmd.exe.toLowerCase()) return null;
    const idOf = `${st.dev}:${st.ino}:${st.size}:${st.birthtimeNs}:${st.mtimeNs}:${st.ctimeNs}`;
    if (original && (original.command !== entry.cmd || original.file !== idOf)) return null;
    return {...cmd, command:entry.cmd, file:idOf, entry};
  } catch (_) { return null; }
}
const queue = appQueue.createQueue({
  inventory:() => apps.list(), prepare:queueExecutable,
  confirm:async (item,cmd) => {
    const ar = queueLang();
    const v = await dialog.showMessageBox(mainWin, { type:'warning', noLink:true, defaultId:1, cancelId:1,
      buttons: ar ? ['فتح أداة الإزالة','إلغاء'] : ['Open uninstaller','Cancel'],
      title: ar ? 'تأكيد فتح أداة الإزالة' : 'Confirm opening the uninstaller',
      message: item.name, detail:[item.publisher,item.version,cmd.exe, ar ? 'ستُفتح أداة الإزالة الأصلية لهذا البرنامج فقط. لن يبدأ البرنامج التالي تلقائيًا.' : 'Only this program’s original uninstaller will open. The next program will not start automatically.'].filter(Boolean).join('\n') });
    return v.response === 0;
  },
  launch:(cmd,_id,closed) => new Promise(resolve => {
    const child = spawn(cmd.exe, cmd.args, {shell:false, windowsHide:false, stdio:'ignore'});
    child.once('spawn',()=>{ apps.recordQueueRemoval(cmd.entry);resolve(true); });
    child.once('error',()=>{ closed(-1);resolve(false); });
    child.once('close',code=>closed(code));
  }),
});
h('apps:uninstall', (id) => queue.locked() ? { error:'rmQueueBusy' } : apps.uninstall(id));
h('road:queue:read', () => queue.read());
h('road:queue:start', (ids) => queue.start(ids));
h('road:queue:advance', (id) => queue.advance(id));
h('road:queue:verify', (id) => queue.verify(id));
h('road:queue:stop', () => queue.stop());
h('road:queue:clear', () => queue.clear());
// ---- leftovers of a removed program: each review owns its exact scanned items ----
const loScans = new Map();
let loCleaning = false;
function sameLoName(a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); }
async function confirmLoRemoved(meta) {
  const current = await apps.list();
  if (!Array.isArray(current)) return 'appsReadFailed';
  return current.some((app) => sameLoName(app.name, meta.name)) ? 'loStillInstalled' : null;
}
h('lo:scan', async (key, name) => {
  const tracked = typeof key === 'string' && !!key;
  const meta = tracked ? apps.removedMeta(key) : typeof name === 'string' && name.trim().length >= 3 ? { name: name.trim(), publisher: '', installLocation: '' } : null;
  if (!meta) return { ok: false, reason: 'noMeta' };
  if (tracked) { const error = await confirmLoRemoved(meta); if (error) return { error }; }
  const r = await leftovers.scan(meta, { sizeOf: (p) => { try { return fs.statSync(p).isDirectory() ? 0 : fs.statSync(p).size; } catch (e) { return 0; } } });
  if (!r.ok || !r.items.length) return { ...r, name: meta.name };
  const token = crypto.randomUUID();
  for (const [id, scan] of loScans) if (scan.expires <= Date.now()) loScans.delete(id);
  while (loScans.size >= 20) loScans.delete(loScans.keys().next().value);
  loScans.set(token, { meta, tracked, expires: Date.now() + 15 * 60000, items: new Map(r.items.map((i) => [i.id, i])) });
  return { ...r, token, name: meta.name };
});
h('lo:clean', async (token, ids) => {
  if (loCleaning) return { error: 'twBusy' };
  const scan = typeof token === 'string' && loScans.get(token);
  if (!scan || scan.expires <= Date.now() || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || ids.some((id) => !scan.items.has(id))) return { error: 'loRescan' };
  const sel = ids.map((id) => scan.items.get(id));
  loCleaning = true;
  try {
    if (scan.tracked) { const error = await confirmLoRemoved(scan.meta); if (error) return { error }; }
    prog({ text: 'Creating a restore point...', pct: 0 });
    const rp = await system.createCleanupRestorePoint();
    if (!rp?.ok) return { error: 'restorePointRequired', done: 0, failed: 0, results: [] };
    if (scan.tracked) { const error = await confirmLoRemoved(scan.meta); if (error) return { error }; }
    loScans.delete(token);
    const r = await leftovers.clean(sel, dataDir(), { trash: async (p) => { const extra = selfDirs(), v = shred.inspect(p, extra); if (!v.ok || !(await shred.trash(p, extra, v.id)).ok) throw Error('recycle'); } });
    logLine({ t: Date.now(), leftovers: { done: r.done, failed: r.failed, restorePoint: true } });
    return { ...r, restorePoint: true };
  } finally { loCleaning = false; }
});
h('lo:undo', (ts) => leftovers.undo(dataDir(), ts || leftovers.lastBackup(dataDir())));
h('lo:bin', () => { try { spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' }).unref(); return true; } catch (e) { return false; } });

h('disk:bigDrives', async () => {
  const r = await tune.volumes();
  bigChoices.drive = new Set((r.items || []).map(({ root }) => root));
  return r;
});
h('disk:bigPick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'] });
  const p = r.filePaths?.[0];
  if (r.canceled || typeof p !== 'string' || !path.isAbsolute(p)) return null;
  bigChoices.folder.clear(); bigChoices.folder.add(p); return p;
});
h('disk:big', async (minMB, scope) => {
  if (bigScan) return { error: 'twBusy' };
  lastBig = new Map();
  const where = scope?.where ?? 'common';
  if (where !== 'common' && (!Object.hasOwn(bigChoices, where) || !bigChoices[where].has(scope.path))) return { error: 'bigInvalidScope' };
  const job = bigScan = { cancelled: false };const badge=progress.begin(1);
  try {
    const r = await cleaner.bigFiles(Math.max(10, Math.min(5000, +minMB || 100)), 100, process.env, {
      roots: where === 'common' ? undefined : [scope.path],
      cancelled: () => job.cancelled,
      onProgress: (p) => send('disk:bigProgress', p)
    });
    const common = cleaner.allowedRoots([{ roots: cleaner.bigCommonRoots() }]);
    const files = r.files.map(({ identity, ...f }) => {
      // Expanding the scan doesn't expand removal. Outside the existing personal folders, results are read-only.
      const canTrash = !r.stopped && cleaner.isInside(f.path, common) && shred.check(f.path, selfDirs()).ok;
      lastBig.set(f.path, { identity, canTrash });
      return { ...f, canTrash };
    });
    return { files, roots: r.roots, total: r.total, stopped: r.stopped, info: r.info };
  } finally { bigScan = null; badge.done(); }
});
h('disk:bigStop', () => { if (!bigScan) return false; bigScan.cancelled = true; return true; });
h('disk:reveal', (p) => { if (!lastBig.has(p)) return false; shell.showItemInFolder(p); return true; });
h('disk:trash', async (p) => {
  const f = lastBig.get(p);
  if (bigScan || !f?.canTrash) return false;
  // The shell action may take time. Consume this authorization so double clicks cannot trash twice.
  lastBig.delete(p);
  return (await shred.trash(p, selfDirs(), f.identity)).ok;
});

h('shred:pick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
h('shred:run', async (files) => { let n = 0, bad = 0, bytes = 0; const l = files || []; for (const f of l) { prog({ text: path.basename(f), pct: (n + bad) / Math.max(1, l.length) }); try { bytes += await cleaner.shred(f); n++; } catch (e) { bad++; } } return { n, bytes, failed: bad }; });

h('restore:list', async () => (await system.restoreList()) || []);
h('restore:create', () => system.createRestorePoint());
h('restore:open', () => system.openRestore());
h('sched:status', () => system.scheduleStatus());
h('sched:set', (on) => system.scheduleSet(!!on, process.execPath));

h('score', async () => {
  const [sys, items, st, tw] = await Promise.all([system.info(), cleaner.scan(['clean'], () => {}, process.env, { skip: ['duplicates'] }), startup.list(), optimize.list()]);
  for (const [k, v] of items.store) lastScan.set(k, v);
  return { sys, items: items.items, startupEnabled: st.filter((s) => s.enabled).length, tweaks: tw, ...system.score({ sys, scan: items.items, startupEnabled: st.filter((s) => s.enabled).length, tweaks: tw }) };
});

// ---- updates: check (manual or by frequency), download with retries, install now / download only / install when the app closes ----
const UPD_DIR = () => path.join(app.getPath('temp'), 'bplus-wt-update');
let updCandidate = null, updPending = false, updStarted = false, updFetching = false, updLaunching = false;
const relView = (r) => r && { tag: r.tag, notes: r.notes, prerelease: r.prerelease, page: r.page };
async function doCheck(auto) {
  const s = readSettings();
  const r = await updater.latest(app.getVersion(), s.includePre);
  lastRelease = r.latest;
  if (auto) writeSettings({ ...readSettings(), updLast: Date.now() });
  const skipped = !!(r.newer && r.latest && s.updSkip && s.updSkip === r.latest.tag);
  return { current: r.current, newer: r.newer && !(auto && skipped), skipped, latest: relView(r.latest), checksumRequired: !!r.newer && !updater.validSha(r.latest?.sha256) };
}
h('update:check', () => doCheck(false));
h('update:auto', async () => { if (!updater.shouldAuto(readSettings())) return { skip: true }; return doCheck(true); }); // by the chosen frequency; a skipped version stays quiet
h('update:skip', (tag) => { writeSettings({ ...readSettings(), updSkip: String(tag || '') }); return true; });
h('update:install', async (mode, expectedTag) => {
  const release = lastRelease;
  if (!release || updater.cmp(release.tag, app.getVersion()) <= 0) return { error: 'noRelease' };
  if (release.prerelease && !readSettings().includePre) return { error: 'noRelease' };
  if (expectedTag !== release.tag) return { error: 'noRelease' };
  if (!updater.validSha(release.sha256)) return { error: 'checksum' };
  if (updFetching || updLaunching || updStarted) return { error: 'busy' };
  updCandidate = null; updPending = false; updFetching = true;const badge=progress.begin(3);
  const s = readSettings(); const how = mode === 'now' ? 'now' : s.updDownloadOnly ? 'download' : s.updOnClose ? 'close' : 'now';
  const stage = (o) => send('update:stage', o);
  let file;
  try {
    let lastPulse = 0;
    file = await updater.download(release, UPD_DIR(), undefined, {
      onTry: (i, n) => { badge.unknown(); lastPulse = 0; stage({ s: 'download', n: i, of: n }); },
      onRetry: (i, n) => stage({ s: 'retry', n: i, of: n }),
      onCacheCheck: () => stage({ s: 'cache' }),
      onVerify: () => {badge.unknown();stage({ s: 'verify' });},
      onTransfer: ({ got, total }) => {
        const now = Date.now();
        if (now - lastPulse >= 125 || (total && got === total)) { lastPulse = now; badge.set(got,total);send('update:progress', { got, total }); }
      }
    });
  } catch (e) { logLine({ t: Date.now(), update: { tag: release.tag, stage: 'download', error: String(e.message || e) } }); return { error: e.code === 'checksum' ? 'checksum' : 'download', detail: String(e.message || e), dir: UPD_DIR() }; }
  finally { updFetching = false; badge.done(); }
  const candidate = updCandidate = { file, tag: release.tag, sha256: release.sha256, prerelease: release.prerelease }; stage({ s: 'verified' });
  if (how === 'download') { logLine({ t: Date.now(), update: { tag: release.tag, file, downloaded: true } }); return { ok: true, downloaded: true, file, dir: path.dirname(file) }; }
  if (how === 'close') { updPending = true; logLine({ t: Date.now(), update: { tag: release.tag, file, onClose: true } }); return { ok: true, onClose: true, dir: path.dirname(file) }; }
  return launchUpdate(candidate);
});
async function launchUpdate(candidate) {
  if (updFetching || updLaunching || updStarted) return { error: 'busy' };
  updLaunching = true;
  try {
    const { file, tag } = candidate;
    send('update:stage', { s: 'verifyLaunch' });
    const r = await updater.installVerified(candidate, { openPath: (f) => shell.openPath(f), onVerified: () => send('update:stage', { s: 'launch' }) });
    logLine({ t: Date.now(), update: { tag, file, ok: r.ok, via: r.via, reason: r.reason, detail: r.detail, rounds: r.rounds } });
    if (!r.ok) { if (!['cancelled','checksum'].includes(r.reason)) shell.showItemInFolder(file); return { error: r.reason, detail: r.detail || '', dir: path.dirname(file) }; }
    updStarted = true;
    if (r.via !== 'open') setTimeout(() => app.quit(), 1500); // when it was opened by hand the installer closes the app itself
    return { ok: true, via: r.via };
  } finally { updLaunching = false; }
}
h('update:installFile', async () => { if (!updCandidate) return { error: 'noFile' }; if (updCandidate.prerelease && !readSettings().includePre) return { error: 'noRelease' }; updPending = false; return launchUpdate(updCandidate); }); // retry, or install what "download only" saved
h('update:cancelOnClose', () => { updPending = false; return true; });
h('update:openDir', () => shell.openPath(UPD_DIR()));
// "Install when the app closes": the installer starts as the app quits (the Windows prompt appears then). If it cannot start the file stays in the update folder.
app.on('before-quit', (e) => {
  if (!updPending || updStarted || !updCandidate || (updCandidate.prerelease && !readSettings().includePre)) return;
  e.preventDefault(); updStarted = true;
  updater.installVerified(updCandidate, { openPath: (f) => shell.openPath(f) }, 1).then(async (r) => { logLine({ t: Date.now(), update: { onCloseResult: r.ok, reason: r.reason } }); if (r.reason === 'checksum') await dialog.showMessageBox({ type: 'warning', message: /^ar/i.test(app.getLocale()) ? 'لم يبدأ التحديث لأن بصمة المثبّت غير صالحة أو لا تتطابق.' : 'The update did not start because the installer checksum is missing or does not match.' }); }).finally(() => app.quit());
});
h('open:link', (u) => { if (/^https:\/\/github\.com\/Bplus-Software\//.test(u) || ['https://github.com/Bplus-Software', 'https://www.facebook.com/share/1Dc1WUNHUF/', 'https://youtube.com/@basem.sadoun', 'mailto:basem.sadoun@gmail.com'].includes(u)) { shell.openExternal(u); return true; } return false; });
h('open:logs', () => shell.openPath(dataDir()));

// ---- common Windows problems: a check reads only; a fix runs when the user presses the button (advanced ones create a restore point first) ----
const pbCtx = () => fixes.realCtx({
  startupList: () => startup.list(), startupSuggest: async () => boot.suggest(await startup.list()), startupSet: (id, en) => startup.setEnabled(id, en), sysInfo: () => system.info(),
  cleanScan: async () => {
    const r = await cleaner.scan(['clean'], () => {}, process.env, { skip: ['duplicates', ...manualTemp] });
    const safe = r.items.filter((i) => i.safety === 'safe');
    return { size: safe.reduce((a, i) => a + i.size, 0), incomplete: safe.some((i) => ['partial','unavailable'].includes(i.info?.status)) };
  },
  cleanRun: async () => {
    const r = await cleaner.scan(['clean'], () => {}, process.env, { skip: ['duplicates', ...manualTemp] });
    const ids = r.items.filter((i) => i.safety === 'safe' && canBulkClean(i)).map((i) => i.id);
    if (!ids.length && r.items.some((i) => i.safety === 'safe' && ['partial','unavailable'].includes(i.info?.status))) return { error: 'twScanUnavailable' };
    return cleaner.clean(ids, r.store, { trash: (p) => shell.trashItem(p), log: logLine });
  }
});
h('pb:list', () => fixes.list());
h('pb:check', (id) => fixes.check(String(id), pbCtx()));
h('pb:fix', async (id) => {
  const p = fixes.byId(String(id)); if (!p) return { error: 'unknown' };
  let rp = null;
  if (p.adv) {
    if (!(await win.isAdmin())) return { ok: false, needsAdmin: true };
    prog({ text: 'Creating a restore point...', pct: 0 });
    rp = await system.createCleanupRestorePoint('repair');
    if (!rp?.ok) return { ok: false, error: 'restorePointRequired', steps: [] };
  }
  const r = await fixes.fix(String(id), pbCtx(), (line) => send('pb:progress', { id, line }));
  logLine({ t: Date.now(), problem: { id, ok: r.ok, needsAdmin: !!r.needsAdmin, restorePoint: !!(rp && rp.ok), steps: (r.steps || []).map((x) => [x.k, x.ok]) } });
  return { ...r, restorePoint: !!(rp && rp.ok) };
});

// ---- registry cleaner ----
let regSnapshot = null, regBusy = false;
h('reg:scan', async () => {
  if (regBusy) return { error: 'twBusy' };
  regBusy = true; regSnapshot = null;
  try {
    const r = await registry.scan();
    if (r.error) return r;
    regSnapshot = { ...r, token: crypto.randomUUID(), expires: Date.now() + 15 * 60000 };
    return { token: regSnapshot.token, partial: r.partial, capped: r.capped, categories: r.categories, items: r.items.map(({ id, name, detail, key, cat, eligible }) => ({ id, name, detail, key, cat, eligible })) };
  } finally { regBusy = false; }
});
h('reg:clean', async (request) => {
  if (regBusy) return { error: 'twBusy' };
  if (!regSnapshot || request?.token !== regSnapshot.token || regSnapshot.expires < Date.now() || !Array.isArray(request.ids) || !request.ids.length || request.ids.length > 25 || new Set(request.ids).size !== request.ids.length) return { error: 'twRescan' };
  const snap = regSnapshot;
  const sel = request.ids.map((id) => snap.items.find((x) => x.id === id && x.eligible));
  if (sel.some((x) => !x)) return { error: 'twRescan' };
  regBusy = true;
  try {
    if (!(await win.isAdmin())) return { error: 'needsAdmin' };
    prog({ text: 'Creating a restore point...', pct: 0 });
    const rp = await system.createCleanupRestorePoint('registry');
    if (!rp?.ok) return { error: 'restorePointRequired' };
    regSnapshot = null;
    const results = await registry.remove(sel, snap.scope, dataDir());
    logLine({ t: Date.now(), registry: { removed: results.filter((x) => x.status === 'removed').length, skipped: results.filter((x) => x.status !== 'removed').length, restorePoint: true } });
    return { results };
  } finally { regBusy = false; }
});
h('reg:backups', async () => ({ items: await registry.list(dataDir()), legacy: legacyRegistry.listBackups(dataDir()).length }));
h('reg:legacyFolder', async () => {
  if (!legacyRegistry.listBackups(dataDir()).length) return false;
  return (await shell.openPath(path.join(dataDir(), 'reg-backups'))) === '';
});
h('reg:restore', async (id) => {
  if (regBusy) return { error: 'twBusy' };
  regBusy = true;
  try { return await registry.restore(dataDir(), id); } finally { regBusy = false; }
});

// ---- tools ----
const cache = new Map();
function cached(key, fn, force) {
  if (!force && cache.has(key)) return cache.get(key);
  const p = fn().then((r) => { if (Array.isArray(r) && !r.length) cache.delete(key); return r; }, (e) => { cache.delete(key); throw e; });
  cache.set(key, p); return p;
}
h('svc:list', (force) => cached('svc', () => tools.servicesList(), !!force));
h('svc:set', async (n, mode) => { const r = await tools.serviceSet(dataDir(), String(n), String(mode)); cache.delete('svc'); return r; });
h('task:list', (force) => cached('task', () => tools.tasksList(), !!force));
h('task:disable', async (p, n) => { const r = await tools.taskDisable(dataDir(), p, n); if (r.ok) cache.delete('task'); return r; });
h('game:apps', () => game.list());
h('game:start', (ids, power) => game.start(dataDir(), ids, power === true, prog));
h('game:stop', () => game.stop(dataDir()));
h('sw:list', () => tools.wingetList());
let swUpdating = false;
h('sw:upgrade', async (id) => {
  if (swUpdating) return { ok: false, status: 'busy' };
  swUpdating = true;
  try { return await progress.track(2,badge=>tools.wingetUpgrade(String(id),p=>{if(Number.isFinite(p?.pct))badge.set(p.pct,100);else if(Number.isFinite(p?.estimate))badge.set(p.estimate,100);else if(['verify','install','preparing'].includes(p?.phase))badge.unknown();send('sw:progress',p);})); }
  finally { swUpdating = false; }
});
h('ctx:list', (force) => cached('ctx', () => tools.ctxList(), !!force));
h('ctx:set', async (c, b) => { const r = await tools.ctxSet(dataDir(), String(c), !!b); if (r.ok) cache.delete('ctx'); return r; });
h('health:list', (force) => cached('health2', async () => { const r = await tune.driveHealth(); if (r.error) setImmediate(() => cache.delete('health2')); return r; }, !!force));
h('startup:inventory', async () => { const [inventory, phases] = await Promise.all([tune.startupInventory(), boot.bootInfo(8000, true)]); return { ...inventory, phases }; });
h('net:info', () => tools.netInfo());
h('net:dns', (p) => tools.dnsSet(dataDir(), String(p)));
h('net:reset', () => tools.netReset(prog));
const fdSelected = new Map(); // local picker paths only, with a fresh view and one-shot action state
const fdRecs = new Map();
let fdRunning = false;
function fdInspect(rec, p) {
  if (!rec || fdRunning) return { ok: false, reason: rec ? 'busy' : 'protBad' };
  const i = shred.inspect(String(p), selfDirs());
  rec.id = i.id; rec.lockers = []; rec.eligible = i.ok;
  const { id, ...view } = i; return view;
}
async function fdAction(rec, p, action, key, isCancelled) {
  if (!rec || !rec.id) return { ok: false, reason: 'changed' };
  if (fdRunning) return { ok: false, reason: 'busy' };
  if (action === 'close' ? !rec.lockers.some(l => `${l.pid}:${l.started}` === key) : !rec.eligible) return { ok: false, reason: 'changed' };
  fdRunning = true;
  rec.eligible = false; rec.lockers = [];
  try {
    const d = selfDirs(); const id = rec.id;
    const r = action === 'close' ? await shred.requestClose(p, d, id, key, isCancelled) : action === 'permanent' ? await shred.permanent(p, d, id) : await shred.trash(p, d, id);
    rec.lockers = r.lockers || [];
    return r;
  } catch (_) { return { ok: false, reason: 'unconfirmed' }; }
  finally { fdRunning = false; }
}
h('fd:pending', () => { const q = fdQueue; fdQueue = []; return q; });
h('fd:pick', async (kind) => {
  const r = await dialog.showOpenDialog(mainWin, { properties: kind === 'dir' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections', 'showHiddenFiles'] });
  const p = r.canceled ? [] : r.filePaths; p.forEach(x => { if(!fdSelected.has(x)) fdSelected.set(x, {}); }); return p;
});
h('fd:inspect', (p) => fdInspect(fdSelected.get(p), p));
h('fd:trash', (p) => fdAction(fdSelected.get(p), p, 'trash'));
h('fd:permanent', (p) => fdAction(fdSelected.get(p), p, 'permanent'));
h('fd:closeRetry', (p, key) => fdAction(fdSelected.get(p), p, 'close', key));
h('fd:wipe', async (p, passes) => { const r = await shred.secureWipe(String(p), +passes, (pr) => send('fd:progress', pr), selfDirs()); return r; });
h('fd:wipeStop', () => shred.wipeStop());
h('fd:media', (p) => shred.mediaType(String(p)));
h('fd:ctxGet', () => shred.ctxStatus());
h('fd:ctxSet', async (on) => { const ok = await shred.ctxSet(!!on, process.execPath, ctxLabels()); if (ok || !on) writeSettings({ ...readSettings(), fdCtx: !!on }); return ok; });
// Small right-click window: paths and action state are scoped to this window.
const fdOwn = (e, p) => { const r = fdWins.get(e.sender.id); return r && r.items.has(p) ? r : null; };
function fdRec(e, p) {
  const w = fdOwn(e, p); if (!w) return null;
  if (!fdRecs.has(w.id)) fdRecs.set(w.id, new Map());
  const m = fdRecs.get(w.id); if (!m.has(p)) m.set(p, {}); return m.get(p);
}
const fdh = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => { try { return await fn(e, ...a); } catch (err) { return { error: String((err && err.message) || err) }; } });
fdh('fdw:init', (e) => { const r = fdWins.get(e.sender.id); return r ? { mode: r.mode, items: [...r.items], isWin: win.isWin } : { mode: 'force', items: [] }; });
fdh('fdw:inspect', (e, p) => fdInspect(fdRec(e, p), p));
fdh('fdw:closeRetry', (e, p, key) => fdAction(fdOwn(e,p)?.mode === 'force' && fdRec(e,p), p, 'close', key, () => !fdOwn(e,p)));
fdh('fdw:media', (e, p) => (fdOwn(e, p) ? shred.mediaType(String(p)) : 'unknown'));
fdh('fdw:started', (e) => { const r = fdWins.get(e.sender.id); if (r) r.started = true; return true; });
fdh('fdw:trash', (e, p) => fdAction(fdOwn(e,p)?.mode === 'force' && fdRec(e,p), p, 'trash'));
fdh('fdw:permanent', (e, p) => fdAction(fdOwn(e,p)?.mode === 'force' && fdRec(e,p), p, 'permanent'));
fdh('fdw:wipe', (e, p, passes) => (fdOwn(e, p) ? shred.secureWipe(String(p), +passes, (pr) => e.sender.send('fdw:progress', { stage: 'delete', ...pr }), selfDirs()) : { ok: false, reason: 'protBad' }));
fdh('fdw:stop', () => { shred.wipeStop(); vscan.stop(); return true; });
// "Scan for viruses": our own local checks of the paths this window was opened with. Nothing is deleted; the user can quarantine (restorable) what the result lists.
fdh('fdw:scan', async (e) => {
  const r = fdWins.get(e.sender.id); if (!r) return { ok: false, reason: 'protBad' };
  r.started = true; const all = { ok: true, checked: 0, skipped: 0, unreadable: 0, more: false, found: [], ran: [], notRun: [], hashList: false };
  for (const p of r.items) {
    const x = await vscan.scan(p, { tmpDir: app.getPath('temp'), onProgress: (pr) => e.sender.send('fdw:progress', pr) });
    if (!x.ok) { if (x.reason === 'stopped') return { ok: false, reason: 'stopped' }; all.unreadable++; continue; }
    all.checked += x.checked; all.skipped += x.skipped; all.unreadable += x.unreadable; all.more = all.more || x.more; all.found.push(...x.found);
    for (const k of x.ran) if (!all.ran.includes(k)) all.ran.push(k); for (const k of x.notRun) if (!all.notRun.includes(k)) all.notRun.push(k);
  }
  r.found = new Map(all.found.map((x) => [x.path, x]));
  logLine({ t: Date.now(), vscan: { checked: all.checked, found: all.found.length } });
  return all;
});
fdh('fdw:quarantine', async (e, paths) => {
  const r = fdWins.get(e.sender.id); if (!r || !r.found) return [];
  const sel = (Array.isArray(paths) ? paths : []).filter((p) => r.found.has(p));
  const idOf = (p) => 'vs' + crypto.createHash('sha1').update(p).digest('hex').slice(0, 10);
  guard.addItems(sel.map((p) => ({ id: idOf(p), label: path.basename(p), cat: 'suspicious', acts: [{ t: 'file', orig: p }] })));
  const res = await guard.quarantine(dataDir(), sel.map(idOf));
  return sel.map((p, i) => ({ path: p, ok: !!(res[i] && res[i].ok) }));
});
fdh('fdw:reveal', (e, p) => { const r = fdWins.get(e.sender.id); if (r && r.found && r.found.has(p)) { shell.showItemInFolder(p); return true; } return false; });
fdh('fdw:fit', (e, h) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w || w.isDestroyed()) return false; const wa = require('electron').screen.getDisplayMatching(w.getBounds()).workArea; const [cw] = w.getContentSize(); w.setContentSize(cw, Math.max(200, Math.min(Math.round(+h || 0), 640, wa.height - 80))); w.center(); return true; });
fdh('fdw:close', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.close(); return true; });
h('guard:scan', () => guard.scan((p) => send('guard:progress', p)));
h('guard:stop', () => guard.scanStop());
h('guard:quarantine', (ids) => guard.quarantine(dataDir(), (Array.isArray(ids) ? ids : []).map(String)));
h('guard:qlist', () => guard.qlist(dataDir()));
h('guard:restore', (id) => guard.restore(dataDir(), String(id)));
h('guard:qdelete', (id) => guard.qdelete(dataDir(), String(id)));
h('net:flush', () => tools.dnsFlush());
h('net:diag', () => netdiag.run((p) => send('net:progress', p)));
h('net:diagStop', () => netdiag.abort());
const mapChoices = new Set();
let mapBusy = false, mapResults = new Set();
h('map:volumes', async () => {
  const r = await tune.volumes();
  for (const v of r.items || []) mapChoices.add(v.root);
  return r;
});
h('map:pick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'] });
  const picked = r.filePaths[0];
  if (r.canceled || !/^[A-Z]:\\/i.test(picked || '')) return null;
  mapChoices.add(picked); return picked;
});
h('map:scan', async (dir) => {
  if (mapBusy || compareBusy) return { error: 'twBusy' };
  if (!mapChoices.has(dir) && !mapResults.has(dir)) return { error: 'twMapReadFailed' };
  mapBusy = true;const badge=progress.begin(1);
  try {
    const r = await tune.scanSpace(dir);
    if (!r.error) { mapChoices.add(r.dir); mapResults = new Set([r.dir, ...r.items.map((x) => x.path)]); r.tiles = tune.tiles([...r.items.slice(0, 11), { name: '', group: 'other', size: r.other + r.items.slice(11).reduce((sum, x) => sum + x.size, 0) }, { name: '', group: 'files', size: r.filesHere }]); }
    return r;
  } finally { mapBusy = false; badge.done(); }
});
h('map:reveal', async (p) => (mapResults.has(p) && (await shell.openPath(p)) === ''));

// Roadmap: telemetry remains local; no timers here. One process sample at a time
// and only while a visible main window requests it.
h('road:reliability', days => roadmap.reliability(days));
h('road:boot', () => roadmap.bootHistory());
let roadProcess = null;
h('road:processes', async () => {
  if (!mainWin || !mainWin.isVisible() || mainWin.isMinimized()) return {error:'rmUnavailable'};
  if (!roadProcess) roadProcess = roadmap.processes().finally(() => { roadProcess = null; });
  return roadProcess;
});
h('road:battery', () => roadmap.battery());
function openWinTool(exe,args) {
  if (!win.isWin) return false;
  const root = process.env.SystemRoot;
  if (!root || !/^[A-Z]:\\/i.test(root)) return false;
  return new Promise(resolve => {
    const p = spawn(path.win32.join(root,'System32',exe),args,{detached:true,stdio:'ignore',shell:false});
    p.once('error',()=>resolve(false));p.once('spawn',()=>{p.unref();resolve(true);});
  });
}
h('road:openTool', (tool) => {
  if (tool==='reliability') return openWinTool('perfmon.exe',['/rel']);
  if (tool==='task') return openWinTool('Taskmgr.exe',[]);
  if (tool==='disk') return openWinTool('resmon.exe',[]);
  return false;
});
let oldBatteryFolder = null, batteryReportBusy = false;
h('road:batteryReport', async () => {
  if (!win.isWin || batteryReportBusy) return false;
  batteryReportBusy = true; let keep = false, folder;
  try {
    const read = await roadmap.battery(); if (read?.present !== true) return false;
    folder = await fs.promises.mkdtemp(path.join(app.getPath('temp'),'bplus-battery-'));
    const file = path.join(folder,'Battery-report.html');
    const root=process.env.SystemRoot;
    if(!root||!path.win32.isAbsolute(root))return false;
    const r = await win.run(path.win32.join(root,'System32','powercfg.exe'),['/batteryreport','/output',file],{timeout:18000});
    if (!r.ok) return false;
    const stat = await fs.promises.lstat(file);
    if (!stat.isFile() || stat.size < 100) return false;
    if (await shell.openPath(file) !== '') return false;
    keep = true;
    if (oldBatteryFolder) await fs.promises.rm(oldBatteryFolder,{recursive:true,force:true}).catch(()=>{});
    oldBatteryFolder = folder;
    return true;
  } finally {
    if (!keep && folder) await fs.promises.rm(folder,{recursive:true,force:true}).catch(()=>{});
    batteryReportBusy = false;
  }
});
let compareBusy=false;
function fromCompare(a,b,ext=null) {
  const result=roadmap.readSnapshots(dataDir());
  if (result.error) return result;
  return roadmap.compare(result.items.find(x=>x.id===a),result.items.find(x=>x.id===b),ext);
}
h('road:space:list', root => {
  if (!mapChoices.has(root) && !mapResults.has(root)) return {error:'rmUnavailable'};
  const r=roadmap.readSnapshots(dataDir());
  if (r.error) return r;
  return {items:r.items.filter(x=>roadmap.keyOf(x.root)===roadmap.keyOf(root)).map(roadmap.summary).sort((a,b)=>b.at-a.at)};
});
h('road:space:save', async root => {
  if (compareBusy || mapBusy || (!mapChoices.has(root) && !mapResults.has(root))) return {error:'rmUnavailable'};
  compareBusy=true;
  try {
    const r=roadmap.readSnapshots(dataDir()); if(r.error)return r;
    if(r.items.length>=15)return {error:'rmStorageLimit'};
    const snap=await roadmap.scanSpaceRecord(root);if (snap.error)return snap;
    if(!roadmap.writeSnapshots(dataDir(),[snap,...r.items]))return {error:'rmStorageLimit'};
    return {item:roadmap.summary(snap)};
  } finally {compareBusy=false;}
});
h('road:space:drop', async id => {
  if (compareBusy) return {error:'rmUnavailable'};
  const r=roadmap.readSnapshots(dataDir());
  if(r.error||!r.items.some(x=>x.id===id))return {error:'rmUnavailable'};
  return roadmap.writeSnapshots(dataDir(),r.items.filter(x=>x.id!==id))?{ok:true}:{error:'rmUnavailable'};
});
h('road:space:compare', (a,b,ext) => fromCompare(a,b,ext));
h('road:space:export', async (a,b,ext) => {
  const report=fromCompare(a,b,ext);if(report.error)return report;
  const title=tl()===TL.ar?'حفظ تقرير مقارنة المساحة':'Save the space comparison';
  const p=await dialog.showSaveDialog(mainWin,{title,defaultPath:'Bplus-space-comparison.json',filters:[{name:'JSON',extensions:['json']}]});
  if(p.canceled||!p.filePath)return {canceled:true};
  try { await fs.promises.writeFile(p.filePath,JSON.stringify({version:1,unit:'logical bytes',...report,extension:ext},null,2),{flag:'wx'}); return {ok:true}; }
  catch (_) { return {error:'rmExportFailed'}; }
});


h('wipe:start', (l) => tools.wipeStart(String(l), (state) => send('wipe:state', state)));
h('wipe:stop', (id) => tools.wipeStop(id));
h('wipe:running', () => tools.wipeRunning());

// ---- duplicates: show groups of identical files, the user picks which copies to move to the Recycle Bin ----
let lastDupGroups = [];
const { retainedCopy } = require('./lib/dupverify');
let dupDeleting = false;
h('dup:drives', () => 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((l) => { try { return fs.existsSync(l + ':\\'); } catch (e) { return false; } }).map((l) => l + ':\\'));
h('dup:pickFolder', async () => { const r = await dialog.showOpenDialog(mainWin, { properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
h('dup:scan', async (o) => {
  const t = cleaner.buildTargets().find((x) => x.id === 'duplicates');
  const mode = o && o.mode === 'deep' ? 'deep' : 'quick';
  let roots = null; // null = the common folders (Downloads, Desktop, Documents)
  if (o?.where && !['common', 'drive', 'folder'].includes(o.where)) return { error: 'dupUnavailable' };
  if (o?.where === 'drive' || o?.where === 'folder') {
    const p = o.path;
    const allowed = typeof p === 'string' && (o.where === 'drive' ? /^[A-Za-z]:\\$/.test(p) : path.isAbsolute(p));
    if (!allowed || !(await fs.promises.stat(p).catch(() => null))?.isDirectory()) {
      lastDupGroups = [];
      return { error: 'dupUnavailable' };
    }
    roots = [p];
  }
  const r = await cleaner.scanDuplicates(t, { roots, mode, onProgress: prog });
  lastDupGroups = r.groups.slice(0, 300);
  return { groups: r.groups.slice(0, 300).map((g, gi) => ({ id: gi, files: g.map((f) => ({ path: f.path, size: f.size, mtime: f.mtime })) })), total: r.groups.length, size: r.size, mode, info: r.info };
});
h('dup:delete', async (paths) => {
  if (dupDeleting) return { error: 'Duplicate check already running' };
  dupDeleting = true;
  const groups = lastDupGroups; lastDupGroups = [];
  const want = new Set(Array.isArray(paths) ? paths : []);
  let deleted = 0, freed = 0, skipped = 0, unverified = 0;
  try {
    for (const g of groups) {
      const selected = g.filter(f => want.has(f.path));
      const retained = g.filter(f => !want.has(f.path));
      for (const f of selected) {
        try {
          const extra = selfDirs();
          const i = shred.inspect(f.path, extra);
          if (!i.ok || i.isDir || cleaner.dupExcluded(f.path)) { skipped++; continue; }
          let exact = false;
          for (const k of retained) { if (await retainedCopy(f, k)) { exact = true; break; } }
          if (!exact) { skipped++; unverified++; continue; }
          const moved = await shred.trash(f.path, extra, i.id);
          if (!moved.ok) { skipped++; continue; }
          deleted++; freed += f.size; logLine({ t: Date.now(), dup: f.path, size: f.size });
        } catch (_) { skipped++; }
      }
    }
  } finally { dupDeleting = false; }
  return { deleted, freed, skipped, unverified };
});

// ---- warm the tool lists in the background so the pages open instantly ----
app.whenReady().then(() => {
  if (!win.isWin || process.argv.includes('--auto-clean') || fdargs.parse(process.argv).length) return;
  setTimeout(async () => { for (const [k, fn] of [['svc', () => tools.servicesList()], ['task', () => tools.tasksList()], ['ctx', () => tools.ctxList()], ['health', () => tools.diskHealth()]]) { try { await cached(k, fn); } catch (e) {} await new Promise((r) => setTimeout(r, 1500)); } }, 12000);
});
