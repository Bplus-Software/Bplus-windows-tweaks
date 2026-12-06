'use strict';
// Quick scan: Windows Defender quick scan (if Defender is on) + a read-only look at autorun entries (like Autoruns).
// It only QUARANTINES clear-cut cases, always after the user presses the button. Nothing is deleted for good unless the user presses delete in the quarantine list.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const win = require('./win');
const shred = require('./shred');

const W = path.win32;
const lowp = (p) => String(p || '').toLowerCase();
let last = { items: [], at: 0 };
let running = null;

// Gathers autorun entries. Read-only. target = the program path found in the command, sig = Authenticode status of that file.
const AUTORUN_PS = String.raw`$ErrorActionPreference='SilentlyContinue'
function Tgt($c){ $c=[Environment]::ExpandEnvironmentVariables([string]$c); if($c -match '^\s*"([^"]+)"'){ return $Matches[1] }; if($c -match '^\s*([A-Za-z]:\\[^"]*?\.(exe|bat|cmd|com|scr|vbs|vbe|js|jse|wsf|ps1|lnk|dll))'){ return $Matches[1] }; return '' }
$items=@()
foreach($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run','HKLM:\Software\Microsoft\Windows\CurrentVersion\Run','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'){
  $p=Get-ItemProperty -Path $k; if(-not $p){ continue }
  foreach($n in $p.PSObject.Properties){ if($n.Name -like 'PS*'){ continue }; $items+=[pscustomobject]@{kind='reg';key=$k;name=[string]$n.Name;cmd=[string]$n.Value;target=(Tgt $n.Value)} }
}
$sh=New-Object -ComObject WScript.Shell
foreach($d in [Environment]::GetFolderPath('Startup'),[Environment]::GetFolderPath('CommonStartup')){
  foreach($f in @(Get-ChildItem -LiteralPath $d -File -Force)){ if($f.Name -ieq 'desktop.ini'){ continue }
    $t=$f.FullName; if($f.Extension -ieq '.lnk'){ $t=[string]$sh.CreateShortcut($f.FullName).TargetPath }
    $items+=[pscustomobject]@{kind='startup';key=$d;name=$f.Name;cmd=$f.FullName;target=$t;file=$f.FullName} }
}
foreach($t in @(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' })){
  $a=@($t.Actions | Where-Object { $_.Execute })[0]; if(-not $a){ continue }
  $items+=[pscustomobject]@{kind='task';key=[string]$t.TaskPath;name=[string]$t.TaskName;cmd=([string]$a.Execute+' '+[string]$a.Arguments);target=(Tgt $a.Execute)}
}
foreach($i in $items){ $i | Add-Member -NotePropertyName exists -NotePropertyValue ([bool]($i.target -and (Test-Path -LiteralPath $i.target -PathType Leaf)))
  $sig=''; $pub=''
  if($i.exists -and $i.target -notmatch '^(?i)[A-Z]:\\(Windows|Program Files)'){ $s=Get-AuthenticodeSignature -LiteralPath $i.target; $sig=[string]$s.Status; $pub=[string]$s.SignerCertificate.Subject }
  $i | Add-Member -NotePropertyName sig -NotePropertyValue $sig; $i | Add-Member -NotePropertyName pub -NotePropertyValue $pub }
$items`;

const DEF_STATUS_PS = `$ErrorActionPreference='SilentlyContinue'; $s=Get-MpComputerStatus; if($s -and $s.AntivirusEnabled -and $s.AMServiceEnabled){ 'on' } else { 'off' }`;
const DEF_FOUND_PS = (sinceIso) => String.raw`$ErrorActionPreference='SilentlyContinue'
$since=[datetime]'${sinceIso}'; $names=@{}; foreach($t in @(Get-MpThreat)){ $names[[string]$t.ThreatID]=[string]$t.ThreatName }
$out=@(); foreach($d in @(Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -ge $since })){
  foreach($r in @($d.Resources)){ if($r -match '^file:_(.+)$'){ $out+=[pscustomobject]@{id=[string]$d.ThreatID;name=$names[[string]$d.ThreatID];file=$Matches[1]} } } }
$out`;

function parseJson(out) { try { const j = JSON.parse(out); return j == null ? [] : Array.isArray(j) ? j : [j]; } catch (e) { return []; } }

function psSpawn(script, timeout, hold) {
  return new Promise((resolve) => {
    if (!win.isWin) return resolve({ ok: false, out: '' });
    let p; try { p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true }); } catch (e) { return resolve({ ok: false, out: '' }); }
    hold.proc = p; let out = '';
    p.stdout.on('data', (d) => { out += d.toString('utf8'); });
    const t = setTimeout(() => { try { p.kill(); } catch (e) {} }, timeout);
    p.on('close', (c) => { clearTimeout(t); hold.proc = null; resolve({ ok: c === 0, out }); });
    p.on('error', () => { clearTimeout(t); resolve({ ok: false, out: '' }); });
  });
}

