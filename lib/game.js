'use strict';
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const win = require('./win');
const opt = require('./optimize');

const NEVER_CLOSE = new Set(['explorer', 'dwm', 'winlogon', 'csrss', 'services', 'lsass', 'svchost', 'system', 'idle', 'taskmgr', 'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'sihost', 'ctfmon', 'fontdrvhost', 'msmpeng', 'securityhealthsystray', 'applicationframehost', 'systemsettings', 'bplus windows tweaks', 'b+ windows tweaks', 'electron']);
const quote = (value) => String(value).replace(/'/g, "''");
const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const orNull = async (fn) => { try { return await fn(); } catch (_) { return null; } };
function launch(path) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(path, [], { detached: true, stdio: 'ignore' }); } catch (_) { resolve(false); return; }
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

function createGame(deps = {}) {
  const psJson = deps.psJson || ((...a) => win.psJson(...a));
  const ps = deps.ps || ((...a) => win.ps(...a));
  const run = deps.run || ((...a) => win.run(...a));
  const open = deps.launch || launch;
  const save = deps.saveUndo || ((dir, id, ops) => opt.recordUndo(dir, id, ops));
  const forget = deps.forgetUndo || ((dir, id) => opt.forgetUndo(dir, id));
  const high = opt.HIGH;
  let snapshot = new Map(), session = null, busy = false, last = null;
  const activeScheme = async () => {
    const r = await orNull(() => run('powercfg.exe', ['/getactivescheme']));
    return r?.ok ? String(r.out).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0].toLowerCase() || null : null;
  };
  const setActive = (id) => orNull(() => run('powercfg.exe', ['/setactive', id]));
  const view = () => ({ active: !!session, busy, last, pending: session ? { apps: session.closed.length, power: !!session.power } : null });

  async function list() {
    if (session || busy) return { ...view(), apps: [] };
    const r = await orNull(() => psJson(`$ErrorActionPreference='Stop'; $s=(Get-Process -Id $PID).SessionId; $a=@(Get-Process | Where-Object { $_.SessionId -eq $s -and $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { try { if ($_.Path){ [pscustomobject]@{ id=$_.Id; name=$_.ProcessName; title=$_.MainWindowTitle; path=$_.Path; start=[string]($_.StartTime.ToUniversalTime().Ticks); mb=[math]::Round($_.WorkingSet64/1MB) } } } catch {} }); [pscustomobject]@{ apps=$a }`, { timeout: 30000 }));
    if (session || busy) return { ...view(), apps: [] };
    const rows = Array.isArray(r?.apps) ? r.apps.filter(p => p && Number.isSafeInteger(p.id) && p.id > 0 && p.id !== process.pid && typeof p.name === 'string' && !NEVER_CLOSE.has(p.name.toLowerCase()) && typeof p.path === 'string' && /^[A-Z]:\\.+\.exe$/i.test(p.path) && !/\\Windows\\/i.test(p.path) && /^\d{12,22}$/.test(p.start)) : null;
    snapshot = new Map((rows || []).map(p => [p.id, p]));
    const apps = (rows || []).map(p => ({ id: p.id, name: p.name, title: String(p.title || p.name).slice(0, 80), mb: p.mb })).sort((a, b) => b.mb - a.mb);
    return { ...view(), apps, readFailed: rows == null };
  }

  async function requestClose(p) {
    const r = await orNull(() => ps(`$ErrorActionPreference='Stop'; $p=Get-Process -Id ${p.id} -ErrorAction SilentlyContinue; if(!$p -or $p.ProcessName -ine '${quote(p.name)}' -or $p.Path -ine '${quote(p.path)}' -or [string]($p.StartTime.ToUniversalTime().Ticks) -cne '${p.start}') { 'GM_CHANGED'; return }; if (!$p.CloseMainWindow()) { 'GM_REFUSED'; return }; if ($p.WaitForExit(6000)) { 'GM_CLOSED' } else { 'GM_WAITING' }`, { timeout: 12000 }));
    return r?.ok ? ({ GM_CLOSED: 'closed', GM_CHANGED: 'changed', GM_REFUSED: 'refused', GM_WAITING: 'waiting' })[String(r.out).trim()] || 'unverified' : 'unverified';
  }

  async function start(dir, requested, power, onProgress = () => {}) {
    if (busy || session) return { ok: false, reason: 'busy' };
    const ids = [...new Set((Array.isArray(requested) ? requested : []).filter(Number.isSafeInteger))];
    if (!ids.length && !power) return { ok: false, reason: 'noSelection' };
    busy = true; session = { closed: [], power: null };
    const targets = snapshot; snapshot = new Map();
    const items = []; let powerStatus = 'notRequested';
    try {
      for (const id of ids) {
        const p = targets.get(id);
        if (!p) { items.push({ name: `#${id}`, state: 'changed' }); continue; }
        const name = String(p.title || p.name).slice(0, 80);
        onProgress({ text: name, pct: items.length / ids.length });
        const state = await requestClose(p);
        if (state === 'closed') session.closed.push({ name, path: p.path });
        items.push({ name, state });
      }
      if (power) {
        const before = await activeScheme();
        if (!before || !guid.test(before)) powerStatus = 'notRead';
        else if (before === high) powerStatus = 'already';
        else {
          const backup = { id: 'game:power:' + randomUUID(), before };
          const saved = await orNull(async () => { await save(dir, backup.id, [{ type: 'power', prev: before, expected: high }]); return true; });
          if (!saved) powerStatus = 'backupFailed';
          else {
            session.power = backup;
            await setActive(high);
            const now = await activeScheme();
            if (now === high) powerStatus = 'applied';
            else if (now == null) powerStatus = 'unverified';
            else { powerStatus = 'notApplied'; session.power = null; await orNull(() => forget(dir, backup.id)); }
          }
        }
      }
      const closed = session.closed.length;
      if (!closed && !session.power) session = null;
      last = { phase: 'start', ok: closed === ids.length && ['notRequested', 'already', 'applied'].includes(powerStatus), closed, asked: ids.length, items, powerStatus };
      return last;
    } finally { if (session && !session.closed.length && !session.power) session = null; busy = false; }
  }

  async function stop(dir) {
    if (busy || !session) return { ok: false, reason: busy ? 'busy' : 'none' };
    busy = true;
    const items = [];
    let powerStatus = 'notRequested';
    try {
      if (session.power) {
        const { before, id } = session.power;
        const current = await activeScheme();
        if (current === before) powerStatus = 'alreadyRestored';
        else if (!current) powerStatus = 'restoreUnverified';
        else if (current !== high) powerStatus = 'changedElsewhere';
        else { await setActive(before); powerStatus = (await activeScheme()) === before ? 'restored' : 'restoreUnverified'; }
        if (powerStatus !== 'restoreUnverified') { await orNull(() => forget(dir, id)); session.power = null; }
      }
      const failed = [];
      for (const p of session.closed) {
        const launched = await orNull(() => open(p.path));
        if (!launched) failed.push(p);
        items.push({ name: p.name, state: launched ? 'launched' : 'launchFailed' });
      }
      session.closed = failed;
      if (!failed.length && !session.power) session = null;
      last = { phase: 'stop', ok: !session, launched: items.length - failed.length, asked: items.length, items, powerStatus };
      return last;
    } finally { busy = false; }
  }
  return { list, start, stop };
}
module.exports = { createGame, game: createGame() };
