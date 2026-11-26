'use strict';
// Conservative registry cleaner: only entries that point to files that no longer exist.
const fs = require('fs');
const path = require('path');
const win = require('./win');

const PREFIXES = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\',
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\',
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\',
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\',
  'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Installer\\Folders',
  'HKCU\\Software\\Classes\\Applications\\'
].map((x) => x.toLowerCase());

function keyAllowed(key) {
  const k = String(key).toLowerCase();
  if (k.includes('..')) return false;
  return PREFIXES.some((p) => (p.endsWith('\\') ? k.startsWith(p) && k.length > p.length : k === p));
}

function expandEnv(s) { return String(s).replace(/%([^%]+)%/g, (m, n) => process.env[n] || m); }

// Extract the program path from a command line. Returns null when it cannot be told safely.
function exeOf(cmd) {
  let c = expandEnv(String(cmd || '').trim());
  if (!c) return null;
  let m = c.match(/^"([^"]+)"/);
  if (m) c = m[1];
  else {
    m = c.match(/^(.+?\.(?:exe|bat|cmd|com|msc|scr))(?:\s|$)/i);
    if (m) c = m[1]; else if (!/^[a-z]:\\/i.test(c)) return null; else if (/\s/.test(c) && !/\.[a-z0-9]{2,4}$/i.test(c)) return null;
  }
  if (!/^[a-z]:\\/i.test(c)) return null;       // only absolute paths on a drive
  if (/%/.test(c)) return null;
  return c;
}
const driveExists = (p) => { try { return fs.existsSync(p.slice(0, 3)); } catch (e) { return false; } };
function missing(p) { return !!p && driveExists(p) && !fs.existsSync(p); }

const CATS = {
  run_broken: 'review', uninstall_orphan: 'review', shared_dlls: 'review', app_paths: 'safe', muicache: 'safe', installer_folders: 'review', open_with: 'review'
};

const RUN_KEYS = ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'];
const MUI_KEY = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache';
const SHARED_KEY = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs';
const FOLDERS_KEY = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Installer\\Folders';
const MUI_SUFFIX = /\.(FriendlyAppName|ApplicationCompany)$/i;
const asArr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// Each part returns { found: [...], checked: n } so the page can show what was really looked at.
async function scanRun() {
  const found = []; let checked = 0;
  for (const key of RUN_KEYS) {
    const vals = (await win.regQuery(key)) || {};
    for (const [name, v] of Object.entries(vals)) { checked++; const exe = exeOf(v.data); if (missing(exe)) found.push({ cat: 'run_broken', kind: 'value', key, name, detail: exe }); }
  }
  return { found, checked };
}
async function scanUninstall() {
  const un = await win.psJson(`$k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; foreach($p in $k){ if(Test-Path $p){ Get-ChildItem $p | ForEach-Object { $i=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; if($i.DisplayName -and -not $i.SystemComponent){ [pscustomobject]@{Key=($_.Name -replace '^HKEY_LOCAL_MACHINE','HKLM' -replace '^HKEY_CURRENT_USER','HKCU'); Name=$i.DisplayName; Un=$i.UninstallString; Loc=$i.InstallLocation} } } } }`, { timeout: 90000 });
  const list = asArr(un); const found = [];
  for (const e of list) {
    const uexe = exeOf(e.Un); const loc = e.Loc ? expandEnv(e.Loc).replace(/[\\/]+$/, '') : '';
    if (!uexe || /msiexec/i.test(String(e.Un))) continue;
    if (missing(uexe) && (!loc || (/^[a-z]:\\/i.test(loc) && driveExists(loc) && !fs.existsSync(loc)))) found.push({ cat: 'uninstall_orphan', kind: 'key', key: e.Key, name: e.Name, detail: uexe });
  }
  return { found, checked: list.length };
}
async function scanAppPaths() {
  const ap = await win.psJson(`$k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths'; foreach($p in $k){ if(Test-Path $p){ Get-ChildItem $p | ForEach-Object { [pscustomobject]@{Key=($_.Name -replace '^HKEY_LOCAL_MACHINE','HKLM' -replace '^HKEY_CURRENT_USER','HKCU'); Def=(Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).'(default)'} } } }`, { timeout: 60000 });
  const list = asArr(ap); const found = [];
  for (const e of list) { const exe = exeOf(e.Def); if (missing(exe)) found.push({ cat: 'app_paths', kind: 'key', key: e.Key, name: path.basename(e.Key), detail: exe }); }
  return { found, checked: list.length };
}
async function scanShared() {
  const sd = (await win.regQuery(SHARED_KEY)) || {}; const found = []; const names = Object.keys(sd);
  for (const name of names) { const p = expandEnv(name); if (/^[a-z]:\\/i.test(p) && missing(p)) found.push({ cat: 'shared_dlls', kind: 'value', key: SHARED_KEY, name, detail: p }); }
  return { found, checked: names.length };
}
async function scanMui() {
  // value names look like "C:\path\app.exe.FriendlyAppName" and "...ApplicationCompany": group both per program
  const mc = (await win.regQuery(MUI_KEY)) || {}; const byPath = new Map();
  for (const name of Object.keys(mc)) {
    if (!MUI_SUFFIX.test(name)) continue;
    const p = expandEnv(name.replace(MUI_SUFFIX, ''));
    if (!/^[a-z]:\\/i.test(p)) continue;
    if (!byPath.has(p)) byPath.set(p, []);
    byPath.get(p).push(name);
  }
  const found = [];
  for (const [p, names] of byPath) if (missing(p)) found.push({ cat: 'muicache', kind: 'values', key: MUI_KEY, name: path.basename(p), names, detail: p });
  return { found, checked: byPath.size };
}
async function scanFolders() {
  const fo = (await win.regQuery(FOLDERS_KEY)) || {}; const found = []; const names = Object.keys(fo);
  for (const name of names) {
    const p = expandEnv(name).replace(/[\\/]+$/, '');
    if (/^[a-z]:\\[^%]+/i.test(p) && driveExists(p) && !fs.existsSync(p)) found.push({ cat: 'installer_folders', kind: 'value', key: FOLDERS_KEY, name, detail: p });
  }
  return { found, checked: names.length };
}
async function scanOpenWith() {
  const ow = await win.psJson(`$p='HKCU:\\Software\\Classes\\Applications'; if(Test-Path $p){ Get-ChildItem $p | ForEach-Object { $c=(Get-ItemProperty -LiteralPath ($_.PSPath + '\\shell\\open\\command') -ErrorAction SilentlyContinue).'(default)'; if($c){ [pscustomobject]@{Key=($_.Name -replace '^HKEY_CURRENT_USER','HKCU'); Cmd=$c} } } }`, { timeout: 60000 });
  const list = asArr(ow); const found = [];
  for (const e of list) { const exe = exeOf(e.Cmd); if (missing(exe)) found.push({ cat: 'open_with', kind: 'key', key: e.Key, name: path.basename(e.Key), detail: exe }); }
  return { found, checked: list.length };
}

