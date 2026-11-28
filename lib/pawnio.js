'use strict';
// Optional CPU temperature through PawnIO (signed, open-source kernel driver by namazso, https://pawnio.eu).
// Nothing here runs unless the user presses the button. The driver is installed from the official release, pinned by version and SHA-256,
// and the file must carry a valid Authenticode signature. Temperature code is read-only: it only issues read-MSR / read-SMN calls to the
// official IntelMSR / AMDFamily17 modules (LGPL-2.1, shipped in assets/pawnio). Read logic follows LibreHardwareMonitor (MPL-2.0).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const win = require('./win');

const PINNED = {
  version: '2.2.0',
  url: 'https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe',
  sha256: '1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032',
  size: 3410960
};
const UNKEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PawnIO';
const psq = (s) => String(s).replace(/'/g, "''");
const assetDir = () => path.join(__dirname, '..', 'assets', 'pawnio');

async function status() {
  if (!win.isWin) return { installed: false };
  const q = await win.regQuery(UNKEY);
  if (!q) return { installed: false };
  const v = q.DisplayVersion && q.DisplayVersion.data;
  return { installed: true, version: v || '', uninstall: (q.UninstallString && q.UninstallString.data) || '' };
}

async function download(onProgress = () => {}, fetchFn = fetch) {
  const file = path.join(os.tmpdir(), 'PawnIO_setup-' + PINNED.version + '.exe');
  const res = await fetchFn(PINNED.url, { headers: { 'User-Agent': 'Bplus-Windows-Tweaks' }, redirect: 'follow' });
  if (!res.ok) throw new Error('Download failed: ' + res.status);
  const total = +res.headers.get('content-length') || PINNED.size;
  const hash = crypto.createHash('sha256'); const out = fs.createWriteStream(file); let got = 0;
  for await (const chunk of res.body) { hash.update(chunk); got += chunk.length; if (!out.write(chunk)) await new Promise((r) => out.once('drain', r)); onProgress(total ? got / total : 0); }
  await new Promise((r) => out.end(r));
  if (hash.digest('hex') !== PINNED.sha256) { fs.unlinkSync(file); throw new Error('Checksum mismatch, file removed'); }
  return file;
}

async function signedOk(file) {
  const r = await win.ps(`(Get-AuthenticodeSignature -LiteralPath '${psq(file)}').Status`, { timeout: 30000 });
  return r.ok && r.out.trim() === 'Valid';
}

// Windows asks for administrator permission itself (UAC). Exit code 3010 means a restart is needed.
async function install(onProgress = () => {}) {
  if (!win.isWin) return { ok: false, msg: 'Windows only' };
  const cur = await status();
  if (cur.installed) return { ok: true, already: true };
  let file;
  try { file = await download(onProgress); } catch (e) { return { ok: false, msg: String(e.message || e) }; }
  if (!(await signedOk(file))) { try { fs.unlinkSync(file); } catch (e) {} return { ok: false, msg: 'Signature check failed' }; }
  const r = await win.ps(`$p=Start-Process -FilePath '${psq(file)}' -ArgumentList '-install','-silent' -Verb RunAs -Wait -PassThru -ErrorAction Stop; $p.ExitCode`, { timeout: 300000 });
  try { fs.unlinkSync(file); } catch (e) {}
  const code = parseInt(String(r.out || '').trim().split(/\s+/).pop(), 10);
  const now = await status();
  if (now.installed) return { ok: true, reboot: code === 3010 };
  return { ok: false, msg: r.ok ? 'Installation did not complete' : 'Cancelled or needs administrator' };
}

async function remove() {
  const cur = await status();
  if (!cur.installed) return { ok: true };
  const m = cur.uninstall.match(/^\s*"([^"]+)"|^\s*(\S+)/); const exe = m && (m[1] || m[2]);
  if (!exe) return { ok: false, msg: 'Uninstaller not found' };
  await win.ps(`Start-Process -FilePath '${psq(exe)}' -ArgumentList '-uninstall','-silent' -Verb RunAs -Wait -ErrorAction SilentlyContinue`, { timeout: 300000 });
  const now = await status();
  return now.installed ? { ok: false, msg: 'Uninstaller not found' } : { ok: true };
}

