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
let hwDone = null;
async function info(wait = false) {
  const sysDrive = (process.env.SystemDrive || 'C:') + '\\';
  let disk = { total: 0, free: 0 };
  try { const s = fs.statfsSync(win.isWin ? sysDrive : '/'); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch (e) {}
  const total = os.totalmem(), free = os.freemem();
  const p = hw(); p.then((v) => { hwDone = v; });
  const extra = wait ? await p : (hwDone || { ssd: null, defender: null });
  return { os: os.type() + ' ' + os.release(), cpu: (os.cpus()[0] || {}).model || '', cores: os.cpus().length, mem: { total, used: total - free }, disk, ssd: extra.ssd, defender: extra.defender, admin: await win.isAdmin(), host: os.hostname() };
}

// Health score from real findings. Returns {score, factors:[{key,points,detail}]}
function score({ sys, scan, startupEnabled, tweaks }) {
  let s = 100; const f = [];
  const add = (key, pts, detail) => { if (pts > 0) { s -= pts; f.push({ key, points: pts, detail }); } };
  const safeBytes = (scan || []).filter((i) => i.safety === 'safe').reduce((a, i) => a + i.size, 0);
  const gb = safeBytes / 1073741824;
  add('junk', Math.min(25, Math.round(gb * 3)), gb.toFixed(1) + ' GB');
  const used = sys.disk.total ? 1 - sys.disk.free / sys.disk.total : 0;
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
async function createRestorePoint() {
  const r = await win.ps("Checkpoint-Computer -Description 'B+ Windows Tweaks' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop", { timeout: 180000 });
  return { ok: r.ok, msg: r.ok ? '' : r.err.trim().slice(0, 300) };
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
module.exports = { info, score, restoreList, createRestorePoint, openRestore, scheduleStatus, scheduleSet };
