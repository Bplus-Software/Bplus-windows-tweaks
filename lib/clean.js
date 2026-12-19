'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const win = require('./win');
const { readRegistry } = require('./registry');

const DAY = 86400000;
const norm = (p) => path.resolve(p).toLowerCase();

function env(name, fallback) { return process.env[name] || fallback || ''; }

// Each target: id, group, safety ('safe'|'review'), minAgeDays, roots[], filter(name), recursive, admin, why (key)
function buildTargets(E = process.env) {
  const local = E.LOCALAPPDATA || '', roam = E.APPDATA || '', sysroot = E.SystemRoot || 'C:\\Windows';
  const prog = E.ProgramData || 'C:\\ProgramData', home = E.USERPROFILE || os.homedir();
  const tmp = E.TEMP || os.tmpdir();
  const j = (...a) => path.join(...a);
  const browserCaches = [], browserReads = { errors: 0, absent: 0 };
  function discover(base) {
    try { return fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.isSymbolicLink()).map((d) => d.name); }
    catch (e) { browserReads[e.code === 'ENOENT' ? 'absent' : 'errors']++; return []; }
  }
  if (path.isAbsolute(local)) {
    const chromium = [j(local, 'Google', 'Chrome', 'User Data'), j(local, 'Microsoft', 'Edge', 'User Data'), j(local, 'BraveSoftware', 'Brave-Browser', 'User Data'), j(local, 'Vivaldi', 'User Data')];
    for (const base of chromium) for (const p of discover(base).filter((n) => n === 'Default' || /^Profile \d+$/.test(n))) {
      for (const c of ['Cache', 'Code Cache', 'GPUCache']) browserCaches.push(j(base, p, c));
    }
    const opera = j(local, 'Opera Software', 'Opera Stable');
    for (const p of discover(opera).filter((n) => n === 'Default' || /^Profile \d+$/.test(n)).map((n) => j(opera,n))) {
      for (const c of ['Cache','Code Cache','GPUCache']) browserCaches.push(j(p,c));
    }
    const ff = j(local, 'Mozilla', 'Firefox', 'Profiles');
    for (const p of discover(ff)) browserCaches.push(j(ff, p, 'cache2'));
  } else browserReads.errors++;
  const dl = j(home, 'Downloads');
  return [
    { id: 'user_temp', group: 'clean', safety: 'safe', minAgeDays: 1, roots: [tmp], recursive: true },
    { id: 'win_temp', group: 'clean', safety: 'safe', minAgeDays: 2, roots: [j(sysroot, 'Temp')], recursive: true, admin: true },
    { id: 'browser_cache', group: 'clean', safety: 'safe', minAgeDays: 0, roots: browserCaches, discovery: browserReads, recursive: true },
    { id: 'wu_download', group: 'clean', safety: 'safe', minAgeDays: 7, roots: [j(sysroot, 'SoftwareDistribution', 'Download')], recursive: true, admin: true },
    { id: 'delivery_opt', group: 'clean', safety: 'safe', minAgeDays: 7, roots: [j(sysroot, 'ServiceProfiles', 'NetworkService', 'AppData', 'Local', 'Microsoft', 'Windows', 'DeliveryOptimization', 'Cache')], recursive: true, admin: true },
    { id: 'crash', group: 'clean', safety: 'safe', minAgeDays: 7, roots: [j(local, 'CrashDumps'), j(sysroot, 'Minidump'), j(prog, 'Microsoft', 'Windows', 'WER', 'ReportArchive'), j(prog, 'Microsoft', 'Windows', 'WER', 'ReportQueue'), j(local, 'Microsoft', 'Windows', 'WER')], recursive: true },
    { id: 'thumbs', group: 'clean', safety: 'safe', minAgeDays: 0, roots: [j(local, 'Microsoft', 'Windows', 'Explorer')], recursive: false, filter: (n) => /^(thumbcache|iconcache).*\.db$/i.test(n) },
    { id: 'shader', group: 'clean', safety: 'safe', minAgeDays: 7, roots: [j(local, 'D3DSCache'), j(local, 'NVIDIA', 'DXCache'), j(local, 'NVIDIA', 'GLCache'), j(local, 'AMD', 'DxCache'), j(local, 'AMD', 'GLCache')], recursive: true },
    { id: 'win_logs', group: 'clean', safety: 'safe', minAgeDays: 30, roots: [j(sysroot, 'Logs', 'CBS')], recursive: false, filter: (n) => /\.(log|cab)$/i.test(n), admin: true },
    { id: 'old_installers', group: 'clean', safety: 'review', minAgeDays: 90, roots: [dl], recursive: false, filter: (n) => /\.(exe|msi|msix)$/i.test(n), trash: true },
    { id: 'duplicates', group: 'clean', safety: 'review', special: 'duplicates', roots: [dl, j(home, 'Desktop'), j(home, 'Documents')], trash: true },
    { id: 'recycle', group: 'clean', safety: 'review', special: 'recycle' },
    // privacy group
    { id: 'recent_files', group: 'privacy', safety: 'safe', minAgeDays: 0, roots: [j(roam, 'Microsoft', 'Windows', 'Recent')], recursive: true, filter: (n) => /\.(lnk|automaticDestinations-ms|customDestinations-ms)$/i.test(n) },
    { id: 'typed_paths', group: 'privacy', safety: 'safe', special: 'regvalues', keys: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths'] },
    { id: 'run_history', group: 'privacy', safety: 'safe', special: 'regvalues', keys: ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU'] },
    { id: 'clipboard', group: 'privacy', safety: 'safe', special: 'clipboard' }
  ];
}

function allowedRoots(targets) {
  const r = [];
  for (const t of targets) if (t.roots) for (const x of t.roots) r.push(norm(x));
  return r;
}
function isInside(file, roots) {
  const f = norm(file);
  return roots.some((r) => f.startsWith(r + path.sep));
}

function metrics(extra = {}) { return { rootsRead: 0, dirs: 0, checked: 0, excluded: 0, protected: 0, absent: 0, errors: 0, ...extra }; }
function scanInfo(s, count) { return { ...s, status: s.errors ? (s.rootsRead ? 'partial' : 'unavailable') : count ? 'found' : s.rootsRead ? 'empty' : s.protected ? 'unavailable' : 'absent' }; }
async function walk(root, opts, onFile, stats, api = fsp) {
  const stack = [root];
  while (stack.length) {
    if (opts.shouldStop?.()) break;
    const dir = stack.pop(), atRoot = dir === root;
    let d;
    try {
      const st = await api.lstat(dir);
      if (st.isSymbolicLink()) { stats.protected++; continue; }
      if (!st.isDirectory()) { stats.errors++; continue; }
      if (opts.samePath && !opts.samePath(dir, await api.realpath(dir))) { stats.protected++; continue; }
      d = await api.opendir(dir);
      if (atRoot) stats.rootsRead++;
      stats.dirs++;
    } catch (e) { stats[atRoot && e.code === 'ENOENT' && !opts.requireRoot ? 'absent' : 'errors']++; continue; }
    const batch = [];
    const flush = async () => {
      const part = batch.splice(0, batch.length);
      const read = await Promise.all(part.map(async (p) => {
        try { const st = await api.lstat(p, opts.bigint ? { bigint: true } : undefined); if (st.isFile()) return [p, st]; stats.protected++; }
        catch (_) { stats.errors++; }
        return null;
      }));
      for (const x of read) if (x) await onFile(x[0], x[1]);
    };
    try {
      for await (const ent of d) {
        if (opts.shouldStop?.()) break;
        const p = path.join(dir, ent.name);
        if (ent.isSymbolicLink()) { stats.protected++; continue; }
        if (ent.isDirectory()) { if (opts.skipDir && opts.skipDir(p)) { stats.protected++; continue; } if (opts.recursive) stack.push(p); continue; }
        if (!ent.isFile()) { stats.protected++; continue; }
        stats.checked++;
        if (opts.filter && !opts.filter(ent.name)) { stats.excluded++; continue; }
        batch.push(p);
        if (batch.length >= 64) await flush();
      }
    } catch (_) { stats.errors++; }
    await flush();
  }
}
async function scanTarget(t, now = Date.now(), api = fsp) {
  const files = [], s = metrics(t.discovery);
  let size = 0;
  const cutoff = now - (t.minAgeDays || 0) * DAY;
  for (const root of t.roots || []) {
    await walk(root, t, async (p, st) => {
      if (st.mtimeMs > cutoff) { s.excluded++; return; }
      files.push({ path: p, size: st.size, mtime: st.mtimeMs });
      size += st.size;
    }, s, api);
  }
  return { files, size, info: scanInfo(s, files.length) };
}

async function hashFile(p, partial) {
  const h = crypto.createHash('sha256');
  const fh = await fsp.open(p, 'r');
  try {
    const buf = Buffer.alloc(partial ? 65536 : 1048576);
    let pos = 0;
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      h.update(buf.subarray(0, bytesRead));
      pos += bytesRead;
      if (partial) break;
    }
  } finally { await fh.close(); }
  return h.digest('hex');
}

