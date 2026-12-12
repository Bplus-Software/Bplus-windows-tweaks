'use strict';
const { execFile, spawn } = require('child_process');
const isWin = process.platform === 'win32';

function run(file, args, opt = {}) {
  return new Promise((resolve) => {
    if (!isWin && !opt.force) return resolve({ ok: false, code: 'NOTWIN', out: '', err: 'Not Windows' });
    execFile(file, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: opt.timeout || 120000, encoding: 'utf8' },
      (err, stdout, stderr) => resolve({ ok: !err, code: err ? err.code : 0, out: stdout || '', err: stderr || (err && err.message) || '' }));
  });
}
// Run a program and report every output line as it arrives (progress shown live in the app).
function stream(file, args, onText, opt = {}) {
  return new Promise((resolve) => {
    if (!isWin && !opt.force) return resolve({ ok: false, code: 'NOTWIN' });
    let p; try { p = spawn(file, args, { windowsHide: true }); } catch (e) { return resolve({ ok: false, code: e.code || 'ERR' }); }
    let buf = '';
    const feed = (d) => { buf += d.toString('utf8'); const parts = buf.split(/[\r\n]+/); buf = parts.pop(); for (const l of parts) if (l.trim()) onText(l.trim()); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', (e) => resolve({ ok: false, code: e.code || 'ERR' }));
    p.on('close', (c) => { if (buf.trim()) onText(buf.trim()); resolve({ ok: c === 0, code: c }); });
    if (opt.timeout) setTimeout(() => { try { p.kill(); } catch (e) {} }, opt.timeout);
  });
}
const ps = (script, opt) => run('powershell.exe', ['-NoProfile', '-NonInteractive', ...(opt && opt.sta ? ['-STA'] : []), '-ExecutionPolicy', 'Bypass', '-Command', script], opt);

async function psJson(script, opt) {
  // The script is wrapped in & { } because a foreach/if statement cannot be piped in Windows PowerShell ("An empty pipe element is not allowed"): this made every check that ends in a foreach return nothing (sound, printer, Bluetooth, signatures).
  const r = await ps('& { ' + script + '\n} | ConvertTo-Json -Compress -Depth 4', opt);
  if (!r.ok || !r.out.trim()) return null;
  try { return JSON.parse(r.out); } catch (e) { return null; }
}

// ---- registry helpers (reg.exe, no shell, no string building of commands) ----
async function regQuery(key) {
  const r = await run('reg.exe', ['query', key]);
  if (!r.ok) return null;
  const values = {};
  for (const line of r.out.split(/\r?\n/)) {
    const m = line.match(/^\s{4}(.+?)\s{4}(REG_[A-Z_]+)\s{0,4}(.*)$/);
    if (m) values[m[1]] = { type: m[2], data: m[3] };
  }
  return values;
}
async function regGet(key, name) {
  const r = await run('reg.exe', ['query', key, '/v', name]);
  if (!r.ok) return null;
  for (const line of r.out.split(/\r?\n/)) {
    const m = line.match(/^\s{4}(.+?)\s{4}(REG_[A-Z_]+)\s{0,4}(.*)$/);
    if (m && m[1].toLowerCase() === name.toLowerCase()) return { type: m[2], data: m[3] };
  }
  return null;
}
async function regSet(key, name, type, data) {
  const r = await run('reg.exe', ['add', key, '/v', name, '/t', type, '/d', String(data), '/f']);
  return r.ok;
}
async function regDelete(key, name) {
  const r = await run('reg.exe', ['delete', key, '/v', name, '/f']);
  return r.ok;
}
function dwordToInt(s) { return parseInt(String(s), 16); }
function toRegData(type, data) { return type === 'REG_DWORD' ? String(dwordToInt(data)) : data; }

async function isAdmin() {
  if (!isWin) return false;
  const r = await run('net.exe', ['session']);
  return r.ok;
}

module.exports = { isWin, run, stream, ps, psJson, regQuery, regGet, regSet, regDelete, dwordToInt, toRegData, isAdmin };
