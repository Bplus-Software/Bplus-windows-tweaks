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
  const files = [], dirs = []; let more = false;
  const rec = (d) => {
    if (files.length + dirs.length >= limit) { more = true; return; }
    let st; try { st = fs.lstatSync(d); } catch (e) { return; }
    if (st.isDirectory() && !st.isSymbolicLink()) {
      dirs.push(d);
      let l = []; try { l = fs.readdirSync(d); } catch (e) {}
      for (const n of l) rec(path.join(d, n));
    } else files.push(d);
  };
  rec(p);
  return { files, dirs, more };
}

// Writes a list of values to a temp file and runs a PowerShell script that reads them as $L (lines). Avoids quoting problems.
async function psWithLines(script, lines, opt) {
  const f = path.join(os.tmpdir(), 'bplus-' + crypto.randomBytes(6).toString('hex') + '.txt');
  fs.writeFileSync(f, lines.join('\n'), 'utf8');
  try { return await win.ps(`$L=[IO.File]::ReadAllLines('${f.replace(/'/g, "''")}');\n` + script, opt); } finally { try { fs.unlinkSync(f); } catch (e) {} }
}

// Which programs hold these files open: Windows Restart Manager. Read-only.
const RM_PS = String.raw`$ErrorActionPreference='SilentlyContinue'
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
  if (RmStartSession(out h, 0, key) != 0) return res;
  try {
   if (RmRegisterResources(h, (uint)files.Length, files, 0, null, 0, null) != 0) return res;
   uint need = 0, n = 0, reasons; int r = RmGetList(h, out need, ref n, null, out reasons);
   if (r == 234 || (r == 0 && need > 0)) { var arr = new PI[need]; n = need; r = RmGetList(h, out need, ref n, arr, out reasons); if (r == 0) for (int i = 0; i < n; i++) res.Add(arr[i].Proc.pid + "|" + arr[i].App); }
  } finally { RmEndSession(h); }
  return res;
 }
}
'@
foreach($x in [BpRM]::Who([string[]]$L)){ $pn=''; try{ $pn=(Get-Process -Id ([int]$x.Split('|')[0]) -ErrorAction Stop).ProcessName }catch{}; Write-Output ($x+'|'+$pn) }`;
async function lockers(files) {
  if (!files.length) return [];
  const r = await psWithLines(RM_PS, files.slice(0, 500), { timeout: 40000 });
  if (!r.ok) return [];
  const seen = new Set(), out = [];
  for (const l of r.out.split(/\r?\n/)) {
    const m = l.match(/^(\d+)\|(.*)$/); if (!m || seen.has(m[1]) || +m[1] === process.pid) continue;
    const parts = m[2].split('|'); const proc = parts.length > 1 ? parts.pop().trim() : '';
    seen.add(m[1]); out.push({ pid: +m[1], name: parts.join('|').trim() || proc, proc, system: NEVER_KILL.has(proc.toLowerCase()) || NEVER_KILL.has(parts.join('|').trim().toLowerCase().replace(/\.exe$/, '')) });
  }
  return out;
}

const NEVER_KILL = new Set(['system', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'dwm', 'fontdrvhost', 'registry', 'memory compression', 'explorer', 'sihost', 'ctfmon', 'runtimebroker', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'textinputhost', 'taskhostw', 'audiodg', 'spoolsv', 'wudfhost', 'dllhost', 'conhost', 'securityhealthservice', 'msmpeng']);

async function driveFixed(p) {
  const m = String(p).match(/^([A-Za-z]):/); if (!m) return false;
  const r = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `([IO.DriveInfo]'${m[1]}').DriveType`], { timeout: 15000 });
  return r.ok && /Fixed/i.test(r.out);
}

// Looks at the item and tells the page what will happen. Changes nothing.
async function inspect(p, extra) {
  const c = check(p, extra); if (!c.ok) return { ok: false, reason: c.reason, path: p };
  let st; try { st = fs.lstatSync(p); } catch (e) { return { ok: false, reason: 'notFound', path: p }; }
  const isDir = st.isDirectory() && !st.isSymbolicLink();
  const w = isDir ? walk(p) : { files: [p], dirs: [], more: false };
  const [lk, fixed] = await Promise.all([lockers(w.files), driveFixed(p)]);
  return { ok: true, path: p, isDir, files: w.files.length, size: isDir ? undefined : st.size, more: w.more, lockers: lk, fixed };
}