// Folders that are never scanned or touched by the duplicate finder (system, program and app-data folders).
const DUP_ROOT_SKIP = new Set(['windows', 'program files', 'program files (x86)', 'programdata', 'recovery', 'system volume information', '$recycle.bin', '$windows.~bt', '$winreagent']);
const DUP_ANY_SKIP = new Set(['appdata', 'node_modules', '.git', 'windowsapps']);
function dupExcluded(p) {
  const P = /^[a-z]:/i.test(p) ? path.win32 : path;
  const parts = P.resolve(p).split(P.sep).filter(Boolean);
  if (parts.length > 1 && DUP_ROOT_SKIP.has(parts[1].toLowerCase()) && /^[a-z]:$/i.test(parts[0])) return true;
  return parts.slice(1).some((x) => DUP_ANY_SKIP.has(x.toLowerCase()));
}
async function hashEnds(p, size) { // quick mode: first 64 KB + last 64 KB + size
  const h = crypto.createHash('sha256'); h.update(String(size));
  const fh = await fsp.open(p, 'r');
  try {
    const buf = Buffer.alloc(65536);
    let r = await fh.read(buf, 0, buf.length, 0); h.update(buf.subarray(0, r.bytesRead));
    if (size > 65536) { r = await fh.read(buf, 0, buf.length, Math.max(0, size - 65536)); h.update(buf.subarray(0, r.bytesRead)); }
  } finally { await fh.close(); }
  return h.digest('hex');
}

