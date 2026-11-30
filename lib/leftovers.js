'use strict';
// Leftovers of a removed program. Safe design: find candidates AFTER the uninstaller finished, show them, change nothing until the user ticks and confirms.
// Matching is by the exact program name or the exact old install folder (never loose text, never publisher-only). Windows, Microsoft and the system folders are refused.
// Before removing: a restore point (done by the caller). Files and folders go to the Recycle Bin. Registry keys are exported to .reg, scheduled tasks to XML, services' keys to .reg.
const fs = require('fs');
const path = require('path');
const win = require('./win');

const W = path.win32;
const low = (s) => String(s || '').toLowerCase();
const norm = (s) => low(s).replace(/[^\p{L}\p{N}]+/gu, '');
// Names that are never offered, whatever the program: Windows itself and shared Microsoft folders.
const BLOCK = new Set(['microsoft', 'windows', 'windowsapps', 'common files', 'commonfiles', 'internet explorer', 'windows defender', 'windowspowershell', 'modifiablewindowsapps', 'package cache', 'packages', 'temp', 'programs', 'microsoftedge', 'edge', 'classes', 'policies', 'wow6432node', 'software', 'system32', 'syswow64', 'users', 'default', 'public', 'all users', 'desktop', 'documents', 'downloads', 'program files', 'program files (x86)', 'programdata', 'appdata', 'local', 'roaming', 'locallow', 'nvidia corporation', 'intel', 'amd', 'realtek', 'dell', 'hp', 'lenovo'].map((x) => norm(x)));

function genericName(n) { const x = norm(n); return x.length < 4 || BLOCK.has(x); }

// Metadata of an uninstall entry, taken BEFORE the uninstaller runs (the entry disappears afterwards).
function metaOf(a) {
  const loc = String(a.InstallLocation || '').replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
  return { name: String(a.DisplayName || ''), publisher: String(a.Publisher || ''), installLocation: /^[A-Za-z]:\\/.test(loc) ? loc : '', key: String(a.PSChildName || '') };
}

const roots = (env) => ({
  pf: [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432].filter(Boolean),
  pd: [env.ProgramData].filter(Boolean),
  local: [env.LOCALAPPDATA, env.LOCALAPPDATA && W.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean),
  roam: [env.APPDATA].filter(Boolean)
});

// Is this folder allowed to be offered at all? (Used again when removing.)
function folderOk(p, env = process.env) {
  const x = low(W.resolve(String(p)).replace(/[\\/]+$/, '')); const base = norm(W.basename(x));
  if (!/^[a-z]:\\/.test(x) || x.length <= 3) return false;
  const win0 = low(env.SystemRoot || 'C:\\Windows');
  if (x === win0 || x.startsWith(win0 + '\\')) return false;
  if (/\\(windows[^\\]*|microsoft[^\\]*|common files|system32|syswow64|msbuild|reference assemblies|internet explorer)(\\|$)/.test(x)) return false;
  const rs = roots(env); const all = [...rs.pf, ...rs.pd, ...rs.local, ...rs.roam].map((r) => low(W.resolve(r)).replace(/[\\/]+$/, ''));
  if (all.includes(x)) return false;                       // never a root itself
  if (BLOCK.has(base)) return false;
  const inRoot = all.some((r) => x.startsWith(r + '\\'));
  const other = /^[a-z]:\\[^\\]+\\/.test(x) && !/^[a-z]:\\(users|windows|program files|program files \(x86\)|programdata)\\?/.test(x);   // a program folder on another place, e.g. D:\Games\X
  return inRoot || other;
}