const PIO_CS = String.raw`Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class PIO {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr sa, uint d, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool DeviceIoControl(IntPtr h, uint c, byte[] i, uint il, byte[] o, uint ol, out uint r, IntPtr ov);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static IntPtr H = (IntPtr)(-1);
  public static int Open(byte[] bin) {
    H = CreateFileW(@"\\?\GLOBALROOT\Device\PawnIO", 3, 3, IntPtr.Zero, 3, 0x80, IntPtr.Zero);
    if (H == (IntPtr)(-1)) return Marshal.GetLastWin32Error();
    uint r; if (!DeviceIoControl(H, 0xA1B22084u, bin, (uint)bin.Length, null, 0, out r, IntPtr.Zero)) { int e = Marshal.GetLastWin32Error(); CloseHandle(H); H = (IntPtr)(-1); return 100000 + e; }
    return 0;
  }
  public static bool Read(string fn, long arg, out long val) {
    val = 0; byte[] i = new byte[40]; byte[] n = Encoding.ASCII.GetBytes(fn); Array.Copy(n, i, n.Length); Array.Copy(BitConverter.GetBytes(arg), 0, i, 32, 8);
    byte[] o = new byte[8]; uint r;
    if (!DeviceIoControl(H, 0xA1B22104u, i, 40, o, 8, out r, IntPtr.Zero) || r < 8) return false;
    val = BitConverter.ToInt64(o, 0); return true;
  }
  public static void Close() { if (H != (IntPtr)(-1)) { CloseHandle(H); H = (IntPtr)(-1); } }
}
'@
`;
const GET_TEMP = String.raw`function Get-PioTemp {
  $t=$null; $v=[long]0
  if($env:BPLUS_PIO_VENDOR -eq 'intel'){
    $tj=100; if([PIO]::Read('ioctl_read_msr',0x1A2,[ref]$v)){ $x=[int](($v -shr 16) -band 0xFF); if($x -ge 60 -and $x -le 125){ $tj=$x } }
    foreach($m in 0x1B1,0x19C){ if([PIO]::Read('ioctl_read_msr',$m,[ref]$v)){ if(($v -band 0x80000000L) -ne 0){ $d=[int](($v -shr 16) -band 0x7F); $t=$tj-$d; break } } }
  } else {
    if([PIO]::Read('ioctl_read_smn',0x59800,[ref]$v)){ $raw=[uint32]($v -band 0xFFFFFFFFL); $c=([double]($raw -shr 21))*0.125; if((($raw -band 0x80000) -ne 0) -or (($raw -band 0x30000) -eq 0x30000)){ $c=$c-49 }; $t=$c }
  }
  if($t -ne $null -and $t -gt 0 -and $t -lt 125){ @{ok=$true;c=[math]::Round([double]$t,1)} } else { @{ok=$false;err='unsupported'} }
}
`;
// one-shot read
const READER = String.raw`$ErrorActionPreference='Stop'
` + PIO_CS + GET_TEMP + String.raw`& {
$bin=[System.IO.File]::ReadAllBytes($env:BPLUS_PIO_MODULE)
$o=[PIO]::Open($bin)
if($o -eq 5){ @{ok=$false;err='access'} } elseif($o -ne 0){ @{ok=$false;err='device';code=$o} } else {
  try { Get-PioTemp } finally { [PIO]::Close() }
}
}`;
// long-running reader: compiles and opens the driver once, then answers one line per read request (read-only)
const SESSION = String.raw`$ErrorActionPreference='Stop'
` + PIO_CS + GET_TEMP + String.raw`$bin=[System.IO.File]::ReadAllBytes($env:BPLUS_PIO_MODULE)
$o=[PIO]::Open($bin)
if($o -eq 5){ [Console]::Out.WriteLine('{"ok":false,"err":"access"}'); exit }
if($o -ne 0){ [Console]::Out.WriteLine('{"ok":false,"err":"device"}'); exit }
[Console]::Out.WriteLine('{"ready":true}')
try {
  while($true){ $l=[Console]::In.ReadLine(); if($l -eq $null -or $l -eq 'quit'){ break }; $r=Get-PioTemp; [Console]::Out.WriteLine(($r | ConvertTo-Json -Compress)) }
} finally { [PIO]::Close() }
`;

function cpuVendor() { const m = (os.cpus()[0] || {}).model || ''; return /intel/i.test(m) ? 'intel' : /amd|ryzen/i.test(m) ? 'amd' : ''; }
function moduleFile(vendor) {
  const mod = path.join(assetDir(), vendor === 'intel' ? 'IntelMSR.bin' : 'AMDFamily17.bin');
  // the app is packed in an archive that PowerShell cannot open, so copy the small module file to the temp folder first
  const tmp = path.join(os.tmpdir(), 'bplus-pio-' + path.basename(mod));
  fs.writeFileSync(tmp, fs.readFileSync(mod)); return tmp;
}