// opts: { roots, mode: 'quick' | 'deep', onProgress }. quick = same size + same start and end (fast); deep = whole-file comparison (slow, certain).
async function scanDuplicates(t, opts = {}) {
  const roots = opts.roots || t.roots;
  const deep = opts.mode === 'deep';
  const minSize = deep ? 102400 : 1048576, s = metrics();
  const report = opts.onProgress || (() => {});
  const bySize = new Map();
  let seen = 0;
  for (const root of roots) {
    if (opts.roots && dupExcluded(root)) { s.protected++; continue; }
    await walk(root, { recursive: true, requireRoot: !!opts.roots, skipDir: opts.roots ? dupExcluded : null }, async (p, st) => {
      if (++seen % 500 === 0) report({ text: 'Scanning folders: ' + seen + ' files' });
      if (st.size < minSize) { s.excluded++; return; }
      const k = st.size;
      if (!bySize.has(k)) bySize.set(k, []);
      bySize.get(k).push({ path: p, size: st.size, mtime: st.mtimeMs });
    }, s, opts.api || fsp);
  }
  const dupes = []; const groups = [];
  let size = 0;
  const cand = [...bySize.values()].filter((g) => g.length > 1);
  let gi = 0;
  for (const group of cand) {
    report({ text: (deep ? 'Comparing files: ' : 'Checking candidates: ') + (++gi) + '/' + cand.length, pct: gi / cand.length });
    const byPartial = new Map();
    for (const f of group) {
      try { const h = await hashFile(f.path, true); (byPartial.get(h) || byPartial.set(h, []).get(h)).push(f); } catch (_) { s.errors++; }
    }
    for (const g of byPartial.values()) {
      if (g.length < 2) continue;
      const by2 = new Map();
      for (const f of g) {
        try { const h = deep ? await hashFile(f.path, false) : await hashEnds(f.path, f.size); (by2.get(h) || by2.set(h, []).get(h)).push(f); } catch (_) { s.errors++; }
      }
      for (const same of by2.values()) {
        if (same.length < 2) continue;
        same.sort((a, b) => b.mtime - a.mtime); // keep newest
        groups.push(same);
        for (const f of same.slice(1)) { dupes.push({ ...f, keep: same[0].path }); size += f.size; }
      }
    }
  }
  return { files: dupes, size, groups, info: scanInfo(s, groups.length) };
}

