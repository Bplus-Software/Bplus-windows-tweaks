'use strict';
const { execFile, spawn } = require('child_process');
const { StringDecoder } = require('node:string_decoder');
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
    let p; try { p = spawn(file, args, { windowsHide: true }); } catch (e) { return resolve({ ok: false, code: e.code || 'ERR', err: e.message }); }
    let timedOut = false, failure;
    // stdout and stderr are independent streams. Neither a partial line nor a split UTF-8 character can be completed by the other stream.
    const bind = (stream, channel) => {
      const decoder = new StringDecoder('utf8'); let rest = '';
      const line = (text) => { if (text.trim()) onText(text.trim(), channel); };
      stream.on('data', (d) => {
        const parts = (rest + decoder.write(d)).split(/[\r\n]+/);
        rest = parts.pop().slice(-16384);
        parts.forEach(line);
      });
      return () => line(rest + decoder.end());
    };
    const flushOut = bind(p.stdout, 'stdout'), flushErr = bind(p.stderr, 'stderr');
    const timer = opt.timeout && setTimeout(() => { timedOut = true; try { p.kill(); } catch (_) {} }, opt.timeout);
    p.once('error', (e) => { failure = e; });
    p.once('close', (c) => {
      clearTimeout(timer);
      flushOut(); flushErr();
      resolve({ ok: !timedOut && !failure && c === 0, code: timedOut ? 'TIMEOUT' : failure ? failure.code || 'ERR' : c, err: failure?.message });
    });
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