// ---- Windows readers (read only). Each returns [] when it cannot read. ----
async function lnkList(env = process.env) {
  const r = await win.psJson(`$ErrorActionPreference='SilentlyContinue'; $sh=New-Object -ComObject WScript.Shell; $d=@([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('CommonPrograms'),[Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('CommonDesktopDirectory')); foreach($x in $d){ if($x){ foreach($f in @(Get-ChildItem -LiteralPath $x -Filter *.lnk -Recurse -Depth 2 -Force)){ [pscustomobject]@{p=$f.FullName;t=[string]$sh.CreateShortcut($f.FullName).TargetPath} } } }`, { timeout: 40000 });
  return r == null ? [] : (Array.isArray(r) ? r : [r]);
}
async function servicesList() {
  const r = await win.psJson(`Get-CimInstance Win32_Service -ErrorAction SilentlyContinue | Select-Object Name,DisplayName,PathName`, { timeout: 40000 });
  return r == null ? [] : (Array.isArray(r) ? r : [r]);
}
async function tasksList() {
  const r = await win.psJson(`$ErrorActionPreference='SilentlyContinue'; foreach($t in @(Get-ScheduledTask)){ foreach($a in $t.Actions){ if($a.Execute){ [pscustomobject]@{path=[string]$t.TaskPath;name=[string]$t.TaskName;exe=[string]$a.Execute} } } }`, { timeout: 40000 });
  return r == null ? [] : (Array.isArray(r) ? r : [r]);
}
async function regExists(key) { const r = await win.run('reg.exe', ['query', key]); return r.ok; }
function exeOf(cmd) { const s = String(cmd || '').trim(); const m = /^"([^"]+)"/.exec(s) || /^([A-Za-z]:\\.*?\.(exe|bat|cmd|dll|sys))/i.exec(s) || /^(\S+)/.exec(s); return m ? m[1] : ''; }
const inside = (p, dir) => { const a = low(W.resolve(String(p))), b = low(W.resolve(String(dir))).replace(/[\\/]+$/, ''); return a === b || a.startsWith(b + '\\'); };