async function scanRecycle() {
  const r = await win.ps('$ErrorActionPreference="Stop"; $s=(New-Object -ComObject Shell.Application).NameSpace(10); if(!$s){throw "Recycle Bin unavailable"}; $t=0; $c=0; foreach($i in $s.Items()){ $c++; $t += [int64]$i.Size }; "$t,$c"');
  const m = r.ok && r.out.trim().match(/^(\d+),(\d+)$/);
  const size = Number(m?.[1]), count = Number(m?.[2]);
  if (!m || !Number.isSafeInteger(size) || !Number.isSafeInteger(count)) return { files: [], size: 0, count: 0, info: scanInfo(metrics({ errors: 1 }), 0) };
  return { files: [], size, count, info: scanInfo(metrics({ rootsRead: 1, checked: count }), count) };
}
async function scanRegValues(t, read = readRegistry) {
  const s = metrics(); let count = 0;
  for (const k of t.keys) {
    const v = await read(k);
    if (v.status === 'absent') { s.absent++; continue; }
    if (v.status !== 'read') { s.errors++; continue; }
    s.rootsRead++; s.errors += v.failures || 0; s.checked += v.items.length;
    for (const row of v.items) { if (/^MRUList/i.test(row.name)) s.excluded++; else count++; }
  }
  return { files: [], size: 0, count, info: scanInfo(s, count) };
}

// Scan: returns items (without file lists) + internal file map.
// opts.only: ids to scan, opts.skip: ids to leave out (e.g. duplicates, which hash files and are slow).
async function scan(groups = ['clean'], onProgress = () => {}, E = process.env, opts = {}) {
  let targets = buildTargets(E).filter((t) => groups.includes(t.group));
  if (opts.only) targets = targets.filter((t) => opts.only.includes(t.id));
  if (opts.skip) targets = targets.filter((t) => !opts.skip.includes(t.id));
  const items = new Array(targets.length);
  const store = new Map();
  let next = 0, done = 0;
  async function one(i) {
    const t = targets[i];
    let res;
    try {
      if (t.special === 'duplicates') res = await scanDuplicates(t);
      else if (t.special === 'recycle') res = await scanRecycle();
      else if (t.special === 'regvalues') res = await scanRegValues(t, opts.readRegistry);
      else if (t.special === 'clipboard') res = { files: [], size: 0, count: 0, info: { ...metrics(), status: 'action' } };
      else res = await scanTarget(t, Date.now(), opts.api || fsp);
    } catch (_) { res = { files: [], size: 0, info: scanInfo(metrics({ errors: 1 }), 0) }; }
    const count = res.count != null ? res.count : res.files.length;
    store.set(t.id, res.files);
    items[i] = { id: t.id, group: t.group, safety: t.safety, admin: !!t.admin, size: res.size, count, info: res.info, sample: res.files.slice(0, 40).map((f) => ({ path: f.path, size: f.size })) };
    onProgress({ id: t.id, index: ++done, total: targets.length });
  }
  const workers = Array.from({ length: 4 }, async () => { while (next < targets.length) await one(next++); });
  await Promise.all(workers);
  return { items, store };
}

