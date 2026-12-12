'use strict';
// Force delete (files and folders) and secure wipe. Safe by default: protected paths are refused, nothing runs without the page asking for it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const win = require('./win');

const W = path.win32;
const low = (p) => W.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();
const env = (k, d) => process.env[k] || d;

// Returns { ok:true } or { ok:false, reason } where reason is a message key (protRoot, protSys, protProfile, protSelf, notFound).
function check(p, extra = []) {
  if (!p || typeof p !== 'string' || /[\0*?<>|]/.test(p)) return { ok: false, reason: 'protBad' };
  if (!win.isWin) return p.startsWith('/') && p.split('/').filter(Boolean).length >= 2 ? { ok: true } : { ok: false, reason: 'protRoot' }; // test hosts only
  if (!W.isAbsolute(p)) return { ok: false, reason: 'protBad' };
  const n = low(p);
  if (/^[a-z]:$/.test(n) || /^\\\\[^\\]+(\\[^\\]+)?$/.test(n)) return { ok: false, reason: 'protRoot' };
  const under = (base) => { const b = low(base); return n === b || n.startsWith(b + '\\'); };
  const sysDrive = env('SystemDrive', 'C:');
  const sys = [env('SystemRoot', sysDrive + '\\Windows'), env('ProgramFiles', sysDrive + '\\Program Files'), env('ProgramFiles(x86)', sysDrive + '\\Program Files (x86)'),
    sysDrive + '\\Recovery', sysDrive + '\\System Volume Information', sysDrive + '\\Boot', sysDrive + '\\$Recycle.Bin', sysDrive + '\\Windows.old', env('ProgramData', sysDrive + '\\ProgramData') + '\\Microsoft'];
  if (sys.some(under)) return { ok: false, reason: 'protSys' };
  if (/^[a-z]:\\(\$recycle\.bin|system volume information)(\\|$)/.test(n)) return { ok: false, reason: 'protSys' };
  const prof = env('USERPROFILE', sysDrive + '\\Users\\user');
  const exact = [sysDrive + '\\Users', env('ProgramData', sysDrive + '\\ProgramData'), prof, W.join(prof, 'AppData'), W.join(prof, 'AppData', 'Local'), W.join(prof, 'AppData', 'Roaming'),
    W.join(prof, 'Desktop'), W.join(prof, 'Documents'), W.join(prof, 'Downloads'), W.join(prof, 'Pictures'), W.join(prof, 'Music'), W.join(prof, 'Videos'), W.join(prof, 'OneDrive')];
  if (exact.some((b) => low(b) === n)) return { ok: false, reason: 'protProfile' };
  // Other users' profile roots and the app's own folders.
  if (/^[a-z]:\\users\\[^\\]+$/.test(n)) return { ok: false, reason: 'protProfile' };
  if (extra.some((b) => b && under(b))) return { ok: false, reason: 'protSelf' };
  return { ok: true };
}

function walk(p, limit = 20000) {
  const files = [], dirs = []; let more = false, incomplete = false;
  const rec = (d) => {
    if (files.length + dirs.length >= limit) { more = true; return; }
    let st; try { st = fs.lstatSync(d); } catch (e) { incomplete = true; return; }
    if (st.isDirectory() && !st.isSymbolicLink()) {
      dirs.push(d);
      let l = []; try { l = fs.readdirSync(d); } catch (e) { incomplete = true; }
      for (const n of l) rec(path.join(d, n));
    } else files.push(d);
  };
  rec(p);
  return { files, dirs, more, incomplete };
}

// Writes a list of values to a temp file and runs a PowerShell script that reads them as $L (lines). Avoids quoting problems.
async function psWithLines(script, lines, opt) {
  const f = path.join(os.tmpdir(), 'bplus-' + crypto.randomBytes(6).toString('hex') + '.txt');
  fs.writeFileSync(f, lines.join('\n'), 'utf8');
  try { return await win.ps(`$L=[IO.File]::ReadAllLines('${f.replace(/'/g, "''")}');\n` + script, opt); } finally { try { fs.unlinkSync(f); } catch (e) {} }
}