// Session: one PowerShell process kept for a few seconds between reads, so the 5 s refresh does not compile code each time.
let sess = null; let idleTimer = null; let sessionText = SESSION;
function stopSession() {
  clearTimeout(idleTimer); idleTimer = null;
  const s = sess; sess = null;
  if (s) { try { s.proc.stdin.write('quit\n'); } catch (e) {} setTimeout(() => { try { s.proc.kill(); } catch (e) {} }, 1500); try { fs.unlinkSync(s.script); } catch (e) {} }
}
function startSession() {
  return new Promise((resolve) => {
    const vendor = cpuVendor(); if (!vendor) return resolve(null);
    let env, script;
    try { script = path.join(os.tmpdir(), "bplus-pio-session.ps1"); fs.writeFileSync(script, sessionText); env = { ...process.env, BPLUS_PIO_MODULE: moduleFile(vendor), BPLUS_PIO_VENDOR: vendor }; } catch (e) { if (process.env.BPLUS_DEBUG) console.error(e); return resolve(null); }
    const proc = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, env });
    const s = { proc, script, buf: '', waiters: [], dead: false };
    const push = (line) => { const w = s.waiters.shift(); if (w) { clearTimeout(w.t); w.res(line); } };
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => { s.buf += d; let i; while ((i = s.buf.indexOf('\n')) >= 0) { const l = s.buf.slice(0, i).trim(); s.buf = s.buf.slice(i + 1); if (l) push(l); } });
    const die = () => { s.dead = true; while (s.waiters.length) push(null); if (sess === s) sess = null; };
    proc.on('exit', die); proc.on('error', die);
    s.ask = (line, ms) => new Promise((res) => { if (s.dead) return res(null); const w = { res, t: setTimeout(() => { s.waiters = s.waiters.filter((x) => x !== w); res(null); }, ms) }; s.waiters.push(w); if (line) { try { s.proc.stdin.write(line + '\n'); } catch (e) { res(null); } } });
    s.ask(null, 25000).then((l) => { let j = null; try { j = JSON.parse(l); } catch (e) {} if (j && j.ready) { sess = s; resolve(s); } else { try { proc.kill(); } catch (e) {} resolve({ failed: j || { ok: false, err: 'device' } }); } });
  });
}
// Fast repeated read for the live refresh. Returns { ok, c } or { ok:false, err }.
async function readLive() {
  if (!win.isWin) return { ok: false, err: 'cpu' };
  let s = sess;
  if (!s) { s = await startSession(); if (!s) return { ok: false, err: 'cpu' }; if (s.failed) return s.failed; }
  clearTimeout(idleTimer); idleTimer = setTimeout(stopSession, 20000);
  const l = await s.ask('read', 8000);
  let j = null; try { j = JSON.parse(l); } catch (e) {}
  if (!j) { stopSession(); return { ok: false, err: 'device' }; }
  return j;
}

// Returns { ok, c } or { ok:false, err:'access'|'device'|'unsupported'|'cpu' }. Read-only.
async function readTemp() {
  if (!win.isWin) return { ok: false, err: 'cpu' };
  const vendor = cpuVendor(); if (!vendor) return { ok: false, err: 'cpu' };
  let tmp; try { tmp = moduleFile(vendor); } catch (e) { return { ok: false, err: 'device' }; }
  const prev = { m: process.env.BPLUS_PIO_MODULE, v: process.env.BPLUS_PIO_VENDOR };
  process.env.BPLUS_PIO_MODULE = tmp; process.env.BPLUS_PIO_VENDOR = vendor;
  try { const r = await win.psJson(READER, { timeout: 15000 }); return r || { ok: false, err: 'device' }; }
  finally { prev.m === undefined ? delete process.env.BPLUS_PIO_MODULE : (process.env.BPLUS_PIO_MODULE = prev.m); prev.v === undefined ? delete process.env.BPLUS_PIO_VENDOR : (process.env.BPLUS_PIO_VENDOR = prev.v); try { fs.unlinkSync(tmp); } catch (e) {} }
}

module.exports = { PINNED, status, install, remove, readTemp, readLive, stopSession, download, signedOk, READER, SESSION, _test: { setSession: (t) => { sessionText = t; } } };
