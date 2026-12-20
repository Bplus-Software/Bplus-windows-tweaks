'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const win = require('./win');

let hwCache = null;
// slow PowerShell queries (disk type, Defender): run once in the background, then reuse
function hw() {
  if (!hwCache) hwCache = (async () => {
    let ssd = null, defender = null;
    if (win.isWin) {
      const [d, m] = await Promise.all([
        win.psJson('Get-PhysicalDisk | Select-Object -First 4 MediaType,FriendlyName'),
        win.psJson('Get-MpComputerStatus -ErrorAction SilentlyContinue | Select-Object AntivirusEnabled,RealTimeProtectionEnabled')]);
      if (d) { const arr = Array.isArray(d) ? d : [d]; ssd = arr.some((x) => x.MediaType === 'SSD'); }
      if (m) defender = { enabled: !!m.AntivirusEnabled, realtime: !!m.RealTimeProtectionEnabled };
    }
    return { ssd, defender };
  })();
  return hwCache;
}
const validQuantity = (total, amount) => Number.isFinite(total) && total > 0 && Number.isFinite(amount) && amount >= 0 && amount <= total;
function readCapacity(drive, stat = fs.statfsSync) {
  try {
    const s = stat(drive);
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    if (validQuantity(total, free)) return { total, free };
  } catch {}
  return { total: null, free: null };
}
let hwDone = null;
async function info(wait = false) {
  const sysDrive = (process.env.SystemDrive || 'C:') + '\\';
  const disk = readCapacity(win.isWin ? sysDrive : '/');
  const total = os.totalmem(), free = os.freemem();
  const p = hw(); p.then((v) => { hwDone = v; });
  const extra = wait ? await p : (hwDone || { ssd: null, defender: null });
  return { os: os.type() + ' ' + os.release(), cpu: (os.cpus()[0] || {}).model || '', cores: os.cpus().length, mem: { total, used: total - free }, disk, ssd: extra.ssd, defender: extra.defender, admin: await win.isAdmin(), host: os.hostname() };
}

// Health score from real findings. Returns {score, factors:[{key,points,detail}]}
function score({ sys, scan, startupEnabled, tweaks }) {
  if (!validQuantity(sys?.disk?.total, sys?.disk?.free) || !validQuantity(sys?.mem?.total, sys?.mem?.used)) return { score: null, factors: [] };
  let s = 100; const f = [];
  const add = (key, pts, detail) => { if (pts > 0) { s -= pts; f.push({ key, points: pts, detail }); } };
  const safeBytes = (scan || []).filter((i) => i.safety === 'safe').reduce((a, i) => a + i.size, 0);
  const gb = safeBytes / 1073741824;
  add('junk', Math.min(25, Math.round(gb * 3)), gb.toFixed(1) + ' GB');
  const used = 1 - sys.disk.free / sys.disk.total;
  add('disk', used > 0.9 ? 15 : used > 0.8 ? 8 : 0, Math.round(used * 100) + '%');
  add('startup', startupEnabled > 20 ? 15 : startupEnabled > 12 ? 8 : startupEnabled > 8 ? 3 : 0, String(startupEnabled));
  const mu = sys.mem.used / sys.mem.total;
  add('memory', mu > 0.9 ? 10 : mu > 0.8 ? 5 : 0, Math.round(mu * 100) + '%');
  if (sys.defender && !sys.defender.enabled) add('defender', 10, 'off');
  const recommended = ['game_dvr', 'ads_tips', 'bg_apps'];
  const missing = (tweaks || []).filter((t) => recommended.includes(t.id) && !t.applied).length;
  add('tweaks', missing * 2, String(missing));
  return { score: Math.max(0, s), factors: f };
}

function restoreList() {
  return win.psJson("Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Select-Object SequenceNumber,Description,@{n='Time';e={$_.ConvertToDateTime($_.CreationTime).ToString('s')}}");
}
// Windows allows one restore point per 24 hours and only when System Protection is on; in those cases Checkpoint-Computer only prints a warning. So the result is checked: a restore point made in the last 15 minutes must exist.
async function createRestorePoint() {
  const r = await win.ps("$ErrorActionPreference='Stop'; Checkpoint-Computer -Description 'B+ Windows Tweaks' -RestorePointType MODIFY_SETTINGS -WarningAction SilentlyContinue; $n = Get-ComputerRestorePoint | Sort-Object SequenceNumber | Select-Object -Last 1; if ($n -and ((Get-Date) - $n.ConvertToDateTime($n.CreationTime)).TotalMinutes -lt 15) { 'RP_OK' } else { throw 'No new restore point was created (Windows allows one every 24 hours, or System Protection is off)' }", { timeout: 180000 });
  const ok = r.ok && /RP_OK/.test(r.out || '');
  return { ok, msg: ok ? '' : String(r.err || 'No new restore point was created').trim().slice(0, 300) };
}
// Destructive and advanced changes require a newly created, positively identified point.
async function createCleanupRestorePoint(kind = 'cleanup') {
  const description = 'B+ Tweaks ' + (kind === 'repair' ? 'repair ' : kind === 'appRemoval' ? 'app removal ' : 'cleanup ') + require('crypto').randomBytes(8).toString('hex');
  const script = "$ErrorActionPreference='Stop'; $name='" + description + "'; Checkpoint-Computer -Description $name -RestorePointType MODIFY_SETTINGS -WarningAction SilentlyContinue; if (Get-ComputerRestorePoint | Where-Object { $_.Description -ceq $name } | Select-Object -First 1) { 'RP_OK' }";
  const r = await win.ps(script, { timeout: 180000 });
  return { ok: r.ok && String(r.out || '').trim() === 'RP_OK' };
}
function openRestore() { return win.run('rstrui.exe', []); }

// Scheduled safe cleaning
const TASK = 'B+ Windows Tweaks Auto Clean';
async function scheduleStatus() { const r = await win.run('schtasks.exe', ['/Query', '/TN', TASK]); return r.ok; }
async function scheduleSet(on, exe) {
  if (!on) { const r = await win.run('schtasks.exe', ['/Delete', '/TN', TASK, '/F']); return r.ok; }
  const r = await win.run('schtasks.exe', ['/Create', '/TN', TASK, '/TR', `"${exe}" --auto-clean`, '/SC', 'WEEKLY', '/D', 'SUN', '/ST', '12:00', '/RL', 'HIGHEST', '/F']);
  return r.ok;
}
module.exports = { info, score, readCapacity, restoreList, createRestorePoint, createCleanupRestorePoint, openRestore, scheduleStatus, scheduleSet };
