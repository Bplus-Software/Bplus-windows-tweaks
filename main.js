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
const registry = require('./lib/registry');
const tools = require('./lib/tools');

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
const prog = (p) => send('job:progress', p);
const send = (ch, d) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, d); };

app.setAppUserModelId('com.bplussoftware.windowstweaks');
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
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), autoHideMenuBar: true,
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

h('clean:scan', async (groups, only) => {
  const g = Array.isArray(groups) && groups.every((x) => ['clean', 'privacy'].includes(x)) ? groups : ['clean'];
  const { items, store } = await cleaner.scan(g, (p) => send('clean:progress', p), process.env, { skip: only ? [] : ['duplicates'], only: only || undefined });
  for (const [k, v] of store) lastScan.set(k, v);
  return items;
});
h('clean:run', async (ids) => {
  const valid = cleaner.buildTargets().map((t) => t.id).filter((x) => x !== 'duplicates'); // duplicates go through dup:delete (per-file choice)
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
h('opt:action', (name) => (name === 'trim' ? tools.optimizeDrive(prog) : optimize.actions[name] ? optimize.actions[name]() : { ok: false }));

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
h('shred:run', async (files) => { let n = 0, bytes = 0; const l = files || []; for (const f of l) { prog({ text: path.basename(f), pct: n / Math.max(1, l.length) }); try { bytes += await cleaner.shred(f); n++; } catch (e) {} } return { n, bytes }; });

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

h('update:check', async () => {
  const s = readSettings();
  const r = await updater.latest(app.getVersion(), s.includePre);
  lastRelease = r.latest;
  return { current: r.current, newer: r.newer, latest: r.latest && { tag: r.latest.tag, notes: r.latest.notes, prerelease: r.latest.prerelease, page: r.latest.page } };
});
h('update:install', async () => {
  if (!lastRelease) return { error: 'no release' };
  const file = await updater.download(lastRelease, path.join(app.getPath('temp'), 'bplus-wt-update'), (p) => send('update:progress', p));
  const started = await updater.install(file);
  if (!started) return { error: 'The installer could not start (administrator permission was refused). The file is in ' + path.dirname(file) };
  setTimeout(() => app.quit(), 1500);
  return { ok: true };
});
h('open:link', (u) => { if (/^https:\/\/github\.com\/Bplus-Software\//.test(u)) { shell.openExternal(u); return true; } return false; });
h('open:logs', () => shell.openPath(dataDir()));

// ---- registry cleaner ----
let lastReg = [];
h('reg:scan', async () => { const r = await registry.scan(); lastReg = r.items; return r; });
h('reg:clean', async (ids) => {
  const sel = lastReg.filter((x) => (ids || []).includes(x.id));
  if (!sel.length) return { done: 0, failed: 0 };
  prog({ text: 'Creating a restore point...', pct: 0 });
  const rp = await system.createRestorePoint();
  const r = await registry.clean(sel, dataDir(), (p) => prog({ text: p.text, pct: 0.1 + 0.9 * p.pct }));
  lastReg = lastReg.filter((x) => !(ids || []).includes(x.id));
  logLine({ t: Date.now(), registry: { removed: r.done, failed: r.failed, restorePoint: !!(rp && rp.ok) } });
  return { ...r, restorePoint: !!(rp && rp.ok) };
});
h('reg:backups', () => registry.listBackups(dataDir()));
h('reg:restore', (id) => registry.restore(String(id), dataDir()));

// ---- tools ----
const cache = new Map();
function cached(key, fn, force) {
  if (!force && cache.has(key)) return cache.get(key);
  const p = fn().then((r) => { if (Array.isArray(r) && !r.length) cache.delete(key); return r; }, (e) => { cache.delete(key); throw e; });
  cache.set(key, p); return p;
}
h('svc:list', (force) => cached('svc', () => tools.servicesList(), !!force));
h('svc:set', async (n, mode) => { const r = await tools.serviceSet(dataDir(), String(n), String(mode)); if (r.ok) cache.delete('svc'); return r; });
h('task:list', (force) => cached('task', () => tools.tasksList(), !!force));
h('task:disable', async (p, n) => { const r = await tools.taskDisable(dataDir(), p, n); if (r.ok) cache.delete('task'); return r; });
h('game:apps', async () => ({ apps: await tools.gameApps(), active: tools.gameActive() }));
h('game:start', (ids, power) => tools.gameStart(dataDir(), (ids || []).map(Number), !!power, prog));
h('game:stop', () => tools.gameStop());
h('sw:list', () => tools.wingetList());
h('sw:upgrade', (id) => tools.wingetUpgrade(String(id), prog));
h('ctx:list', (force) => cached('ctx', () => tools.ctxList(), !!force));
h('ctx:set', async (c, b) => { const r = await tools.ctxSet(dataDir(), String(c), !!b); if (r.ok) cache.delete('ctx'); return r; });
h('health:list', (force) => cached('health', () => tools.diskHealth(), !!force));
h('net:info', () => tools.netInfo());
h('net:dns', (p) => tools.dnsSet(dataDir(), String(p)));
h('net:reset', () => tools.netReset(prog));
let mapRoots = new Set();
h('map:scan', async (dir) => { const r = await tools.diskMap(String(dir || 'C:\\')); if (r.items) r.items.forEach((i) => mapRoots.add(i.path)); return r; });
h('map:reveal', (p) => { if (mapRoots.has(p)) { shell.openPath(p); return true; } return false; });
h('wipe:start', (l) => tools.wipeStart(String(l), (code) => send('wipe:done', code)));
h('wipe:stop', () => tools.wipeStop());
h('wipe:running', () => tools.wipeRunning());

// ---- duplicates: show groups of identical files, the user picks which copies to move to the Recycle Bin ----
let lastDupGroups = [];
h('dup:scan', async () => {
  const t = cleaner.buildTargets().find((x) => x.id === 'duplicates');
  const r = await cleaner.scanDuplicates(t);
  lastDupGroups = r.groups;
  return { groups: r.groups.slice(0, 300).map((g, gi) => ({ id: gi, files: g.map((f) => ({ path: f.path, size: f.size, mtime: f.mtime })) })), total: r.groups.length, size: r.size };
});
h('dup:delete', async (paths) => {
  const roots = cleaner.allowedRoots(cleaner.buildTargets());
  const want = new Set(paths || []); let deleted = 0, freed = 0, skipped = 0;
  for (const g of lastDupGroups) {
    const sel = g.filter((f) => want.has(f.path));
    if (!sel.length) continue;
    if (sel.length >= g.length) { skipped += sel.length; continue; }            // always keep at least one copy
    for (const f of sel) {
      try {
        const st = fs.statSync(f.path);
        if (!cleaner.isInside(f.path, roots) || st.size !== f.size || Math.abs(st.mtimeMs - f.mtime) > 1) { skipped++; continue; } // changed since the scan
        await shell.trashItem(f.path); deleted++; freed += f.size; logLine({ t: Date.now(), dup: f.path, size: f.size });
      } catch (e) { skipped++; }
    }
  }
  lastDupGroups = [];
  return { deleted, freed, skipped };
});

// ---- warm the tool lists in the background so the pages open instantly ----
app.whenReady().then(() => {
  if (!win.isWin || process.argv.includes('--auto-clean')) return;
  setTimeout(async () => { for (const [k, fn] of [['svc', () => tools.servicesList()], ['task', () => tools.tasksList()], ['ctx', () => tools.ctxList()], ['health', () => tools.diskHealth()]]) { try { await cached(k, fn); } catch (e) {} await new Promise((r) => setTimeout(r, 1500)); } }, 12000);
});
