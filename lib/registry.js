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

// Query with an explicit envelope so an absent optional key, an empty key and
// a failed Windows read cannot collapse to the same null result.
const readRegistry = async (key, mode = 'values', call = win.psJson) => {
  const q = Buffer.from(JSON.stringify({ key, mode }), 'utf8').toString('base64');
  const raw = await call(String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$q=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${q}')) | ConvertFrom-Json
$key=[string]$q.key; $root,$sub=$key -split '\\',2
$base=if($root -eq 'HKCU'){[Microsoft.Win32.Registry]::CurrentUser}else{[Microsoft.Win32.Registry]::LocalMachine}
$opts=[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
$items=[Collections.Generic.List[object]]::new(); $status='read'; $failures=0; $k=$null
try {
 $k=$base.OpenSubKey($sub,$false)
 if(!$k){$status='absent'} elseif($q.mode -eq 'values') {
  foreach($name in $k.GetValueNames()) {
   try { $v=$k.GetValue($name,$null,$opts); $items.Add([pscustomobject]@{ name=$name; data=$(if($v -is [string]){$v}else{$null}) }) } catch {$failures++}
  }
 } else {
  foreach($name in $k.GetSubKeyNames()) {
   $child=$null; $cmd=$null
   try {
    $child=$k.OpenSubKey($name,$false); if(!$child){$failures++; continue}
    $full=$key+'\'+$name
    if($q.mode -eq 'uninstall') {
     $dn=$child.GetValue('DisplayName',$null,$opts)
     if($dn -and !$child.GetValue('SystemComponent')){ $items.Add([pscustomobject]@{Key=$full;Name=[string]$dn;Un=$child.GetValue('UninstallString',$null,$opts);Loc=$child.GetValue('InstallLocation',$null,$opts)}) }
    } elseif($q.mode -eq 'app') {
     $items.Add([pscustomobject]@{Key=$full; Def=$child.GetValue('',$null,$opts)})
    } else {
     $cmd=$child.OpenSubKey('shell\open\command',$false)
     if($cmd){$items.Add([pscustomobject]@{Key=$full;Cmd=$cmd.GetValue('',$null,$opts)})}
    }
   } catch {$failures++} finally {if($cmd){$cmd.Close()}; if($child){$child.Close()}}
  }
 }
} catch {$status='failed'} finally {if($k){$k.Close()}}
[pscustomobject]@{status=$status;items=$items.ToArray();failures=$failures}
`, { timeout: 25000 });
  return raw && ['read','absent','failed'].includes(raw.status) && Array.isArray(raw.items) ? raw : { status: 'failed', items: [], failures: 0 };
};
const UNINSTALL = ['HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'];
const APP_PATHS = ['HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths'];
const OPEN_WITH = 'HKCU\\Software\\Classes\\Applications';
const PARTS = {
  run_broken: { keys: RUN_KEYS, mode: 'values', item: (v, key, check) => {
    const p = exeOf(v.data); if (check(p)) return { kind: 'value', key, name: v.name, detail: p };
  } },
  uninstall_orphan: { keys: UNINSTALL, mode: 'uninstall', item: (v, _, check) => {
    const p = exeOf(v.Un); const loc = v.Loc ? expandEnv(v.Loc).replace(/[\\/]+$/, '') : '';
    if (p && !/msiexec/i.test(String(v.Un)) && check(p) && (!loc || check(loc))) return { kind: 'key', key: v.Key, name: v.Name, detail: p };
  } },
  app_paths: { keys: APP_PATHS, mode: 'app', item: (v, _, check) => {
    const p = exeOf(v.Def); if (check(p)) return { kind: 'key', key: v.Key, name: path.win32.basename(v.Key), detail: p };
  } },
  shared_dlls: { keys: [SHARED_KEY], mode: 'values', item: (v, key, check) => {
    const p = expandEnv(v.name); if (check(p)) return { kind: 'value', key, name: v.name, detail: p };
  } },
  muicache: { keys: [MUI_KEY], mode: 'values', item: (v, key, check) => {
    if (!MUI_SUFFIX.test(v.name)) return;
    const p = expandEnv(v.name.replace(MUI_SUFFIX, ''));
    if (check(p)) return { kind: 'value', key, name: v.name, detail: p };
  } },
  installer_folders: { keys: [FOLDERS_KEY], mode: 'values', item: (v, key, check) => {
    const p = expandEnv(v.name).replace(/[\\/]+$/, ''); if (check(p)) return { kind: 'value', key, name: v.name, detail: p };
  } },
  open_with: { keys: [OPEN_WITH], mode: 'open', item: (v, _, check) => {
    const p = exeOf(v.Cmd); if (check(p)) return { kind: 'key', key: v.Key, name: path.win32.basename(v.Key), detail: p };
  } }
};
function pathState(p, api = fs) {
  if (!p || !/^[a-z]:\\[^%<>|?*"\x00-\x1f]+$/i.test(p) || p.slice(2).includes(':')) return 'excluded';
  try { if (!api.statSync(path.win32.parse(p).root).isDirectory()) return 'excluded'; }
  catch (e) { return e.code === 'ENOENT' || e.code === 'ENODEV' ? 'excluded' : 'failed'; }
  try { api.lstatSync(p); return 'present'; }
  catch (e) { return e.code === 'ENOENT' ? 'missing' : 'failed'; }
}
async function scan({ read = readRegistry, state = pathState } = {}) {
  const tasks = Object.entries(PARTS).flatMap(([cat, part]) => part.keys.map((key) => ({ cat, part, key })));
  const stats = Object.fromEntries(Object.keys(PARTS).map((cat) => [cat, { checked: 0, found: 0, sourcesRead: 0, absent: 0, failed: 0, excluded: 0 }]));
  const rows = new Array(tasks.length); let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < tasks.length) {
      const i = next++, { key, part } = tasks[i];
      try { rows[i] = await read(key, part.mode); } catch (_) { rows[i] = null; }
    }
  }));
  const items = [];
  for (const [i, { cat, part, key }] of tasks.entries()) {
    const raw = rows[i], st = stats[cat];
    if (!Array.isArray(raw?.items) || !['read','absent','failed'].includes(raw.status)) { st.failed++; continue; }
    if (raw.status === 'failed') st.failed++;
    else if (raw.status === 'absent') st.absent++;
    else st.sourcesRead++;
    st.failed += Number(raw.failures) || 0;
    for (const v of raw.items) {
      st.checked++;
      try {
        let excluded = false, attempted = false;
        const item = part.item(v, key, (p) => {
          attempted = true;
          const result = state(p);
          if (result === 'failed') st.failed++;
          if (result === 'excluded') excluded = true;
          return result === 'missing';
        });
        if (item) { st.found++; items.push({ ...item, cat, id: 'r' + items.length, safety: CATS[cat] }); }
        else if (!attempted || excluded) st.excluded++;
      } catch (_) { st.failed++; }
    }
  }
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

module.exports = { scan, clean, listBackups, restore, exeOf, keyAllowed, missing, CATS, readRegistry, pathState };
