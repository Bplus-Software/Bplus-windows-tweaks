'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const win = require('./lib/win');
const cleaner = require('./lib/clean');
const optimize = require('./lib/optimize');
const startup = require('./lib/startup');
const apps = require('./lib/apps');
const system = require('./lib/system');
const updater = require('./lib/updater');

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const logFile = () => path.join(dataDir(), 'clean-log.jsonl');
const defaults = { lang: 'auto', theme: 'dark', autoCheck: true, includePre: true };
function readSettings() { try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch (e) { return { ...defaults }; } }
function writeSettings(s) { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 1)); }
function logLine(o) { try { fs.appendFileSync(logFile(), JSON.stringify(o) + '\n'); } catch (e) {} }

let mainWin = null;
let lastScan = new Map();
let lastBig = [];
let lastRelease = null;
const send = (ch, d) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, d); };

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });

async function autoClean() {
  const { items, store } = await cleaner.scan(['clean']);
  const ids = items.filter((i) => i.safety === 'safe').map((i) => i.id);
  const r = await cleaner.clean(ids, store, { log: (o) => logLine({ ...o, auto: true }) });
  logLine({ t: Date.now(), auto: true, summary: { freed: r.freed, deleted: r.deleted, skipped: r.skipped } });
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1120, height: 720, minWidth: 900, minHeight: 600, backgroundColor: '#181a1f', title: 'B+ Windows Tweaks',
    icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWin.setMenu(null);
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  mainWin.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(async () => {
  if (process.argv.includes('--auto-clean')) { try { await autoClean(); } catch (e) {} app.quit(); return; }
  createWindow();
});
app.on('window-all-closed', () => app.quit());

const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => { try { return await fn(...a); } catch (err) { return { error: String((err && err.message) || err) }; } });

h('app:boot', async () => ({ version: app.getVersion(), locale: app.getLocale(), settings: readSettings(), isWin: win.isWin, exe: process.execPath, dataDir: dataDir() }));
h('settings:set', (s) => { const cur = { ...readSettings(), ...s }; writeSettings(cur); return cur; });
h('sys:info', () => system.info());
h('sys:relaunchAdmin', async () => {
  if (!win.isWin) return false;
  const r = await win.ps(`Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}' -Verb RunAs`);
  if (r.ok) app.quit();
  return r.ok;
});

h('clean:scan', async (groups) => {
  const g = Array.isArray(groups) && groups.every((x) => ['clean', 'privacy'].includes(x)) ? groups : ['clean'];
  const { items, store } = await cleaner.scan(g, (p) => send('clean:progress', p));
  for (const [k, v] of store) lastScan.set(k, v);
  return items;
});
h('clean:run', async (ids) => {
  const valid = cleaner.buildTargets().map((t) => t.id);
  const sel = (ids || []).filter((x) => valid.includes(x));
  const r = await cleaner.clean(sel, lastScan, { trash: (p) => shell.trashItem(p), log: logLine });
  logLine({ t: Date.now(), summary: { freed: r.freed, deleted: r.deleted, skipped: r.skipped }, ids: sel });
  for (const id of sel) lastScan.delete(id);
  return r;
});
h('clean:reveal', (p) => { for (const f of lastScan.values()) if (f.some((x) => x.path === p)) { shell.showItemInFolder(p); return true; } return false; });
h('clean:log', () => { try { return fs.readFileSync(logFile(), 'utf8').trim().split('\n').slice(-200).map((l) => JSON.parse(l)).filter((x) => x.summary).slice(-20); } catch (e) { return []; } });

h('opt:list', () => optimize.list());
h('opt:apply', (ids) => optimize.apply(ids, dataDir()));
h('opt:undoLast', () => optimize.undoLast(dataDir()));
h('opt:undoAll', () => optimize.undoAll(dataDir()));
h('opt:undoCount', () => optimize.readUndo(dataDir()).length);
h('opt:action', (name) => (optimize.actions[name] ? optimize.actions[name]() : { ok: false }));

h('startup:list', () => startup.list());
h('startup:set', (id, en) => startup.setEnabled(id, !!en));
h('apps:list', () => apps.list());
h('apps:uninstall', (id) => apps.uninstall(id));

h('disk:big', async (minMB) => { const r = await cleaner.bigFiles(Math.max(10, Math.min(5000, +minMB || 100))); lastBig = r.files.map((f) => f.path); return r.files; });
h('disk:reveal', (p) => { if (lastBig.includes(p)) { shell.showItemInFolder(p); return true; } return false; });
h('disk:trash', async (p) => { if (!lastBig.includes(p)) return false; await shell.trashItem(p); lastBig = lastBig.filter((x) => x !== p); return true; });

h('shred:pick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
h('shred:run', async (files) => { let n = 0, bytes = 0; for (const f of files || []) { try { bytes += await cleaner.shred(f); n++; } catch (e) {} } return { n, bytes }; });

h('restore:list', async () => (await system.restoreList()) || []);
h('restore:create', () => system.createRestorePoint());
h('restore:open', () => system.openRestore());
h('sched:status', () => system.scheduleStatus());
h('sched:set', (on) => system.scheduleSet(!!on, process.execPath));

h('score', async () => {
  const [sys, items, st, tw] = await Promise.all([system.info(), cleaner.scan(['clean']), startup.list(), optimize.list()]);
  for (const [k, v] of items.store) lastScan.set(k, v);
  return { sys, items: items.items, startupEnabled: st.filter((s) => s.enabled).length, tweaks: tw, ...system.score({ sys, scan: items.items, startupEnabled: st.filter((s) => s.enabled).length, tweaks: tw }) };
});

h('update:check', async () => {
  const s = readSettings();
  const r = await updater.latest(app.getVersion(), s.includePre);
  lastRelease = r.latest;
  return { current: r.current, newer: r.newer, latest: r.latest && { tag: r.latest.tag, notes: r.latest.notes, prerelease: r.latest.prerelease, page: r.latest.page } };
});
h('update:install', async () => {
  if (!lastRelease) return { error: 'no release' };
  const file = await updater.download(lastRelease, path.join(app.getPath('temp'), 'bplus-wt-update'), (p) => send('update:progress', p));
  updater.install(file);
  setTimeout(() => app.quit(), 1500);
  return { ok: true };
});
h('open:link', (u) => { if (/^https:\/\/github\.com\/Bplus-Software\//.test(u)) { shell.openExternal(u); return true; } return false; });
h('open:logs', () => shell.openPath(dataDir()));
