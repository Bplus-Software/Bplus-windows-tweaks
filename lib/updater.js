'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn, execFile } = require('child_process');

const REPO = 'Bplus-Software/Bplus-windows-tweaks';
const validSha = x => typeof x === 'string' && /^[a-f0-9]{64}$/i.test(x);
const checksumError = reason => Object.assign(new Error(reason === 'missing' ? 'Missing SHA-256' : 'Checksum mismatch or unreadable installer'), { code: 'checksum' });

function parseVer(v) {
  const m = String(v).replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' };
}
function cmp(a, b) {
  const x = parseVer(a), y = parseVer(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1;
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}

async function latest(current, includePre, fetchFn = fetch) {
  const res = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Bplus-Windows-Tweaks', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('GitHub answered ' + res.status);
  const rels = (await res.json()).filter((r) => !r.draft && (includePre || !r.prerelease));
  let best = null;
  for (const r of rels) {
    const asset = (r.assets || []).find((a) => /Setup.*\.exe$/i.test(a.name) && !/blockmap/i.test(a.name));
    if (!asset || !parseVer(r.tag_name)) continue;
    if (!best || cmp(r.tag_name, best.tag) > 0) {
      const sha = (String(r.body || '').match(/^\s*(?:[-*]\s+)?SHA-?256\s*:\s*`?([0-9a-f]{64})`?\s*$/im) || [])[1] || '';
      best = { tag: r.tag_name, url: asset.browser_download_url, name: asset.name, size: asset.size, sha256: sha.toLowerCase(), notes: r.body || '', prerelease: r.prerelease, page: r.html_url };
    }
  }
  return { current, latest: best, newer: !!best && cmp(best.tag, current) > 0 };
}

// One download try. Writes to a .part file, checks size and SHA-256, then renames, so a broken file is never left under the final name.
async function downloadOnce(rel, file, onProgress, fetchFn, opt = {}) {
  if (!validSha(rel.sha256)) throw checksumError('missing');
  const part = file + '.' + crypto.randomUUID() + '.part';
  const res = await fetchFn(rel.url, { signal: AbortSignal.timeout(180000), headers: { 'User-Agent': 'Bplus-Windows-Tweaks' }, redirect: 'follow' });
  if (!res.ok) throw new Error('Download failed: ' + res.status);
  const positiveSize = (v) => Number.isSafeInteger(+v) && +v > 0 ? +v : 0;
  const total = positiveSize(res.headers.get('content-length')) || positiveSize(rel.size);
  const hash = crypto.createHash('sha256');
  let got = 0;
  const meter = new Transform({ transform(chunk, _encoding, cb) {
    try { hash.update(chunk); got += chunk.length; onProgress(total ? Math.min(1, got / total) : 0); opt.onTransfer?.({ got, total: total || null }); cb(null, chunk); }
    catch (e) { cb(e); }
  } });
  try {
    await pipeline(res.body, meter, fs.createWriteStream(part, { flags: 'wx' }));
    opt.onVerify?.();
    const digest = hash.digest('hex');
    if (total && got !== total) throw new Error('Incomplete download');
    if (digest !== rel.sha256.toLowerCase()) throw checksumError('mismatch');
    await fs.promises.rename(part, file);
    return digest;
  } finally { await fs.promises.rm(part, { force: true }).catch(() => {}); }
}
// A file already in the folder is reused when its SHA-256 matches (a retry after a failed launch does not download again).
function sha256File(file) { return new Promise((resolve, reject) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject); }); }
// Download with automatic retries (default 3 tries, waits 1 s then 3 s between them). A checksum mismatch is retried too, since a cut connection can cause it.
async function matchesInstaller(file, expected) {
  if (!validSha(expected)) return false;
  try {
    const before = await fs.promises.lstat(file, { bigint: true });
    if (!before.isFile()) return false;
    const sum = await sha256File(file);
    const after = await fs.promises.lstat(file, { bigint: true });
    return before.dev === after.dev && before.ino === after.ino && before.size === after.size && before.ctimeNs === after.ctimeNs && before.mtimeNs === after.mtimeNs && sum === expected.toLowerCase();
  } catch (_) { return false; }
}
async function download(rel, dir, onProgress = () => {}, opt = {}) {
  if (!validSha(rel.sha256)) throw checksumError('missing');
  const fetchFn = opt.fetchFn || fetch, sleep = opt.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))), tries = opt.tries || 3, waits = opt.waits || [1000, 3000];
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, path.basename(rel.name));
  if (fs.existsSync(file)) { opt.onCacheCheck?.(); try { if (await matchesInstaller(file, rel.sha256)) { onProgress(1); return file; } } catch (e) {} fs.rmSync(file, { force: true }); }
  let last = null;
  for (let i = 1; i <= tries; i++) {
    try { if (opt.onTry) opt.onTry(i, tries, last); await downloadOnce(rel, file, onProgress, fetchFn, opt); return file; }
    catch (e) { last = e; if (i < tries) { opt.onRetry?.(i + 1, tries); await sleep(waits[Math.min(i - 1, waits.length - 1)]); } }
  }
  if (last?.code === 'checksum') throw last;
  throw new Error(String(last && last.message || last) + ' (after ' + tries + ' tries)');
}
// Automatic check frequency: 'start' = every start, 'daily', 'weekly', 'off'. last = time of the previous automatic check.
function shouldAuto(s, now = Date.now()) {
  if (!s || !s.autoCheck || s.updFreq === 'off') return false;
  const gap = s.updFreq === 'weekly' ? 7 * 864e5 : s.updFreq === 'daily' ? 864e5 : 0;
  return !gap || !s.updLast || now - s.updLast >= gap || now < s.updLast;
}
// The installer asks for administrator rights, which a plain spawn() cannot do (error 740). Three ways to start it, each of which shows the
// Windows prompt when needed, tried in order. If the user presses "No" on the prompt (error 1223) we stop at once, no second prompt.
//  1. PowerShell Start-Process -Verb RunAs   2. cmd "start" (ShellExecute)   3. shell.openPath (opens the installer window, not silent)
// Returns { ok, via } or { ok:false, reason:'cancelled'|'blocked', detail } where detail is the real error text, so the page can show it.
const q = (x) => String(x).replace(/'/g, "''");
const run = (execFileFn, exe, args, opt) => new Promise((resolve) => execFileFn(exe, args, { windowsHide: true, timeout: 60000, ...opt }, (err, _out, stderr) => resolve({ err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, msg: String((stderr || (err && err.message) || '')).trim().split(/\r?\n/)[0].slice(0, 240) })));
async function install(file, deps = {}) {
  const exec = deps.execFile || execFile; const detail = [];
  const ps = `try { Start-Process -FilePath '${q(file)}' -ArgumentList '/S','--updated','--force-run' -Verb RunAs -ErrorAction Stop } catch { $e = $_.Exception; $c = 0; try { $c = $e.NativeErrorCode } catch {}; if ($c -eq 1223) { exit 3 }; [Console]::Error.WriteLine($e.Message); exit 2 }`;
  if (deps.verify && !(await deps.verify())) return { ok: false, reason: 'checksum' };
  const r1 = await run(exec, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps]);
  if (!r1.err) return { ok: true, via: 'powershell' };
  if (r1.code === 3) return { ok: false, reason: 'cancelled', detail: '' };
  detail.push('powershell(' + r1.code + '): ' + r1.msg);
  if (deps.verify && !(await deps.verify())) return { ok: false, reason: 'checksum' };
  const r2 = await run(exec, 'cmd.exe', ['/d', '/s', '/c', `start "" "${file}" /S --updated --force-run`], { windowsVerbatimArguments: true });
  if (!r2.err) return { ok: true, via: 'cmd' };
  detail.push('cmd(' + r2.code + '): ' + r2.msg);
  if (deps.openPath) {
    if (deps.verify && !(await deps.verify())) return { ok: false, reason: 'checksum' };
    const e3 = await deps.openPath(file); // returns '' when it started, otherwise an error text
    if (!e3) return { ok: true, via: 'open' };
    detail.push('open: ' + String(e3).slice(0, 160));
  }
  return { ok: false, reason: 'blocked', detail: detail.join(' | ') };
}
// Launch with one more round of the three methods after a short wait when the first round was blocked (not when the user pressed No).
async function installRetry(file, deps = {}, rounds = 2, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  let r = null;
  for (let i = 1; i <= rounds; i++) { r = await install(file, deps); if (r.ok || ['cancelled','checksum'].includes(r.reason)) return { ...r, rounds: i }; if (i < rounds) await sleep(1500); }
  return { ...r, rounds };
}
// All in-app launch paths use the checksum pinned to the exact downloaded release.
async function installVerified(candidate, deps = {}, rounds) {
  if (!candidate || !(await matchesInstaller(candidate.file, candidate.sha256))) return { ok: false, reason: 'checksum' };
  deps.onVerified?.();
  const launch = deps.launch || installRetry;
  return launch(candidate.file, { ...deps, verify: () => matchesInstaller(candidate.file, candidate.sha256) }, rounds);
}
module.exports = { latest, download, install, installRetry, installVerified, validSha, shouldAuto, sha256File, downloadOnce, cmp, parseVer, REPO };
