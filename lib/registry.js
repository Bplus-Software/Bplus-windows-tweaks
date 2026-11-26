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
  'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache'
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
  run_broken: 'review', uninstall_orphan: 'review', shared_dlls: 'review', app_paths: 'safe', muicache: 'safe'
};

async function scan() {
  const found = [];
  // 1. broken startup entries
  for (const key of [PREFIXES[0], PREFIXES[1], PREFIXES[2]].map((_, i) => ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'][i])) {
    const vals = (await win.regQuery(key)) || {};
    for (const [name, v] of Object.entries(vals)) { const exe = exeOf(v.data); if (missing(exe)) found.push({ cat: 'run_broken', kind: 'value', key, name, detail: exe }); }
  }
  // 2. orphan uninstall entries + 4. app paths (one PowerShell call each)
  const un = await win.psJson(`$k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; foreach($p in $k){ if(Test-Path $p){ Get-ChildItem $p | ForEach-Object { $i=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; if($i.DisplayName -and -not $i.SystemComponent){ [pscustomobject]@{Key=($_.Name -replace '^HKEY_LOCAL_MACHINE','HKLM' -replace '^HKEY_CURRENT_USER','HKCU'); Name=$i.DisplayName; Un=$i.UninstallString; Loc=$i.InstallLocation; Icon=$i.DisplayIcon} } } } }`, { timeout: 90000 });
  for (const e of (Array.isArray(un) ? un : un ? [un] : [])) {
    const uexe = exeOf(e.Un); const loc = e.Loc ? expandEnv(e.Loc).replace(/[\\/]+$/, '') : '';
    if (!uexe || /msiexec/i.test(String(e.Un))) continue;
    if (missing(uexe) && (!loc || (/^[a-z]:\\/i.test(loc) && driveExists(loc) && !fs.existsSync(loc)))) found.push({ cat: 'uninstall_orphan', kind: 'key', key: e.Key, name: e.Name, detail: uexe });
  }
  const ap = await win.psJson(`$k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths'; foreach($p in $k){ if(Test-Path $p){ Get-ChildItem $p | ForEach-Object { [pscustomobject]@{Key=($_.Name -replace '^HKEY_LOCAL_MACHINE','HKLM' -replace '^HKEY_CURRENT_USER','HKCU'); Def=(Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).'(default)'} } } }`, { timeout: 60000 });
  for (const e of (Array.isArray(ap) ? ap : ap ? [ap] : [])) { const exe = exeOf(e.Def); if (missing(exe)) found.push({ cat: 'app_paths', kind: 'key', key: e.Key, name: path.basename(e.Key), detail: exe }); }
  // 3. shared DLLs
  const sd = (await win.regQuery('HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs')) || {};
  for (const name of Object.keys(sd)) { const p = expandEnv(name); if (/^[a-z]:\\/i.test(p) && missing(p)) found.push({ cat: 'shared_dlls', kind: 'value', key: 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs', name, detail: p }); }
  // 5. MUICache
  const mk = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache';
  const mc = (await win.regQuery(mk)) || {};
  for (const name of Object.keys(mc)) { const p = expandEnv(name); if (/^[a-z]:\\/i.test(p) && !/\.(ApplicationCompany|FriendlyAppName)$/i.test(p) && missing(p)) found.push({ cat: 'muicache', kind: 'value', key: mk, name, detail: p }); }
  found.forEach((f, i) => { f.id = 'r' + i; f.safety = CATS[f.cat]; });
  return found;
}

function backupDir(dataDir) { return path.join(dataDir, 'reg-backups'); }

async function clean(items, dataDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(backupDir(dataDir), stamp);
  fs.mkdirSync(dir, { recursive: true });
  const done = []; const failed = [];
  const exported = new Set();
  let n = 0;
  for (const it of items) {
    if (!keyAllowed(it.key)) { failed.push(it.id); continue; }
    const keyToExport = it.key;
    const file = path.join(dir, String(++n).padStart(3, '0') + '.reg');
    if (!exported.has(keyToExport)) {
      const ex = await win.run('reg.exe', ['export', keyToExport, file, '/y']);
      if (!ex.ok) { failed.push(it.id); continue; }
      exported.add(keyToExport);
    }
    const r = it.kind === 'key' ? await win.run('reg.exe', ['delete', it.key, '/f']) : await win.run('reg.exe', ['delete', it.key, '/v', it.name, '/f']);
    if (r.ok) done.push(it.id); else failed.push(it.id);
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