// Which programs hold these files open: Windows Restart Manager. Read-only.
const RM_PS = String.raw`$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public class BpRM {
 [StructLayout(LayoutKind.Sequential)] public struct FT { public uint lo; public uint hi; }
 [StructLayout(LayoutKind.Sequential)] public struct UP { public int pid; public FT st; }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct PI { public UP Proc; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string App; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=64)] public string Svc; public int Type; public uint Status; public uint TsId; [MarshalAs(UnmanagedType.Bool)] public bool Restartable; }
 [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, StringBuilder key);
 [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
 [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint nf, string[] files, uint na, UP[] apps, uint ns, string[] svcs);
 [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint need, ref uint n, [In, Out] PI[] info, out uint reasons);
 public static List<string> Who(string[] files) {
  var res = new List<string>(); uint h; var key = new StringBuilder(new string(' ', 33));
  if (RmStartSession(out h, 0, key) != 0) throw new InvalidOperationException();
  try {
   if (RmRegisterResources(h, (uint)files.Length, files, 0, null, 0, null) != 0) throw new InvalidOperationException();
   uint need = 0, n = 0, reasons; int r = RmGetList(h, out need, ref n, null, out reasons);
   if (r == 234 || (r == 0 && need > 0)) { var arr = new PI[need]; n = need; r = RmGetList(h, out need, ref n, arr, out reasons); if (r == 0) for (int i = 0; i < n; i++) res.Add(arr[i].Type + "|" + (String.IsNullOrEmpty(arr[i].Svc)?"0":"1") + "|" + arr[i].Proc.pid + "|" + (((ulong)arr[i].Proc.st.hi << 32) | arr[i].Proc.st.lo) + "|" + arr[i].App.Replace("|", " ").Replace("\r", " ").Replace("\n", " ")); }
   if(r != 0) throw new InvalidOperationException();
  } finally { RmEndSession(h); }
  return res;
 }
}
'@
foreach($x in [BpRM]::Who([string[]]$L)){ $parts=$x.Split('|'); if ($parts[0] -ne '1' -or $parts[1] -ne '0') { '!ineligible!';continue }; try{ $p=Get-Process -Id ([int]$parts[2]) -ErrorAction Stop; if ($p.MainWindowHandle -ne 0 -and $p.SessionId -eq (Get-Process -Id $PID).SessionId -and $p.StartTime.ToFileTimeUtc() -eq [long]$parts[3]) { Write-Output ($parts[2]+'|'+$parts[3]+'|'+$parts[4]+'|'+$p.ProcessName) } else {'!ineligible!'} }catch{'!ineligible!'} }`;
async function lockers(files) {
  if (!files.length) return [];
  const r = await psWithLines(RM_PS, files.slice(0, 500), { timeout: 40000 });
  if (!r.ok) return null;
  const seen = new Set(), out = [];
  for (const l of r.out.split(/\r?\n/)) {
    const m = l.match(/^(\d+)\|(\d+)\|([^|]*)\|([^|]+)$/);
    if (!l.trim()) continue;
    if (!m || +m[1] === process.pid) return null;
    if (seen.has(m[1])) continue;
    const [, pid, started, app, proc] = m;
    if (NO_CLOSE.has(proc.trim().toLowerCase()) || NO_CLOSE.has(app.trim().toLowerCase().replace(/\.exe$/, ''))) return null;
    seen.add(pid); out.push({ pid: +pid, started, name: app.trim() || proc.trim() });
  }
  return out;
}

const NO_CLOSE = new Set(['system', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'dwm', 'fontdrvhost', 'registry', 'memory compression', 'explorer', 'sihost', 'ctfmon', 'runtimebroker', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'textinputhost', 'taskhostw', 'audiodg', 'spoolsv', 'wudfhost', 'dllhost', 'conhost', 'securityhealthservice', 'msmpeng']);

// Non-mutating probe: request only the ordinary delete access Windows would check, never set delete-on-close.
const SHARING_PS = String.raw`$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class BpShare {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string p,uint access,uint share,IntPtr sec,uint create,uint flags,IntPtr template);
 public static int Check(string p) { using(var h=CreateFile(p,0x10000,7,IntPtr.Zero,3,0x00200000,IntPtr.Zero)) { int err=Marshal.GetLastWin32Error(); return h.IsInvalid?err:0; } }
}
'@
$unknown=$false;foreach($p in $L) { $r=[BpShare]::Check($p);if ($r -eq 32 -or $r -eq 33) { $p } elseif ($r -ne 0) { $unknown=$true } }; if($unknown){'!unknown!'}`;
async function confirmedHolders(w, extra) {
  if (w.more || w.incomplete || w.files.length > 500) return null;
  if (!w.files.length) return [];
  if (!w.files.every(p => verified(p, extra).ok)) return null;
  const r = await psWithLines(SHARING_PS, w.files, { timeout: 15000 });
  if (!r.ok) return null;
  const paths = r.out.trim().split(/\r?\n/).filter(Boolean);
  if (paths.some(p => !w.files.includes(p)) || paths.length > 1) return null;
  if (!paths.length) return [];
  const result = await lockers(paths);
  return result?.length ? result : null;
}

