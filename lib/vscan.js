'use strict';
// Our own scan for one file or folder (right-click "Scan for viruses"). Local only, nothing is uploaded, nothing is deleted.
// It looks for SIGNS (disguised names, odd program files, risky script lines, unsigned or changed files, startup use). It has NO signature
// database, so it cannot recognise new or unknown malware, and a result with no signs never means "safe". Findings are levels (strong / medium / light)
// with plain reasons; the user decides what to quarantine (restorable).
const fs = require('fs');
const path = require('path');
const win = require('./win');

const W = path.win32;
const low = (s) => String(s || '').toLowerCase();
const extOf = (p) => { const m = /\.([^.\\/]+)$/.exec(String(p)); return m ? m[1].toLowerCase() : ''; };
const PE_EXT = new Set(['exe', 'dll', 'scr', 'sys', 'ocx', 'cpl', 'com', 'pif']);
const SCRIPT_EXT = new Set(['bat', 'cmd', 'ps1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'hta']);
const RUNNABLE_EXT = new Set([...PE_EXT, ...SCRIPT_EXT, 'msi', 'lnk', 'jar', 'reg']);
const DOC_EXT = 'pdf|docx?|xlsx?|pptx?|txt|rtf|jpe?g|png|gif|bmp|mp3|mp4|avi|mkv|zip|rar|7z|iso';
const DOUBLE_RE = new RegExp('\\.(' + DOC_EXT + ')\\s*\\.(exe|scr|bat|cmd|com|pif|js|jse|vbs|vbe|ps1|msi|lnk|hta|wsf)$', 'i');
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
// Known test string (EICAR) used only as a self-test of this window. Built from pieces so this source file is not itself flagged.
const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-', 'ANTIVIRUS-TEST-FILE!$H+H*'].join('');

// Weights: strong sign = 3, medium sign = 2, small hint = under 1. A file is reported when the total is at least 1.
// Level: strong when any sign is 3 or the total is 5+, medium when any sign is 2 or the total is 3+, otherwise light.
const WT = { eicar: 3, doubleExt: 3, bidi: 3, disguised: 3, sigBroken: 3, scriptStrong: 3, injectApis: 1.5, keylog: 1.5, scriptMed: 1.5, scriptLight: 1, packedName: 0.75, highEntropy: 0.5, rwx: 0.25, oddTime: 0.25, noResources: 0.25, unsigned: 0.5, location: 0.25, persist: 1, badSig: 1 };

function riskyLocation(p, env = process.env) {
  const x = low(p).replace(/\//g, '\\');
  const prof = low(env.USERPROFILE || '');
  const dirs = ['\\appdata\\local\\temp\\', '\\windows\\temp\\', '\\users\\public\\', '\\programdata\\', '\\$recycle.bin\\'];
  if (dirs.some((d) => x.includes(d))) return true;
  if (prof && (x.startsWith(prof + '\\downloads\\') || x.startsWith(prof + '\\appdata\\roaming\\') || x.startsWith(prof + '\\desktop\\'))) return true;
  return /\\downloads\\/.test(x);
}

// Name checks (no file reading).
function nameFlags(p) {
  const f = []; const base = W.basename(String(p));
  if (BIDI.test(base)) f.push({ id: 'bidi' });
  if (DOUBLE_RE.test(base)) f.push({ id: 'doubleExt', p: { ext: extOf(base) } });
  return f;
}

function entropy(buf) {
  if (!buf || !buf.length) return 0;
  const c = new Array(256).fill(0); for (let i = 0; i < buf.length; i++) c[buf[i]]++;
  let e = 0; for (const n of c) if (n) { const p = n / buf.length; e -= p * Math.log2(p); }
  return e;
}

// Reads the program header only (no running, no loading). Returns null when the bytes are not a Windows program file.
function parsePE(fd, size) {
  const h = Buffer.alloc(4096); const n = fs.readSync(fd, h, 0, 4096, 0);
  if (n < 64 || h[0] !== 0x4d || h[1] !== 0x5a) return null;
  const pe = h.readUInt32LE(0x3c); if (pe < 64 || pe + 24 > size) return { bad: true };
  const hb = pe + 4096 > n ? (() => { const b = Buffer.alloc(2048); fs.readSync(fd, b, 0, 2048, pe); return { b, off: 0 }; })() : { b: h, off: pe };
  const b = hb.b, o = hb.off;
  if (b.readUInt32LE(o) !== 0x4550) return { bad: true };
  const nsec = b.readUInt16LE(o + 6), stamp = b.readUInt32LE(o + 8), opt = b.readUInt16LE(o + 20);
  const out = { bad: false, nsec, stamp, sections: [], resources: null };
  if (nsec < 1 || nsec > 96) return { ...out, bad: true };
  const magic = b.readUInt16LE(o + 24); const ddOff = o + 24 + (magic === 0x20b ? 112 : 96);
  try { if (ddOff + 8 * 3 <= b.length) out.resources = b.readUInt32LE(ddOff + 8 * 2 + 4) > 0; } catch (e) {} // data directory 2 = resource table
  const tab = Buffer.alloc(nsec * 40); fs.readSync(fd, tab, 0, tab.length, pe + 24 + opt);
  for (let i = 0; i < nsec; i++) {
    const s = tab.subarray(i * 40, i * 40 + 40); const name = s.subarray(0, 8).toString('latin1').replace(/\0+$/, '');
    const raw = s.readUInt32LE(16), ptr = s.readUInt32LE(20), ch = s.readUInt32LE(36);
    let ent = 0; // debug sections (Go, MinGW) are compressed on purpose, so they are not measured
    if (raw >= 32768 && ptr > 0 && ptr < size && !/^(\/|\.debug|\.zdebug)/i.test(name)) { const len = Math.min(raw, 262144, size - ptr); const d = Buffer.alloc(len); fs.readSync(fd, d, 0, len, ptr); ent = entropy(d); }
    out.sections.push({ name, raw, ent, rwx: !!((ch & 0x20000000) && (ch & 0x80000000)) });
  }
  return out;
}
const PACK_NAMES = /^(upx[0-9!]|\.?aspack|\.adata|\.petite|\.themida|\.vmp[0-9]|\.mpress|\.nsp[0-9]|\.enigma|\.winlice|pec[0-9]|\.perplex)/i;
function peFlags(pe) {
  const f = [];
  if (!pe || pe.bad) return f;
  const packed = pe.sections.filter((s) => PACK_NAMES.test(s.name));
  if (packed.length) f.push({ id: 'packedName', p: { name: packed[0].name } });
  else if (pe.sections.some((s) => s.ent >= 7.3)) f.push({ id: 'highEntropy' });
  if (pe.sections.some((s) => s.rwx)) f.push({ id: 'rwx' });
  const now = Date.now() / 1000;
  if (pe.stamp === 0 || pe.stamp > now + 86400 || (pe.stamp > 0 && pe.stamp < 788918400)) f.push({ id: 'oddTime' });
  if (pe.resources === false) f.push({ id: 'noResources' });
  return f;
}
const INJECT = ['VirtualAllocEx', 'WriteProcessMemory', 'CreateRemoteThread', 'NtUnmapViewOfSection', 'QueueUserAPC', 'SetThreadContext', 'NtWriteVirtualMemory'];
const KEYLOG = ['GetAsyncKeyState', 'SetWindowsHookEx', 'GetKeyboardState', 'GetClipboardData'];
function apiFlags(text) {
  const f = []; const hit = (l) => l.filter((a) => text.includes(a));
  const i = hit(INJECT); if (i.length >= 3) f.push({ id: 'injectApis', p: { n: i.length } });
  const k = hit(KEYLOG); if (k.length >= 3) f.push({ id: 'keylog', p: { n: k.length } });
  return f;
}

// Script text checks. The "strong" ones are things normal scripts almost never do.
const S_STRONG = [/vssadmin(\.exe)?\s+delete\s+shadows/i, /bcdedit[^\n]*recoveryenabled\s+no/i, /wbadmin\s+delete\s+(catalog|backup)/i, /Set-MpPreference[^\n]*-DisableRealtimeMonitoring\s+\$?true/i, /cipher\s+\/w/i];
const S_NET = /(DownloadString|DownloadFile|Invoke-WebRequest|\biwr\b|Net\.WebClient|bitsadmin[^\n]*\/transfer|certutil[^\n]*-urlcache|Start-BitsTransfer|curl\s+-?\w*\s*https?:)/i;
const S_RUN = /(\biex\b|Invoke-Expression|Start-Process|WScript\.Shell|\.Run\s*\(|rundll32|mshta|regsvr32[^\n]*\/i:http)/i;
const S_ENC = /(-enc(odedcommand)?\s+[A-Za-z0-9+\/=]{20,}|FromBase64String|\[Convert\]::FromBase64)/i;
const S_HID = /(-w(indowstyle)?\s+hidden|-nop\b|-noprofile[^\n]*-ep\s+bypass|WindowStyle\s*=\s*Hidden)/i;
const S_PERSIST = /(reg(\.exe)?\s+add[^\n]*\\CurrentVersion\\Run|schtasks(\.exe)?\s+\/create|\\Start Menu\\Programs\\Startup)/i;
function scriptFlags(text) {
  const f = [];
  for (const re of S_STRONG) if (re.test(text)) { f.push({ id: 'scriptStrong', p: { what: re.source.slice(0, 20) } }); break; }
  const net = S_NET.test(text), run = S_RUN.test(text), enc = S_ENC.test(text), hid = S_HID.test(text), per = S_PERSIST.test(text);
  if (net && run) f.push({ id: 'scriptMed', p: { k: 'netRun' } });
  if (enc && (run || hid || net)) f.push({ id: 'scriptMed', p: { k: 'encoded' } });
  else if (enc) f.push({ id: 'scriptLight', p: { k: 'encoded' } });
  if (hid && !f.some((x) => x.p && x.p.k === 'encoded')) f.push({ id: 'scriptLight', p: { k: 'hidden' } });
  if (per) f.push({ id: 'persist', p: { k: 'selfAdd' } });
  return f;
}

// total -> level
function level(flags) {
  const sum = flags.reduce((a, x) => a + (WT[x.id] || 0), 0); const max = flags.reduce((a, x) => Math.max(a, WT[x.id] || 0), 0);
  if (sum < 1) return null;
  return max >= 3 || sum >= 5 ? 'strong' : max >= 1.5 || sum >= 3 ? 'medium' : 'light';
}

// ---- Windows-only helpers (read-only) ----
// Signature of program files: Valid / NotSigned / HashMismatch (signed, then changed) / other. Paths go in through a temp file, not through the command line.
async function signatures(files, tmpDir) {
  if (!win.isWin || !files.length) return null;
  const jf = path.join(tmpDir, 'bplus-scan-' + process.pid + '.json');
  try {
    fs.writeFileSync(jf, JSON.stringify(files));
    const j = jf.replace(/'/g, "''");
    const r = await win.psJson(`$ErrorActionPreference='SilentlyContinue'; $l=@(Get-Content -LiteralPath '${j}' -Raw | ConvertFrom-Json); foreach($p in $l){ $s=Get-AuthenticodeSignature -LiteralPath $p; [pscustomobject]@{p=[string]$p;s=[string]$s.Status} }`, { timeout: 120000 });
    if (r == null) return null;
    const out = {}; for (const x of (Array.isArray(r) ? r : [r])) out[low(x.p)] = x.s; return out;
  } catch (e) { return null; } finally { try { fs.unlinkSync(jf); } catch (e) {} }
}
// Programs started automatically: Run keys, Startup folders, scheduled tasks (just the program path of each).
async function persistenceSet() {
  if (!win.isWin) return null;
  const r = await win.psJson(`$ErrorActionPreference='SilentlyContinue'; $o=@(); foreach($k in 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'){ $p=Get-ItemProperty -Path $k; if($p){ foreach($n in $p.PSObject.Properties){ if($n.Name -notlike 'PS*'){ $o+=[string]$n.Value } } } }; foreach($d in [Environment]::GetFolderPath('Startup'),[Environment]::GetFolderPath('CommonStartup')){ foreach($f in @(Get-ChildItem -LiteralPath $d -File -Force)){ $o+=$f.FullName } }; foreach($t in @(Get-ScheduledTask)){ foreach($a in $t.Actions){ if($a.Execute){ $o+=([string]$a.Execute+' '+[string]$a.Arguments) } } }; $o | Where-Object { $_ }`, { timeout: 40000 });
  if (r == null) return null;
  return (Array.isArray(r) ? r : [r]).map((x) => low(String(x).replace(/%([^%]+)%/g, (m, v) => process.env[v] || m)));
}
function inPersistence(file, list) { const f = low(file); return list.some((c) => c.includes(f)); }

// ---- walking ----
function* walk(root, lim, state) {
  const stack = [root];
  while (stack.length) {
    const d = stack.pop(); let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { state.unreadable++; continue; }
    for (const e of ents) {
      if (state.stop) return;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) { state.skipped++; continue; }
      if (e.isDirectory()) { if (stack.length < 20000) stack.push(p); continue; }
      if (!e.isFile()) continue;
      if (state.seen >= lim.maxFiles) { state.more = true; return; }
      state.seen++; yield p;
    }
  }
}

let ctl = null;
function stop() { if (ctl) { ctl.stop = true; return true; } return false; }

// Main entry. opts: { maxFiles, tmpDir, onProgress, sigFn, persistFn, env }
async function scan(target, opts = {}) {
  const lim = { maxFiles: opts.maxFiles || 3000 }; const state = { stop: false, seen: 0, skipped: 0, unreadable: 0, more: false }; ctl = state;
  const onP = opts.onProgress || (() => {});
  try {
    let st; try { st = fs.statSync(target); } catch (e) { return { ok: false, reason: 'notFound' }; }
    const files = st.isDirectory() ? [...walk(target, lim, state)] : [target];
    const ran = ['names', 'location', 'content'], notRun = [];
    const cands = files.filter((f) => RUNNABLE_EXT.has(extOf(f)) || nameFlags(f).length);
    const sigTargets = files.filter((f) => PE_EXT.has(extOf(f)) || extOf(f) === 'msi').slice(0, 300);
    onP({ stage: 'signatures', done: 0, total: files.length });
    const sigs = sigTargets.length ? await (opts.sigFn || signatures)(sigTargets, opts.tmpDir || require('os').tmpdir()) : {};
    if (sigs === null) notRun.push('signature'); else ran.push('signature');
    const per = await (opts.persistFn || persistenceSet)();
    if (per === null) notRun.push('startup'); else ran.push('startup');
    if (state.stop) return { ok: false, reason: 'stopped' };
    const found = []; let done = 0;
    for (const f of files) {
      if (state.stop) return { ok: false, reason: 'stopped' };
      done++; if (done % 25 === 0 || done === files.length) { onP({ stage: 'files', done, total: files.length, cur: f }); await new Promise((r) => setImmediate(r)); }
      const e = extOf(f); const flags = [...nameFlags(f)];
      let fd = null, size = 0;
      try { size = fs.statSync(f).size; fd = fs.openSync(f, 'r'); } catch (err) { state.unreadable++; continue; }
      try {
        if (size > 0 && size <= 134217728) {
          const head = Buffer.alloc(Math.min(size, 4096)); fs.readSync(fd, head, 0, head.length, 0);
          const isMZ = head[0] === 0x4d && head[1] === 0x5a;
          if (size <= 2048 && head.toString('latin1').includes(EICAR)) flags.push({ id: 'eicar' });
          if (isMZ && !PE_EXT.has(e) && e !== '') flags.push({ id: 'disguised', p: { ext: e } });
          if (isMZ) {
            const pe = parsePE(fd, size);
            flags.push(...peFlags(pe));
            const text = Buffer.alloc(Math.min(size, 8388608)); fs.readSync(fd, text, 0, text.length, 0);
            flags.push(...apiFlags(text.toString('latin1')));
          } else if (SCRIPT_EXT.has(e) && size <= 2097152) {
            const text = Buffer.alloc(size); fs.readSync(fd, text, 0, size, 0);
            flags.push(...scriptFlags(text.toString('utf8')));
          }
        }
      } catch (err) { /* unreadable part: skip the content checks of this file */ } finally { try { fs.closeSync(fd); } catch (e2) {} }
      if (RUNNABLE_EXT.has(e) || flags.some((x) => x.id === 'disguised')) {
        if (riskyLocation(f, opts.env)) flags.push({ id: 'location' });
        const s = sigs && sigs[low(f)];
        if (s === 'HashMismatch') flags.push({ id: 'sigBroken' });
        else if (s === 'NotSigned') flags.push({ id: 'unsigned' });
        else if (s && s !== 'Valid') flags.push({ id: 'badSig', p: { s } });
        if (per && inPersistence(f, per)) flags.push({ id: 'persist', p: { k: 'startup' } });
      }
      const lv = level(flags);
      if (lv) found.push({ path: f, level: lv, flags });
    }
    const rank = { strong: 0, medium: 1, light: 2 };
    found.sort((a, b) => rank[a.level] - rank[b.level] || a.path.localeCompare(b.path));
    return { ok: true, checked: files.length, skipped: state.skipped, unreadable: state.unreadable, more: state.more, found, ran, notRun, hashList: false, signs: Object.assign({}, ...found.map((x) => ({ [x.level]: 1 }))) };
  } finally { ctl = null; }
}

module.exports = { scan, stop, nameFlags, peFlags, apiFlags, scriptFlags, level, parsePE, entropy, riskyLocation, signatures, persistenceSet, EICAR, WT };