// Clean selected ids. Uses stored scan results; every path is re-checked against allowed roots.
async function clean(ids, store, { trash, E = process.env, log = () => {} } = {}) {
  const targets = buildTargets(E);
  const roots = allowedRoots(targets);
  const result = { freed: 0, deleted: 0, skipped: 0, items: {} };
  for (const id of ids) {
    const t = targets.find((x) => x.id === id);
    if (!t) continue;
    const r = { freed: 0, deleted: 0, skipped: 0 };
    if (t.special === 'recycle') {
      const x = await win.ps('Clear-RecycleBin -Force -ErrorAction Stop'); // after user confirmation in UI. An error is real (an already empty bin is fine)
      const good = x.ok; // A failed cmdlet is not proof the bin was empty.
      r.deleted = good ? 1 : 0; r.skipped = good ? 0 : 1; if (!good) r.error = String(x.err || '').trim().split('\n')[0].slice(0, 160);
    } else if (t.special === 'regvalues') {
      for (const k of t.keys) {
        const v = await win.regQuery(k);
        for (const name of Object.keys(v || {})) { if (/^MRUList/i.test(name)) continue; if (await win.regDelete(k, name)) r.deleted++; else r.skipped++; }
      }
    } else if (t.special === 'clipboard') {
      const x = await win.run('cmd.exe', ['/c', 'echo off | clip']); r.deleted = x.ok ? 1 : 0; r.skipped = x.ok ? 0 : 1;
    } else {
      const files = store.get(id) || [];
      for (const f of files) {
        if (!isInside(f.path, roots)) { r.skipped++; continue; }
        try {
          if (t.trash) { if (!trash) throw new Error('no trash'); await trash(f.path); } else await fsp.unlink(f.path);
          r.freed += f.size; r.deleted++;
          log({ t: Date.now(), id, path: f.path, size: f.size });
        } catch (e) { r.skipped++; }
      }
      if (!t.trash) { // remove empty folders left behind (never the root itself)
        for (const root of t.roots || []) await pruneEmpty(root, false);
      }
    }
    result.items[id] = r;
    result.freed += r.freed; result.deleted += r.deleted; result.skipped += r.skipped;
  }
  return result;
}

async function pruneEmpty(dir, removeSelf) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) if (e.isDirectory() && !e.isSymbolicLink()) await pruneEmpty(path.join(dir, e.name), true);
  if (removeSelf) { try { await fsp.rmdir(dir); } catch (e) {} }
}

async function shred(file) {
  const st = await fsp.stat(file);
  if (!st.isFile()) throw new Error('not a file');
  const fh = await fsp.open(file, 'r+');
  try {
    const chunk = 1048576; let pos = 0;
    while (pos < st.size) { const n = Math.min(chunk, st.size - pos); await fh.write(crypto.randomBytes(n), 0, n, pos); pos += n; }
    await fh.sync();
  } finally { await fh.close(); }
  await fsp.unlink(file);
  return st.size;
}

// Large Files measures metadata only. Keep memory bounded even for a full drive.
const bigCommonRoots = (E = process.env) => ['Downloads', 'Documents', 'Desktop', 'Videos', 'Pictures', 'Music'].map((n) => path.join(E.USERPROFILE || os.homedir(), n));
async function bigFiles(minMB = 100, limit = 100, E = process.env, { roots: chosen, onProgress, cancelled = () => false, api = fsp } = {}) {
  const roots = chosen || bigCommonRoots(E);
  const out = [], s = metrics();
  let total = 0, lastReport = 0;
  const shouldStop = () => {
    const now = Date.now();
    if (onProgress && now - lastReport >= 350) { lastReport = now; onProgress({ checked: s.checked, dirs: s.dirs }); }
    return cancelled();
  };
  const normalize = (p) => process.platform === 'win32' ? path.normalize(p).replace(/\\$/, '').toLowerCase() : p;
  const samePath = (dir, real) => normalize(dir) === normalize(real);
  const skipDir = (p) => process.platform === 'win32' && /^[a-z]:\\(?:\$Recycle\.Bin|System Volume Information)$/i.test(p);
  for (const root of roots) {
    if (shouldStop()) break;
    if (skipDir(root)) { s.protected++; continue; }
    await walk(root, { recursive: true, requireRoot: !!chosen, skipDir, samePath, shouldStop, bigint: true }, async (p, st) => {
      const size = Number(st.size);
      if (size < minMB * 1048576) { s.excluded++; return; }
      total++;
      if (!limit || (out.length === limit && size <= out.at(-1).size)) return;
      out.push({ path: p, size, mtime: Number(st.mtimeNs) / 1e6, identity: `${st.dev}:${st.ino}:${st.birthtimeNs}` });
      out.sort((a, b) => b.size - a.size);
      if (out.length > limit) out.pop();
    }, s, api);
  }
  const stopped = cancelled();
  const info = scanInfo(s, total);
  if (stopped) info.status = 'partial';
  return { files: out, roots, total, stopped, info };
}

module.exports = { dupExcluded, hashFile, buildTargets, scan, clean, shred, bigFiles, bigCommonRoots, isInside, allowedRoots, scanTarget, scanDuplicates, pruneEmpty };