function statFailure(e) { return e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? 'notFound' : e && ['EACCES','EPERM'].includes(e.code) ? 'denied' : 'unconfirmed'; }
function verified(p, extra) {
  const c = check(p, extra); if (!c.ok) return c;
  try {
    const st = fs.lstatSync(p, { bigint: true });
    if (win.isWin && (!/^[A-Za-z]:\\/.test(p) || W.normalize(p).replace(/\\$/, '') !== p.replace(/\\$/, '') || p.slice(2).includes(':') || /[ .]($|\\)/.test(p))) return { ok: false, reason: 'protBad' };
    const real = fs.realpathSync.native(p);
    const same = win.isWin ? W.normalize(real).toLowerCase() === W.normalize(p).replace(/\\$/, '').toLowerCase() : real === p;
    if (st.isSymbolicLink() || !same || (!st.isFile() && !st.isDirectory())) return { ok: false, reason: 'unsupportedPath' };
    const v = check(real, extra); if (!v.ok) return v;
    return { ok: true, st, id: `${st.dev}:${st.ino}:${st.birthtimeNs}` };
  } catch (e) { return { ok: false, reason: statFailure(e) }; }
}
function inspect(p, extra) {
  const c = verified(p, extra); if (!c.ok) return { ...c, path: p };
  const isDir = c.st.isDirectory();
  const w = isDir ? walk(p) : { files: [p], more: false };
  return { ok: true, id: c.id, path: p, isDir, files: w.files.length, size: isDir ? undefined : Number(c.st.size), more: w.more };
}
async function trash(p, extra, id) {
  if (!win.isWin) return { ok: false, reason: 'unconfirmed' };
  const c = verified(p, extra); if (!c.ok) return c;
  if (!id || c.id !== id) return { ok: false, reason: 'changed' };
  const source = fs.readFileSync(path.join(__dirname, 'recycle.cs'));
  const result = await psWithLines("$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($L[0]))); [BpRecycle]::Run($L[1])", [source.toString('base64'), p], { timeout: 60000, sta: true });
  const out = result.ok ? result.out.trim() : '';
  if (out === 'recycled') {
    try { fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return { ok: true, how: 'trash' }; }
    return { ok: false, reason: 'unconfirmed' };
  }
  if (out === 'locked') {
    const w = c.st.isDirectory() ? walk(p) : { files: [p], more: false };
    return { ok: false, reason: 'locked', lockers: (await confirmedHolders(w, extra)) || [] };
  }
  return { ok: false, reason: ['notFixed','denied'].includes(out) ? out : 'unconfirmed' };
}

const CLOSE_PS = String.raw`$ErrorActionPreference='Stop'
try {
 $p=Get-Process -Id ([int]$L[0]) -ErrorAction Stop
 if($p.StartTime.ToFileTimeUtc() -ne [long]$L[1] -or $p.SessionId -ne (Get-Process -Id $PID).SessionId -or $p.MainWindowHandle -eq 0){'changed';return}
 $ci=Get-CimInstance Win32_Process -Filter ('ProcessId = '+$p.Id)
 $owner=Invoke-CimMethod -InputObject $ci -MethodName GetOwnerSid
 if($owner.ReturnValue -ne 0 -or $owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){'unavailable';return}
 if($ci.ExecutablePath -and !($ci.ExecutablePath.StartsWith($env:SystemRoot+'\',[StringComparison]::OrdinalIgnoreCase)) -and $p.StartTime.ToFileTimeUtc() -eq [long]$L[1] -and $p.CloseMainWindow()) {
  if($p.WaitForExit(22000)){'closed'}else{'stillOpen'}
 }else{'unavailable'}
}catch{'unavailable'}`;
async function requestClose(p, extra, id, key, isCancelled = () => false) {
  if (!win.isWin) return { ok: false, reason: 'closeUnavailable' };
  const c = verified(p, extra); if (!c.ok || c.id !== id) return { ok: false, reason: 'changed' };
  const w = c.st.isDirectory() ? walk(p) : { files: [p] };
  const ls = await confirmedHolders(w, extra);
  const l = ls?.find(x => `${x.pid}:${x.started}` === key); if (!l || isCancelled()) return { ok: false, reason: 'changed' };
  const r = await psWithLines(CLOSE_PS, [String(l.pid), l.started], { timeout: 30000 });
  const outcome = r.ok ? r.out.trim() : '';
  if (outcome !== 'closed') return { ok: false, reason: outcome === 'stillOpen' ? 'stillOpen' : outcome === 'changed' ? 'changed' : 'closeUnavailable' };
  const fresh = verified(p, extra);
  if (!fresh.ok || fresh.id !== id) return { ok: false, reason: 'changed' };
  const scan = fresh.st.isDirectory() ? walk(p) : { files: [p] };
  const remaining = await confirmedHolders(scan, extra);
  if (!remaining || remaining.length || isCancelled()) return { ok: false, reason: 'changed' };
  return trash(p, extra, id);
}

