'use strict';
// One shared way to change a Windows service: used by the Services page, the "common problems" fixes and the optimizer undo.
// Rules (learned from a real bug: "Enable" only set Manual and never started the service, and a failed restart left the service off):
//  - every change is read back from Windows before it is called done;
//  - the real error code and text of the failing command are returned, never a guess;
//  - start waits and retries; a restart ALWAYS tries to start again at the end, even when a step before it failed;
//  - only fixed program names and a validated service name are used (no text from the screen goes into a command).
const win = require('./win');

const NAME = /^[A-Za-z0-9_.\-]{1,80}$/;
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
const base = (c) => ({ run: (c && c.run) || win.run, psJson: (c && c.psJson) || win.psJson, sleep: (c && c.sleep) || sleepReal, fast: !!(c && c.fast) });
const TYPES = ['auto', 'delayed-auto', 'demand', 'disabled'];

// What Windows ships by default, used when no earlier setting was saved.
const DEFAULT_TYPE = { Spooler: 'auto', WSearch: 'delayed-auto', DoSvc: 'delayed-auto', SysMain: 'auto', WerSvc: 'demand', PcaSvc: 'demand', bthserv: 'demand', BthAvctpSvc: 'demand', WbioSrvc: 'demand', SSDPSRV: 'demand', upnphost: 'demand', stisvc: 'auto', Audiosrv: 'auto', AudioEndpointBuilder: 'auto', wuauserv: 'demand', bits: 'demand' };
const START_ON_ENABLE = new Set(['Spooler', 'WSearch', 'SysMain', 'DoSvc', 'stisvc', 'Audiosrv', 'AudioEndpointBuilder']);