// Moves to the Recycle Bin (fixed drives only: elsewhere Windows would delete for good without saying so).
async function trash(p, extra) {
  const c = check(p, extra); if (!c.ok) return { ok: false, reason: c.reason };
  if (!fs.existsSync(p)) return { ok: false, reason: 'notFound' };
  if (!(await driveFixed(p))) return { ok: false, reason: 'notFixed' };
  const r = await psWithLines(String.raw`$ErrorActionPreference='Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; $p=$L[0]
try { if(Test-Path -LiteralPath $p -PathType Container){ [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,'OnlyErrorDialogs','SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,'OnlyErrorDialogs','SendToRecycleBin') }; 'OK' } catch { 'FAIL' }`, [p], { timeout: 120000 });
  if (r.ok && /OK/.test(r.out) && !fs.existsSync(p)) return { ok: true, how: 'trash' };
  return { ok: false, reason: 'locked' };
}

// Delete at the next restart (MoveFileEx with MOVEFILE_DELAY_UNTIL_REBOOT). Deepest items first.
async function scheduleReboot(items) {
  const r = await psWithLines(String.raw`Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class BpMv { [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool MoveFileEx(string a, string b, int f); }
'@
$n=0; foreach($x in $L){ if([BpMv]::MoveFileEx($x,$null,4)){ $n++ } }; Write-Output $n`, items, { timeout: 60000 });
  return r.ok ? parseInt(r.out.trim(), 10) || 0 : 0;
}

// Permanent delete of a locked item: close the programs holding it (only the ones the user saw), delete, else schedule for restart.
// onProgress gets { stage:'close'|'delete', done, of, pct }. delStop() stops it between files.
let delCtl = null;
function delStop() { if (delCtl) { delCtl.stop = true; return true; } return false; }
async function killProc(pid) {
  const r = await win.run('taskkill.exe', ['/PID', String(pid), '/F'], { timeout: 15000 }); return r.ok;
}
async function killAndDelete(p, extra, onProgress = () => {}) {
  const c = check(p, extra); if (!c.ok) return { ok: false, reason: c.reason };
  if (!fs.existsSync(p)) return { ok: true, how: 'gone' };
  if (delCtl) return { ok: false, reason: 'busy' };
  const st = fs.lstatSync(p); const w = st.isDirectory() && !st.isSymbolicLink() ? walk(p) : { files: [p], dirs: [] };
  const lk = await lockers(w.files); const closed = [], kept = [];
  let i = 0;
  for (const x of lk) {
    onProgress({ stage: 'close', done: i++, of: lk.length, pct: 0, name: x.name });
    if (x.system) { kept.push(x); continue; }
    (await killProc(x.pid) ? closed : kept).push(x);
  }
  if (lk.length) onProgress({ stage: 'close', done: lk.length, of: lk.length, pct: 0 });
  if (closed.length) await new Promise((r) => setTimeout(r, 700));
  const ctl = delCtl = { stop: false };
  try {
    const all = walk(p, 500000); let n = 0, last = 0; const total = Math.max(1, all.files.length);
    for (const f of all.files) {
      if (ctl.stop) return { ok: false, reason: 'stopped', files: n };
      try { fs.rmSync(f, { force: true }); } catch (e) { /* retried below */ }
      n++; const now = Date.now(); if (now - last > 120) { last = now; onProgress({ stage: 'delete', done: n, of: all.files.length, pct: n / total }); await new Promise((r) => setImmediate(r)); }
    }
    for (const d of all.dirs.slice().reverse()) { try { fs.rmdirSync(d); } catch (e) { /* retried below */ } }
    onProgress({ stage: 'delete', done: all.files.length, of: all.files.length, pct: 1 });
  } finally { delCtl = null; }
  try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { /* handled below */ }
  if (!fs.existsSync(p)) return { ok: true, how: 'deleted', closed: closed.length, kept: kept.length };
  const rest = walk(p); const items = [...rest.files, ...rest.dirs.reverse()];
  const n = await scheduleReboot(items);
  return n > 0 ? { ok: true, how: 'reboot', scheduled: n, closed: closed.length } : { ok: false, reason: 'stuck' };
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

module.exports = { delStop, killProc, check, walk, inspect, trash, killAndDelete, scheduleReboot, secureWipe, wipeStop, mediaType, ctxStatus, ctxSet, ctxCleanOld, ITEMS, MAIN_KEY, OLD_KEYS, lockers };