async function scan() {
  const parts = { run_broken: scanRun, uninstall_orphan: scanUninstall, app_paths: scanAppPaths, shared_dlls: scanShared, muicache: scanMui, installer_folders: scanFolders, open_with: scanOpenWith };
  const names = Object.keys(parts);
  const res = await Promise.all(names.map((n) => parts[n]().catch(() => ({ found: [], checked: 0, failed: true }))));
  const items = []; const stats = {};
  names.forEach((n, i) => { stats[n] = { checked: res[i].checked, found: res[i].found.length, failed: !!res[i].failed }; items.push(...res[i].found); });
  items.forEach((f, i) => { f.id = 'r' + i; f.safety = CATS[f.cat]; });
  return { items, stats };
}

function backupDir(dataDir) { return path.join(dataDir, 'reg-backups'); }

async function clean(items, dataDir, onProgress) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(backupDir(dataDir), stamp);
  fs.mkdirSync(dir, { recursive: true });
  const done = []; const failed = [];
  const exported = new Set();
  let n = 0;
  let k = 0;
  for (const it of items) {
    onProgress && onProgress({ text: it.name, pct: k++ / items.length });
    if (!keyAllowed(it.key)) { failed.push(it.id); continue; }
    const keyToExport = it.key;
    const file = path.join(dir, String(++n).padStart(3, '0') + '.reg');
    if (!exported.has(keyToExport)) {
      const ex = await win.run('reg.exe', ['export', keyToExport, file, '/y']);
      if (!ex.ok) { failed.push(it.id); continue; }
      exported.add(keyToExport);
    }
    let ok;
    if (it.kind === 'key') ok = (await win.run('reg.exe', ['delete', it.key, '/f'])).ok;
    else { ok = true; for (const nm of (it.kind === 'values' ? it.names : [it.name])) { if (!(await win.run('reg.exe', ['delete', it.key, '/v', nm, '/f'])).ok) ok = false; } }
    if (ok) done.push(it.id); else failed.push(it.id);
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ts: Date.now(), removed: items.filter((i) => done.includes(i.id)).map((i) => ({ key: i.key, name: i.name, kind: i.kind, detail: i.detail })) }, null, 1));
  return { done: done.length, failed: failed.length, backup: dir };
}

function listBackups(dataDir) {
  const base = backupDir(dataDir);
  try {
    return fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, 'manifest.json'))).sort().reverse().slice(0, 30).map((d) => {
      const m = JSON.parse(fs.readFileSync(path.join(base, d, 'manifest.json'), 'utf8'));
      return { id: d, ts: m.ts, count: m.removed.length };
    });
  } catch (e) { return []; }
}
async function restore(id, dataDir) {
  if (!/^[0-9TZ-]+$/.test(id)) return { ok: false };
  const dir = path.join(backupDir(dataDir), id);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.reg')); } catch (e) { return { ok: false }; }
  let ok = 0;
  for (const f of files) { const r = await win.run('reg.exe', ['import', path.join(dir, f)]); if (r.ok) ok++; }
  return { ok: ok === files.length, restored: ok, total: files.length };
}

module.exports = { scan, clean, listBackups, restore, exeOf, keyAllowed, missing, CATS };