// The text of a failed command: sc.exe writes its error to stdout, PowerShell to stderr. Returns { code, text }.
function errText(r) {
  const all = String((r && r.out) || '') + '\n' + String((r && r.err) || '');
  const lines = all.replace(/\u0000/g, '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  // sc.exe prints "[SC] StartService FAILED 1053:" and puts the real sentence on the next line
  let k = lines.findIndex((l) => /FAILED\s+\d+:?\s*$/i.test(l)); let pick;
  if (k >= 0 && lines[k + 1]) pick = lines[k + 1];
  else pick = lines.find((l) => /FAILED|error|denied|cannot|not valid/i.test(l)) || lines[0] || '';
  const m = /FAILED\s+(\d+)/i.exec(all) || /error(?: code)?[: ]+(\d{1,5})/i.exec(all);
  const code = m ? +m[1] : (r && typeof r.code === 'number' ? r.code : null);
  return { code, text: pick.slice(0, 220) };
}

// Current state of a service, read from Windows: { exists, type, state }.
async function info(name, ctx) {
  const c = base(ctx);
  if (!NAME.test(name)) return { exists: false, type: null, state: null };
  const r = await c.psJson(`$s=Get-Service -Name '${name}' -ErrorAction SilentlyContinue; if($s){ $d=0; try{ $d=[int](Get-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\${name}' -Name DelayedAutostart -ErrorAction Stop).DelayedAutostart }catch{}; [pscustomobject]@{ st=[string]$s.Status; sm=[string]$s.StartType; d=$d } }`, { timeout: 30000 });
  if (!r || !r.st) return { exists: false, type: null, state: null };
  const sm = String(r.sm);
  const type = sm === 'Disabled' ? 'disabled' : sm === 'Manual' ? 'demand' : sm === 'Automatic' ? (+r.d ? 'delayed-auto' : 'auto') : sm.toLowerCase();
  return { exists: true, type, state: String(r.st) };
}

async function setStartup(name, type, ctx) {
  const c = base(ctx);
  if (!NAME.test(name) || !TYPES.includes(type)) return { ok: false, code: null, err: 'bad name or type' };
  const r = await c.run('sc.exe', ['config', name, 'start=', type], { timeout: 30000 });
  const i = await info(name, ctx);
  const ok = i.exists && (i.type === type || (type === 'auto' && i.type === 'delayed-auto'));
  if (ok) return { ok: true, type: i.type };
  const e = errText(r);
  return { ok: false, type: i.type, code: e.code, err: e.text || 'the startup type did not change' };
}

// Start and wait until Windows reports Running. Up to 3 tries; a disabled service or missing rights cannot be fixed by retrying.
async function start(name, ctx, o = {}) {
  const c = base(ctx); const tries = o.tries || 3; let last = { code: null, text: '' };
  for (let t = 1; t <= tries; t++) {
    const before = await info(name, ctx);
    if (!before.exists) return { ok: false, code: null, err: 'service not found', state: null };
    if (before.state === 'Running') return { ok: true, state: 'Running' };
    const r = await c.run('sc.exe', ['start', name], { timeout: 60000 });
    const e = errText(r);
    if (!r.ok) last = e;
    for (let k = 0; k < (o.polls || 20); k++) { const i = await info(name, ctx); if (i.state === 'Running') return { ok: true, state: 'Running' }; if (i.state === 'Stopped' && !r.ok && k > 1) break; await c.sleep(c.fast ? 0 : 500); }
    if (last.code === 1058 || last.code === 5) break; // disabled / access denied: retry will not help
    if (t < tries) await c.sleep(c.fast ? 0 : 2000);
  }
  const i = await info(name, ctx);
  return { ok: false, state: i.state, code: last.code, err: last.text || 'the service did not reach Running' };
}

// Stop and wait until Windows reports Stopped (the old code started again at once, before the stop was finished).
async function stop(name, ctx, o = {}) {
  const c = base(ctx); const i0 = await info(name, ctx);
  if (!i0.exists) return { ok: false, code: null, err: 'service not found' };
  if (i0.state === 'Stopped') return { ok: true };
  const r = await c.run('sc.exe', ['stop', name], { timeout: 60000 }); const e = errText(r);
  const polls = o.polls || 30;
  for (let k = 0; k < polls; k++) { const i = await info(name, ctx); if (i.state === 'Stopped') return { ok: true }; await c.sleep(c.fast ? 0 : 500); }
  const i = await info(name, ctx);
  return { ok: false, state: i.state, code: e.code, err: e.text || 'the service did not stop in time' };
}

const det = (r) => (r.ok ? '' : ((r.code != null ? '#' + r.code + ' ' : '') + (r.err || '')).trim());

// Restart one or more services (names in START order; they are stopped in reverse order). `between(stopsOk, steps)` can do work while they are stopped.
// The services are started again in every case. Returns the list of steps, each with its own result.
async function restartSteps(names, ctx, o = {}) {
  const steps = [];
  for (const n of names) {
    const i = await info(n, ctx);
    if (!i.exists) { steps.push({ k: 'svcMissing', ok: false, p: { n } }); continue; }
    if (i.type === 'disabled') { const t = (o.enable && o.enable[n]) || DEFAULT_TYPE[n] || 'demand'; const r = await setStartup(n, t, ctx); steps.push({ k: 'svcAuto', ok: r.ok, p: { n, t }, detail: det(r) }); }
  }
  let stopsOk = true;
  for (const n of names.slice().reverse()) { const r = await stop(n, ctx); if (!r.ok) stopsOk = false; steps.push({ k: 'svcStop', ok: r.ok, p: { n }, detail: det(r) }); }
  if (o.between) { try { await o.between(stopsOk, steps); } catch (e) { steps.push({ k: 'error', ok: false, detail: String(e && e.message || e).slice(0, 200) }); } }
  for (const n of names) { const r = await start(n, ctx); steps.push({ k: 'svcStart', ok: r.ok, p: { n }, detail: det(r) }); }
  return steps;
}

// Turn a service off (the page shows a warning first). Returns { ok, steps, prev, type, state }.
async function disable(name, ctx) {
  const i = await info(name, ctx); const steps = [];
  if (!i.exists) return { ok: false, steps: [{ k: 'svcMissing', ok: false, p: { n: name } }] };
  const s = await stop(name, ctx); steps.push({ k: 'svcStop', ok: s.ok, p: { n: name }, detail: det(s) });
  let t;
  if (s.ok) {
    t = await setStartup(name, 'disabled', ctx);
    steps.push({ k: 'svcOff', ok: t.ok, p: { n: name }, detail: det(t) });
  } else steps.push({ k: 'svcConfigSkipped', ok: false, p: { n: name } });
  let after = await info(name, ctx);
  if (s.ok && t.ok && after.type === 'disabled' && after.state === 'Stopped') return { ok: true, prev: i.type, steps, type: after.type, state: after.state };
  if (t?.ok) steps.push({ k: 'svcOffUnverified', ok: false, p: { n: name } });
  // If we stopped a running service but did not complete the disable, restore its availability.
  if (s.ok && after.type === 'disabled' && i.type !== 'disabled' && TYPES.includes(i.type)) {
    const rollback = await setStartup(name, i.type, ctx);
    steps.push({ k: 'svcRollbackType', ok: rollback.ok, p: { n: name }, detail: det(rollback) });
    after = await info(name, ctx);
  }
  if (i.state === 'Running' && after.exists && after.type !== 'disabled' && after.state === 'Stopped') {
    const r = await start(name, ctx);
    steps.push({ k: 'svcStart', ok: r.ok, p: { n: name }, detail: det(r) });
    after = await info(name, ctx);
  }
  return { ok: false, prev: i.type, steps, type: after.type, state: after.state, code: t?.code ?? s.code };

}

// Turn a service on again: set the startup type FIRST (a disabled service cannot be started), then start it, then read the result.
async function enable(name, type, ctx, o = {}) {
  const steps = []; const want = TYPES.includes(type) && type !== 'disabled' ? type : (DEFAULT_TYPE[name] || 'demand');
  const t = await setStartup(name, want, ctx); steps.push({ k: 'svcAuto', ok: t.ok, p: { n: name, t: want }, detail: det(t) });
  let r = null;
  if (t.ok && (o.startNow || START_ON_ENABLE.has(name) || want === 'auto' || want === 'delayed-auto')) { r = await start(name, ctx); steps.push({ k: 'svcStart', ok: r.ok, p: { n: name }, detail: det(r) }); }
  const after = await info(name, ctx);
  return { ok: t.ok && (!r || r.ok), steps, type: after.type, state: after.state, code: !t.ok ? t.code : r && !r.ok ? r.code : null };
}

// Restore an earlier startup type (used by Restore & undo).
async function restore(name, prev, ctx) { return prev === 'disabled' ? disable(name, ctx) : enable(name, prev, ctx, { startNow: true }); }

module.exports = { NAME, DEFAULT_TYPE, START_ON_ENABLE, errText, det, info, setStartup, start, stop, restartSteps, disable, enable, restore };