// Separate, explicitly confirmed operation. No process, permission or reboot changes.
async function permanent(p, extra, id) {
  if (!win.isWin) return { ok: false, reason: 'unconfirmed' };
  const c = verified(p, extra); if (!c.ok) return c;
  if (!id || c.id !== id) return { ok: false, reason: 'changed' };
  const w = c.st.isDirectory() ? walk(p) : { files: [p], dirs: [], more: false };
  if (w.more || w.incomplete) return { ok: false, reason: 'unsupportedPath' };
  const jobs = [...w.files.map(f => ({ p:f, dir:false })), ...w.dirs.slice().reverse().map(d => ({ p:d, dir:true }))];
  for (const job of jobs) {
    const v = verified(job.p, extra);
    if (!v.ok || v.st.isDirectory() !== job.dir || (job.p === p && v.id !== id)) return { ok: false, reason: 'unsupportedPath' };
    job.id = v.id;
  }
  let count = 0;
  try {
    // Individual OS calls; no chmod, escalation or traversal through reparse points.
    for (const job of jobs) {
      const root = verified(p, extra); const v = verified(job.p, extra);
      if (!root.ok || root.id !== id || !v.ok || v.id !== job.id) return { ok: false, reason: count ? 'partialDelete' : 'changed' };
      if (job.dir) await fs.promises.rmdir(job.p); else await fs.promises.unlink(job.p);
      count++;
    }
  } catch (e) { return { ok: false, reason: count ? 'partialDelete' : statFailure(e) }; }
  try { await fs.promises.lstat(p); } catch (e) { if (e.code === 'ENOENT') return { ok: true, how: 'deleted' }; }
  return { ok: false, reason: 'unconfirmed' };
}

// ---- Secure wipe ----
async function mediaType(p) {
  const m = String(p).match(/^([A-Za-z]):/); if (!m) return 'unknown';
  const r = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `try{ (Get-Partition -DriveLetter ${m[1]} | Get-Disk | Get-PhysicalDisk).MediaType }catch{ '' }`], { timeout: 20000 });
  const t = (r.out || '').trim();
  return /SSD|SCM/i.test(t) ? 'SSD' : /HDD/i.test(t) ? 'HDD' : 'unknown';
}

let wipeCtl = null;
function wipeStop() { if (wipeCtl) { wipeCtl.stop = true; return true; } return false; }

function overwriteFile(f, passes, ctl, onBytes) {
  const fd = fs.openSync(f, 'r+');
  try {
    const size = fs.fstatSync(fd).size; const buf = Buffer.alloc(1024 * 1024);
    for (let i = 0; i < passes && size > 0; i++) {
      for (let pos = 0; pos < size; pos += buf.length) {
        if (ctl.stop) throw new Error('stopped');
        const n = Math.min(buf.length, size - pos); crypto.randomFillSync(buf, 0, n); fs.writeSync(fd, buf, 0, n, pos); onBytes(n / passes);
      }
      fs.fsyncSync(fd);
    }
    fs.ftruncateSync(fd, 0);
  } finally { fs.closeSync(fd); }
}