// Decides what to do with each autorun entry. Returns null when the entry is fine or unknown (not shown).
function classify(it, exists = fs.existsSync) {
  const t = String(it.target || ''), L = lowp(t);
  const sys = /^[a-z]:\\(windows|program files|program files \(x86\)|programdata\\microsoft)(\\|$)/.test(L);
  if (sys) return null;
  if (!t) return null;
  const hasDrive = /^[a-z]:\\/.test(L);
  if (!hasDrive) return null;
  if (!it.exists) {
    try { if (!exists(W.parse(t).root)) return null; } catch (e) { /* assume the drive is there */ }
    return { cat: 'broken', pre: true, sev: 'wr' };
  }
  if (it.sig === 'Valid') return null;
  const inTemp = /\\appdata\\local\\temp\\|^[a-z]:\\windows\\temp\\|^[a-z]:\\temp\\/.test(L);
  const inApp = /\\appdata\\(local|roaming)\\|\\users\\public\\|\\downloads\\/.test(L);
  if (inTemp) return { cat: 'suspicious', pre: true, sev: 'wr' };
  if (inApp) return { cat: 'unsigned', pre: false, sev: 'wr' };
  return null;
}

function idFor(parts) { return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12); }

async function scan(onProgress = () => {}) {
  if (!win.isWin) return { ok: false, error: 'Windows only' };
  if (running) return { ok: false, error: 'busy' };
  const hold = { proc: null, stop: false }; running = hold;
  try {
    const items = []; const notes = {};
    onProgress({ step: 'defender', state: 'run', pct: 0.03 });
    const st = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DEF_STATUS_PS], { timeout: 30000 });
    notes.defender = st.ok && /on/.test(st.out) ? 'on' : 'off';
    if (notes.defender === 'on') {
      const start = new Date(Date.now() - 60000).toISOString().replace(/\.\d+Z$/, '');
      const r = await psSpawn(`$ErrorActionPreference='Stop'; try { Start-MpScan -ScanType QuickScan; 'DONE' } catch { 'FAIL' }`, 20 * 60 * 1000, hold);
      if (hold.stop) return { ok: false, error: 'stopped' };
      if (!r.ok || !/DONE/.test(r.out)) notes.defender = 'failed';
      else {
        const f = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', DEF_FOUND_PS(start) + ' | ConvertTo-Json -Compress -Depth 3'], { timeout: 60000 });
        const seen = new Set();
        for (const d of parseJson(f.out)) {
          const file = String(d.file || ''); if (!file || seen.has(lowp(file))) continue; seen.add(lowp(file));
          if (!fs.existsSync(file)) continue; // Defender already dealt with it
          if (!shred.check(file).ok) continue; // never touch system files
          items.push({ id: idFor(['def', file]), cat: 'threat', pre: true, sev: 'bd', label: d.name || '', file, acts: [{ t: 'file', orig: file }] });
        }
      }
    }
    onProgress({ step: 'defender', state: 'done', pct: 0.7 });
    if (hold.stop) return { ok: false, error: 'stopped' };
    onProgress({ step: 'autorun', state: 'run', pct: 0.72 });
    const a = await win.ps(AUTORUN_PS + ' | ConvertTo-Json -Compress -Depth 3', { timeout: 120000 });
    const listed = parseJson(a.out); notes.autorunOk = a.ok;
    for (const it of listed) {
      const c = classify(it); if (!c) continue;
      const acts = [];
      if (it.kind === 'reg') acts.push({ t: 'reg', key: it.key, name: it.name, value: it.cmd });
      else if (it.kind === 'startup') acts.push({ t: 'file', orig: it.file });
      else if (it.kind === 'task') acts.push({ t: 'task', path: it.key, name: it.name });
      if (c.cat !== 'broken' && it.exists && it.target && shred.check(it.target).ok && it.kind !== 'startup') acts.push({ t: 'file', orig: it.target });
      items.push({ id: idFor([it.kind, it.key, it.name]), cat: c.cat, pre: c.pre, sev: c.sev, kind: it.kind, label: it.name, file: it.target || it.cmd, acts });
    }
    onProgress({ step: 'autorun', state: 'done', pct: 1 });
    last = { items, at: Date.now(), notes };
    return { ok: true, at: last.at, notes, items: items.map(({ acts, ...x }) => x) };
  } finally { running = null; }
}
function scanStop() { if (running) { running.stop = true; try { running.proc && running.proc.kill(); } catch (e) {} return true; } return false; }

// ---- quarantine ----
const qDir = (dd) => path.join(dd, 'quarantine');
const mf = (dd) => path.join(qDir(dd), 'manifest.json');
function readM(dd) { try { return JSON.parse(fs.readFileSync(mf(dd), 'utf8')); } catch (e) { return []; } }
function writeM(dd, m) { fs.mkdirSync(qDir(dd), { recursive: true }); fs.writeFileSync(mf(dd), JSON.stringify(m, null, 1)); }
const regPath = (k) => String(k).replace(/^HKCU:\\/i, 'HKCU\\').replace(/^HKLM:\\/i, 'HKLM\\');
const safeTask = (s) => /^[\w .\-\\{}()]+$/.test(s);

function moveFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e) { if (e.code !== 'EXDEV') throw e; fs.copyFileSync(from, to); fs.unlinkSync(from); }
}

async function quarantine(dd, ids) {
  const m = readM(dd); const results = [];
  for (const id of ids) {
    const it = last.items.find((x) => x.id === id); if (!it) { results.push({ id, ok: false, reason: 'gone' }); continue; }
    const done = []; let err = null;
    for (const a of it.acts) {
      try {
        if (a.t === 'reg') {
          const cur = await win.regGet(regPath(a.key), a.name); // the real type and data are saved, so a restore puts back the same value
          const r = await win.regDelete(regPath(a.key), a.name);
          if (!r) throw new Error('admin'); done.push({ t: 'reg', key: a.key, name: a.name, value: cur ? cur.data : a.value, vtype: cur ? cur.type : 'REG_SZ' });
        } else if (a.t === 'task') {
          if (!safeTask(a.path) || !safeTask(a.name)) throw new Error('bad');
          const r = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Disable-ScheduledTask -TaskPath '${a.path.replace(/'/g, "''")}' -TaskName '${a.name.replace(/'/g, "''")}' | Out-Null`], { timeout: 30000 });
          if (!r.ok) throw new Error('admin'); done.push({ t: 'task', path: a.path, name: a.name });
        } else if (a.t === 'file') {
          if (!shred.check(a.orig).ok || !fs.existsSync(a.orig)) throw new Error('skip');
          const q = path.join(qDir(dd), id + '_' + done.filter((x) => x.t === 'file').length + '.bin');
          moveFile(a.orig, q); done.push({ t: 'file', orig: a.orig, q: path.basename(q) });
        }
      } catch (e) { err = String(e && e.message || e); if (err !== 'skip') break; }
    }
    if (done.length) { m.unshift({ id, label: it.label, cat: it.cat, at: Date.now(), acts: done }); results.push({ id, ok: true, partial: !!err && err !== 'skip' }); }
    else results.push({ id, ok: false, reason: err === 'admin' ? 'admin' : 'failed' });
  }
  writeM(dd, m);
  return results;
}

const qlist = (dd) => readM(dd).map((e) => ({ id: e.id, label: e.label, cat: e.cat, at: e.at, files: e.acts.filter((a) => a.t === 'file').length, file: (e.acts.find((a) => a.t === 'file') || {}).orig || '' }));

async function restore(dd, id) {
  const m = readM(dd); const e = m.find((x) => x.id === id); if (!e) return { ok: false, reason: 'gone' };
  const left = [];
  for (const a of e.acts.slice().reverse()) {
    try {
      if (a.t === 'file') {
        const q = path.join(qDir(dd), a.q);
        if (!fs.existsSync(q)) { if (fs.existsSync(a.orig)) continue; left.unshift(a); continue; } // already put back by an earlier try
        if (fs.existsSync(a.orig)) { left.unshift(a); continue; } // another file is there now: never overwrite it
        moveFile(q, a.orig);
      } else if (a.t === 'reg') { if (!(await win.regSet(regPath(a.key), a.name, a.vtype || 'REG_SZ', a.value))) left.unshift(a); }
      else if (a.t === 'task') { const r = await win.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Enable-ScheduledTask -TaskPath '${a.path.replace(/'/g, "''")}' -TaskName '${a.name.replace(/'/g, "''")}' | Out-Null`], { timeout: 30000 }); if (!r.ok) left.unshift(a); }
    } catch (x) { left.unshift(a); }
  }
  // steps already put back are not repeated on the next try; the entry stays with what is left
  writeM(dd, left.length ? m.map((x) => (x.id === id ? { ...x, acts: left } : x)) : m.filter((x) => x.id !== id));
  return { ok: left.length === 0, reason: left.length ? 'restorePartial' : undefined, left: left.length };
}

function qdelete(dd, id) {
  const m = readM(dd); const e = m.find((x) => x.id === id); if (!e) return { ok: false, reason: 'gone' };
  let bad = 0;
  for (const a of e.acts) if (a.t === 'file') { try { fs.unlinkSync(path.join(qDir(dd), a.q)); } catch (x) { if (x.code !== 'ENOENT') bad++; } }
  if (bad) return { ok: false, reason: 'failed' }; // the record stays, so the file is not forgotten
  writeM(dd, m.filter((x) => x.id !== id));
  return { ok: true };
}

module.exports = { scan, scanStop, quarantine, qlist, restore, qdelete, classify, _setLast: (l) => { last = l; }, addItems: (list) => { const ids = new Set(list.map((x) => x.id)); last = { ...last, items: [...last.items.filter((x) => !ids.has(x.id)), ...list] }; } };