// Find leftovers of one program. meta = { name, publisher, installLocation }. deps are injectable for tests.
async function scan(meta, deps = {}) {
  const env = deps.env || process.env, exists = deps.exists || fs.existsSync, readdir = deps.readdir || ((d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name));
  const sizeOf = deps.sizeOf || (() => 0);
  const name = String(meta.name || '').trim(), pub = String(meta.publisher || '').trim(); const nn = norm(name), pn = norm(pub);
  const out = []; let id = 0; const add = (o) => out.push({ id: 'lo' + (++id), ...o });
  if (nn.length < 3 || genericName(name)) return { ok: false, reason: 'nameTooGeneric', items: [] };
  const rs = roots(env); const il = meta.installLocation;
  const names = new Set([nn]); if (il) names.add(norm(W.basename(il)));
  const seen = new Set();
  const offer = (p, basic, kind) => { const k = low(p); if (seen.has(k) || !folderOk(p, env) || !exists(p)) return; seen.add(k); add({ kind, path: p, basic, size: sizeOf(p) }); };
  // 1) the old install folder, when the entry named one and it is still there (basic)
  if (il && folderOk(il, env)) offer(il, true, 'folder');
  // 2) program folders with exactly the program's name (also under a folder named like the publisher)
  for (const group of ['pf']) for (const r of rs[group]) {
    let ds = []; try { ds = readdir(r); } catch (e) { /* not readable */ }
    for (const d of ds) { if (names.has(norm(d))) offer(W.join(r, d), true, 'folder'); else if (pn && norm(d) === pn && !genericName(pub)) { let sub = []; try { sub = readdir(W.join(r, d)); } catch (e) {} for (const s of sub) if (names.has(norm(s))) offer(W.join(r, d, s), true, 'folder'); } }
  }
  // 3) data folders with exactly the program's name (they may hold the user's own settings or files: advanced, not ticked)
  for (const r of [...rs.pd, ...rs.local, ...rs.roam]) {
    let ds = []; try { ds = readdir(r); } catch (e) {}
    for (const d of ds) { if (names.has(norm(d))) offer(W.join(r, d), false, 'appdata'); else if (pn && norm(d) === pn && !genericName(pub)) { let sub = []; try { sub = readdir(W.join(r, d)); } catch (e) {} for (const s of sub) if (names.has(norm(s))) offer(W.join(r, d, s), false, 'appdata'); } }
  }
  // 4) shortcuts whose target is the removed folder or a file that is gone, and whose name matches the program (basic)
  for (const l of await (deps.lnkList || lnkList)(env)) {
    if (!l || !l.p || !/\.lnk$/i.test(l.p)) continue;
    const t = String(l.t || ''); const named = norm(W.basename(l.p, '.lnk')).includes(nn) && nn.length >= 4;
    const dead = t && /^[A-Za-z]:\\/.test(t) && !exists(t); const inOld = il && t && inside(t, il);
    if ((named && dead) || inOld || (dead && il && inside(t, il))) { const k = low(l.p); if (!seen.has(k)) { seen.add(k); add({ kind: 'shortcut', path: l.p, basic: true, size: 0 }); } }
  }
  // 5) registry keys named exactly like the program under Software (advanced)
  const regCands = [];
  for (const hive of ['HKCU', 'HKLM']) for (const base of ['Software', 'Software\\WOW6432Node']) { if (hive === 'HKCU' && base.includes('WOW')) continue; regCands.push(`${hive}\\${base}\\${name}`); if (pub && !genericName(pub)) regCands.push(`${hive}\\${base}\\${pub}\\${name}`); }
  for (const k of regCands) if (/^[^\\]+\\Software\\/i.test(k) && !/[*?"<>|]/.test(k) && await (deps.regExists || regExists)(k)) add({ kind: 'regkey', key: k, basic: false });
  // 6) services and scheduled tasks whose program is inside the old folder (or gone and named like the program) (advanced, administrator)
  for (const s of await (deps.servicesList || servicesList)()) {
    if (!s || !s.Name || !/^[\w.\-]+$/.test(s.Name)) continue; const exe = exeOf(s.PathName);
    if (!exe || !/^[A-Za-z]:\\/.test(exe) || /\\windows\\/i.test(exe)) continue;
    if ((il && inside(exe, il) && !exists(exe)) || (!exists(exe) && norm(s.DisplayName || s.Name).includes(nn) && nn.length >= 4)) add({ kind: 'service', name: s.Name, label: s.DisplayName || s.Name, path: exe, basic: false });
  }
  for (const t of await (deps.tasksList || tasksList)()) {
    if (!t || !t.name || !/^[\w .\-{}()]+$/.test(t.name) || !/^[\\\w .\-{}()]*$/.test(t.path || '')) continue; const exe = exeOf(t.exe);
    if (!exe || !/^[A-Za-z]:\\/.test(exe) || /\\windows\\/i.test(exe) || /^\\Microsoft\\/i.test(t.path || '')) continue;
    if ((il && inside(exe, il) && !exists(exe)) || (!exists(exe) && norm(t.name).includes(nn) && nn.length >= 4)) add({ kind: 'task', tpath: t.path, name: t.name, path: exe, basic: false });
  }
  return { ok: true, items: out };
}

// Remove the chosen items. deps: trash(path), run(file,args), mkdir/write for backups. Returns per-item results and a manifest for undo.
async function clean(items, dir, deps = {}) {
  const run = deps.run || win.run, trash = deps.trash, env = deps.env || process.env;
  const ts = Date.now(); const bdir = path.join(dir, 'leftovers', String(ts)); fs.mkdirSync(bdir, { recursive: true });
  const res = []; const man = []; let n = 0;
  for (const it of items) {
    n++; const r = { id: it.id, kind: it.kind, ok: false };
    try {
      if (it.kind === 'folder' || it.kind === 'appdata') {
        if (!folderOk(it.path, env)) throw new Error('protected');
        if (!fs.existsSync(it.path)) throw new Error('gone');
        await trash(it.path); r.ok = true; man.push({ kind: 'file', path: it.path });
      } else if (it.kind === 'shortcut') {
        if (!/\.lnk$/i.test(it.path)) throw new Error('bad');
        await trash(it.path); r.ok = true; man.push({ kind: 'file', path: it.path });
      } else if (it.kind === 'regkey') {
        if (!/^(HKCU|HKLM)\\Software\\/i.test(it.key) || /[*?"<>|]/.test(it.key) || /^[^\\]+\\Software\\(Microsoft|Classes|Policies|Windows|WOW6432Node)?$/i.test(it.key)) throw new Error('protected');
        const f = path.join(bdir, n + '.reg'); const e = await run('reg.exe', ['export', it.key, f, '/y']); if (!e.ok) throw new Error('backup');
        const d = await run('reg.exe', ['delete', it.key, '/f']); if (!d.ok) throw new Error('admin'); r.ok = true; man.push({ kind: 'reg', file: path.basename(f), key: it.key });
      } else if (it.kind === 'service') {
        if (!/^[\w.\-]+$/.test(it.name)) throw new Error('bad');
        const f = path.join(bdir, n + '.reg'); const e = await run('reg.exe', ['export', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + it.name, f, '/y']); if (!e.ok) throw new Error('backup');
        await run('sc.exe', ['stop', it.name]); const d = await run('sc.exe', ['delete', it.name]); if (!d.ok) throw new Error('admin'); r.ok = true; man.push({ kind: 'service', file: path.basename(f), name: it.name });
      } else if (it.kind === 'task') {
        const full = (it.tpath || '\\') + it.name; if (!/^[\\\w .\-{}()]+$/.test(full)) throw new Error('bad');
        const x = await run('schtasks.exe', ['/Query', '/TN', full, '/XML']); if (!x.ok) throw new Error('backup');
        const f = path.join(bdir, n + '.xml'); fs.writeFileSync(f, x.out, 'utf8');
        const d = await run('schtasks.exe', ['/Delete', '/TN', full, '/F']); if (!d.ok) throw new Error('admin'); r.ok = true; man.push({ kind: 'task', file: path.basename(f), tn: full });
      } else throw new Error('bad');
    } catch (e) { r.reason = String(e && e.message || e); }
    res.push(r);
  }
  fs.writeFileSync(path.join(bdir, 'manifest.json'), JSON.stringify({ ts, items: man }, null, 1));
  return { ts, results: res, done: res.filter((x) => x.ok).length, failed: res.filter((x) => !x.ok).length };
}

// Undo what can be undone by us (registry, service key, tasks). Files and folders are in the Recycle Bin (the user restores them there).
async function undo(dir, ts, deps = {}) {
  const run = deps.run || win.run; const bdir = path.join(dir, 'leftovers', String(+ts));
  let man; try { man = JSON.parse(fs.readFileSync(path.join(bdir, 'manifest.json'), 'utf8')); } catch (e) { return { ok: false, reason: 'gone' }; }
  let ok = 0, bad = 0, files = 0;
  for (const m of man.items) {
    if (m.kind === 'file') { files++; continue; }
    const f = path.join(bdir, path.basename(m.file || ''));
    let r;
    if (m.kind === 'reg' || m.kind === 'service') r = await run('reg.exe', ['import', f]);
    else if (m.kind === 'task') r = await run('schtasks.exe', ['/Create', '/TN', m.tn, '/XML', f, '/F']);
    if (r && r.ok) ok++; else bad++;
  }
  return { ok: bad === 0, restored: ok, failed: bad, inRecycleBin: files };
}
function lastBackup(dir) { try { const d = path.join(dir, 'leftovers'); const l = fs.readdirSync(d).filter((x) => /^\d+$/.test(x)).sort(); return l.length ? +l[l.length - 1] : 0; } catch (e) { return 0; } }

module.exports = { metaOf, scan, clean, undo, lastBackup, folderOk, norm, exeOf, genericName };