async function secureWipe(p, passes, onProgress = () => {}, extra) {
  const c = check(p, extra); if (!c.ok) return { ok: false, reason: c.reason };
  if (wipeCtl) return { ok: false, reason: 'busy' };
  let st; try { st = fs.lstatSync(p); } catch (e) { return { ok: false, reason: 'notFound' }; }
  passes = passes === 3 ? 3 : 1;
  const ctl = wipeCtl = { stop: false };
  try {
    const isDir = st.isDirectory() && !st.isSymbolicLink();
    const w = isDir ? walk(p, 200000) : { files: [p], dirs: [] };
    let total = 0; for (const f of w.files) { try { const s = fs.lstatSync(f); if (!s.isSymbolicLink()) total += s.size; } catch (e) {} }
    let done = 0, files = 0; const failed = [];
    const tick = (n) => { done += n; };
    let lastEmit = 0;
    for (const f of w.files) {
      if (ctl.stop) return { ok: false, reason: 'stopped', files, failed };
      try {
        const s = fs.lstatSync(f);
        if (!s.isSymbolicLink()) { try { fs.chmodSync(f, 0o666); } catch (e) {} overwriteFile(f, passes, ctl, tick); }
        const rn = path.join(path.dirname(f), crypto.randomBytes(8).toString('hex'));
        let target = f; try { fs.renameSync(f, rn); target = rn; } catch (e) { /* keep name */ }
        fs.unlinkSync(target); files++;
      } catch (e) { if (ctl.stop) return { ok: false, reason: 'stopped', files, failed }; failed.push(f); }
      const now = Date.now(); if (now - lastEmit > 250) { lastEmit = now; onProgress({ pct: total ? Math.min(0.99, done / total) : files / Math.max(1, w.files.length), files, of: w.files.length }); await new Promise((r) => setImmediate(r)); }
    }
    for (const d of w.dirs.slice().reverse()) { try { fs.rmdirSync(d); } catch (e) { if (fs.existsSync(d)) failed.push(d); } }
    onProgress({ pct: 1, files, of: w.files.length });
    return { ok: failed.length === 0, files, failed: failed.slice(0, 20), failedCount: failed.length, passes, reason: failed.length ? 'partial' : undefined };
  } finally { wipeCtl = null; }
}

// ---- Right-click entries (current user only, no admin): ONE top-level entry "B+ Windows Tweaks" with a sub-menu of three items ----
// Registry cascading menu: <root>\BplusTweaks has MUIVerb + empty SubCommands, and the items live under <root>\BplusTweaks\shell\<n>. Windows 11 shows it under "Show more options".
const MAIN_KEY = 'BplusTweaks';
const ITEMS = [['1force', '--force-delete', 'force'], ['2wipe', '--secure-wipe', 'wipe'], ['3scan', '--scan-virus', 'scan']];
const OLD_KEYS = ['BplusForceDelete', 'BplusSecureWipe']; // entries of earlier versions (one per action), always removed
const ROOTS = ['HKCU\\Software\\Classes\\*\\shell\\', 'HKCU\\Software\\Classes\\Directory\\shell\\'];
async function ctxCleanOld() { for (const root of ROOTS) for (const n of OLD_KEYS) await win.run('reg.exe', ['delete', root + n, '/f']); }
async function ctxStatus() {
  if (!win.isWin) return false;
  const r = await win.run('reg.exe', ['query', ROOTS[0] + MAIN_KEY]); return r.ok;
}
// labels = { title, force, wipe, scan } (the text in the user's language)
async function ctxSet(on, exe, labels) {
  if (!win.isWin) return false;
  await ctxCleanOld();
  let ok = true;
  for (const root of ROOTS) {
    const key = root + MAIN_KEY;
    if (!on) { await win.run('reg.exe', ['delete', key, '/f']); continue; }
    await win.run('reg.exe', ['delete', key + '\\shell', '/f']); // rebuilt below, so an item removed in a later version does not stay behind
    const a = await win.run('reg.exe', ['add', key, '/v', 'MUIVerb', '/d', labels.title, '/f']);
    const b = await win.run('reg.exe', ['add', key, '/v', 'SubCommands', '/d', '', '/f']);
    const c = await win.run('reg.exe', ['add', key, '/v', 'Icon', '/d', `"${exe}"`, '/f']);
    ok = ok && a.ok && b.ok && c.ok;
    for (const [n, flag, k] of ITEMS) {
      const ik = key + '\\shell\\' + n;
      const r1 = await win.run('reg.exe', ['add', ik, '/ve', '/d', labels[k], '/f']);
      const r2 = await win.run('reg.exe', ['add', ik, '/v', 'Icon', '/d', `"${exe}"`, '/f']);
      const r3 = await win.run('reg.exe', ['add', ik + '\\command', '/ve', '/d', `"${exe}" ${flag} "%1"`, '/f']);
      ok = ok && r1.ok && r2.ok && r3.ok;
    }
  }
  return ok;
}

module.exports = { check, walk, inspect, trash, requestClose, permanent, secureWipe, wipeStop, mediaType, ctxStatus, ctxSet, ctxCleanOld, ITEMS, MAIN_KEY, OLD_KEYS, lockers };
