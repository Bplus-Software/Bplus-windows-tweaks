'use strict';
const fs = require('fs');
const path = require('path');
const win = require('./win');

const psq = (x) => String(x).replace(/'/g, "''");
const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';
const SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
const CDM = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';
const ADV = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced';

// A tweak: { id, admin, presets:{balanced,gaming,battery}, check(): bool, apply(ops): void }
// ops collects undo records.
async function setReg(ops, key, name, type, data) {
  const prev = await win.regGet(key, name);
  ops.push({ type: 'reg', key, name, prev: prev ? { type: prev.type, data: win.toRegData(prev.type, prev.data) } : null });
  return win.regSet(key, name, type, data);
}
async function regIs(key, name, want) {
  const v = await win.regGet(key, name);
  if (!v) return false;
  return v.type === 'REG_DWORD' ? win.dwordToInt(v.data) === want : String(v.data) === String(want);
}
async function svcStart(name) {
  // registry read is ~100x faster than starting PowerShell
  const v = await win.regGet('HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + name, 'Start');
  if (!v) return null;
  return { 2: 'auto', 3: 'demand', 4: 'disabled' }[win.dwordToInt(v.data)] || null;
}
async function svcDisable(ops, name) {
  const prev = await svcStart(name);
  if (!prev) return false;
  ops.push({ type: 'svc', name, prev });
  await win.run('sc.exe', ['stop', name]);
  const r = await win.run('sc.exe', ['config', name, 'start=', 'disabled']);
  return r.ok;
}
async function activeScheme() {
  const r = await win.run('powercfg.exe', ['/getactivescheme']);
  const m = r.out.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return m ? m[1].toLowerCase() : null;
}
async function setScheme(ops, guid) {
  const prev = await activeScheme();
  let r = await win.run('powercfg.exe', ['/setactive', guid]);
  if (!r.ok) { // plan hidden on some PCs: create it from the template first
    const d = await win.run('powercfg.exe', ['/duplicatescheme', guid]);
    const m = d.out.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (m) r = await win.run('powercfg.exe', ['/setactive', m[1]]);
  }
  if (r.ok && prev) ops.push({ type: 'power', prev });
  return r.ok;
}

const tweaks = [
  { id: 'power_high', presets: { balanced: true, gaming: true, battery: false },
    check: async () => (await activeScheme()) === HIGH,
    apply: (ops) => setScheme(ops, HIGH) },
  { id: 'power_balanced_battery', presets: { balanced: false, gaming: false, battery: true }, hidden: true,
    check: async () => (await activeScheme()) === BALANCED,
    apply: (ops) => setScheme(ops, BALANCED) },
  { id: 'visual_fx', presets: { balanced: false, gaming: true, battery: true },
    check: () => regIs('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects', 'VisualFXSetting', 2),
    apply: async (ops) => {
      let ok = await setReg(ops, 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects', 'VisualFXSetting', 'REG_DWORD', 2);
      ok = (await setReg(ops, 'HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', 'REG_SZ', '0')) && ok;
      ok = (await setReg(ops, ADV, 'TaskbarAnimations', 'REG_DWORD', 0)) && ok;
      return ok;
    } },
  { id: 'game_dvr', presets: { balanced: true, gaming: true, battery: true },
    check: () => regIs('HKCU\\System\\GameConfigStore', 'GameDVR_Enabled', 0),
    apply: async (ops) => {
      let ok = await setReg(ops, 'HKCU\\System\\GameConfigStore', 'GameDVR_Enabled', 'REG_DWORD', 0);
      ok = (await setReg(ops, 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 'REG_DWORD', 0)) && ok;
      return ok;
    } },
  { id: 'ads_tips', presets: { balanced: true, gaming: true, battery: true },
    check: () => regIs(CDM, 'SubscribedContent-338389Enabled', 0),
    apply: async (ops) => {
      let ok = true;
      for (const n of ['SubscribedContent-338388Enabled', 'SubscribedContent-338389Enabled', 'SubscribedContent-310093Enabled', 'SubscribedContent-353694Enabled', 'SubscribedContent-353696Enabled', 'SystemPaneSuggestionsEnabled', 'SoftLandingEnabled', 'RotatingLockScreenOverlayEnabled', 'SilentInstalledAppsEnabled'])
        ok = (await setReg(ops, CDM, n, 'REG_DWORD', 0)) && ok;
      ok = (await setReg(ops, ADV, 'ShowSyncProviderNotifications', 'REG_DWORD', 0)) && ok;
      return ok;
    } },
  { id: 'bg_apps', presets: { balanced: true, gaming: true, battery: true },
    check: () => regIs('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1),
    apply: (ops) => setReg(ops, 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 'REG_DWORD', 1) },
  { id: 'telemetry', admin: true, presets: { balanced: false, gaming: false, battery: false },
    check: async () => (await svcStart('DiagTrack')) === 'disabled',
    apply: async (ops) => { const a = await svcDisable(ops, 'DiagTrack'); const b = await svcDisable(ops, 'dmwappushservice'); return a || b; } },
  { id: 'sysmain', admin: true, presets: { balanced: false, gaming: false, battery: false }, ssdOnly: true,
    check: async () => (await svcStart('SysMain')) === 'disabled',
    apply: (ops) => svcDisable(ops, 'SysMain') },
  { id: 'indexing', admin: true, presets: { balanced: false, gaming: false, battery: false },
    check: async () => (await svcStart('WSearch')) === 'disabled',
    apply: (ops) => svcDisable(ops, 'WSearch') },
  { id: 'hibernate', admin: true, presets: { balanced: false, gaming: false, battery: false },
    check: async () => { const v = await win.regGet('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power', 'HibernateEnabled'); return !!v && win.dwordToInt(v.data) === 0; },
    apply: async (ops) => { const r = await win.run('powercfg.exe', ['/hibernate', 'off']); if (r.ok) ops.push({ type: 'hibernate', prev: 'on' }); return r.ok; } }
];

const actions = {
  trim: async () => {
    const r = await win.ps(`$d=Get-Partition -DriveLetter C -ErrorAction Stop | Get-Disk | Get-PhysicalDisk; if($d.MediaType -eq 'SSD'){Optimize-Volume -DriveLetter C -ReTrim -ErrorAction Stop; 'SSD: TRIM done'} else {Optimize-Volume -DriveLetter C -Defrag -ErrorAction Stop; 'HDD: defrag done'}`, { timeout: 3600000 });
    return { ok: r.ok, msg: r.ok ? r.out.trim() : r.err.trim().slice(0, 300) };
  },
  dns: async () => { const r = await win.run('ipconfig.exe', ['/flushdns']); return { ok: r.ok, msg: r.ok ? 'DNS cache flushed' : r.err.slice(0, 300) }; }
};

function undoFile(dir) { return path.join(dir, 'undo.json'); }
function readUndo(dir) { try { return JSON.parse(fs.readFileSync(undoFile(dir), 'utf8')); } catch (e) { return []; } }
function writeUndo(dir, list) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(undoFile(dir), JSON.stringify(list.slice(-50), null, 1)); }

async function list() {
  return Promise.all(tweaks.filter((t) => !t.hidden).map(async (t) => ({ id: t.id, admin: !!t.admin, ssdOnly: !!t.ssdOnly, presets: t.presets, applied: await t.check().catch(() => false) })));
}

// apply a set of ids; each is its own undo entry
async function apply(ids, dataDir) {
  const undo = readUndo(dataDir);
  const results = [];
  for (const id of ids) {
    const t = tweaks.find((x) => x.id === id);
    if (!t) continue;
    const ops = [];
    let ok = false;
    try { ok = !!(await t.apply(ops)); } catch (e) { ok = false; }
    if (ops.length) undo.push({ id, ts: Date.now(), ops });
    results.push({ id, ok });
  }
  writeUndo(dataDir, undo);
  return results;
}

function recordUndo(dataDir, id, ops) {
  if (!ops.length) return;
  const undo = readUndo(dataDir); undo.push({ id, ts: Date.now(), ops }); writeUndo(dataDir, undo);
}
async function undoOps(ops) {
  for (const op of ops.slice().reverse()) {
    if (op.type === 'reg') {
      if (op.prev) await win.regSet(op.key, op.name, op.prev.type, op.prev.data); else await win.regDelete(op.key, op.name);
    } else if (op.type === 'svc') {
      await win.run('sc.exe', ['config', op.name, 'start=', op.prev]);
      if (op.prev !== 'disabled') await win.run('sc.exe', ['start', op.name]);
    } else if (op.type === 'power') await win.run('powercfg.exe', ['/setactive', op.prev]);
    else if (op.type === 'hibernate') await win.run('powercfg.exe', ['/hibernate', 'on']);
    else if (op.type === 'task') await win.ps(`Enable-ScheduledTask -TaskPath '${psq(op.path)}' -TaskName '${psq(op.name)}' | Out-Null`);
    else if (op.type === 'dns') await win.ps(op.prev && op.prev.length ? `Set-DnsClientServerAddress -InterfaceIndex ${parseInt(op.index, 10)} -ServerAddresses (${op.prev.map((a) => `'${psq(a)}'`).join(',')})` : `Set-DnsClientServerAddress -InterfaceIndex ${parseInt(op.index, 10)} -ResetServerAddresses`);
  }
}
async function undoLast(dataDir, onlyId) {
  const undo = readUndo(dataDir);
  let idx = -1;
  for (let i = undo.length - 1; i >= 0; i--) if (!onlyId || undo[i].id === onlyId) { idx = i; break; }
  if (idx < 0) return { ok: false, none: true };
  const [entry] = undo.splice(idx, 1);
  await undoOps(entry.ops);
  writeUndo(dataDir, undo);
  return { ok: true, id: entry.id };
}
async function undoAll(dataDir) {
  const undo = readUndo(dataDir);
  for (const e of undo.slice().reverse()) await undoOps(e.ops);
  writeUndo(dataDir, []);
  return { ok: true, count: undo.length };
}

module.exports = { list, apply, undoLast, undoAll, actions, readUndo, tweaks, setReg, svcStart, svcDisable, setScheme, activeScheme, recordUndo, HIGH };
