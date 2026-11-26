'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const REPO = 'Bplus-Software/Bplus-windows-tweaks';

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
  const res = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { 'User-Agent': 'Bplus-Windows-Tweaks', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('GitHub answered ' + res.status);
  const rels = (await res.json()).filter((r) => !r.draft && (includePre || !r.prerelease));
  let best = null;
  for (const r of rels) {
    const asset = (r.assets || []).find((a) => /Setup.*\.exe$/i.test(a.name) && !/blockmap/i.test(a.name));
    if (!asset || !parseVer(r.tag_name)) continue;
    if (!best || cmp(r.tag_name, best.tag) > 0) {
      const sha = (String(r.body || '').match(/SHA-?256[^0-9a-f]*([0-9a-f]{64})/i) || [])[1] || '';
      best = { tag: r.tag_name, url: asset.browser_download_url, name: asset.name, size: asset.size, sha256: sha.toLowerCase(), notes: r.body || '', prerelease: r.prerelease, page: r.html_url };
    }
  }
  return { current, latest: best, newer: !!best && cmp(best.tag, current) > 0 };
}

async function download(rel, dir, onProgress = () => {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, rel.name);
  const res = await fetch(rel.url, { headers: { 'User-Agent': 'Bplus-Windows-Tweaks' }, redirect: 'follow' });
  if (!res.ok) throw new Error('Download failed: ' + res.status);
  const total = +res.headers.get('content-length') || rel.size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  let got = 0;
  for await (const chunk of res.body) {
    hash.update(chunk); got += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    onProgress(total ? got / total : 0);
  }
  await new Promise((r) => out.end(r));
  const digest = hash.digest('hex');
  if (rel.sha256 && digest !== rel.sha256) { fs.unlinkSync(file); throw new Error('Checksum mismatch, file removed'); }
  if (total && got !== total) { fs.unlinkSync(file); throw new Error('Incomplete download, file removed'); }
  return file;
}
// The installer asks for administrator rights, which a plain spawn() cannot do (error 740).
// Start-Process -Verb RunAs shows the Windows prompt when needed and passes silently when already admin.
function install(file) {
  const q = (x) => String(x).replace(/'/g, "''");
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `Start-Process -FilePath '${q(file)}' -ArgumentList '/S','--updated','--force-run' -Verb RunAs -ErrorAction Stop`], { windowsHide: true }, (err) => resolve(!err));
  });
}
module.exports = { latest, download, install, cmp, parseVer, REPO };
