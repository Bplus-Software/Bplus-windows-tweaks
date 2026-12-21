'use strict';
const fs = require('fs').promises;
const path = require('path');
const DAY = 86400000;
const samePath = (a, b) => a.toLowerCase() === b.toLowerCase();
function target(scope, E = process.env, P = path) {
  if (!['user', 'windows'].includes(scope)) return null;
  const base = scope === 'user' ? E.LOCALAPPDATA : E.SystemRoot;
  if (!base || !P.isAbsolute(base) || (P === path.win32 && !/^[A-Z]:\\[^\\]/i.test(base))) return null;
  const root = P.resolve(base, 'Temp');
  if (scope === 'user' && (!E.TEMP || !P.isAbsolute(E.TEMP) || (P !== path.win32 && !samePath(P.resolve(E.TEMP), root)))) return null;
  return { scope, root, requested: scope === 'user' ? P.resolve(E.TEMP) : root, age: scope === 'user' ? 1 : 2 };
}
function within(p, root, P) {
  const rel = P.relative(root, p);
  return !!rel && rel !== '..' && !rel.startsWith('..' + P.sep) && !P.isAbsolute(rel);
}
const fingerprint = (st) => [st.dev, st.ino, st.size, st.birthtimeNs, st.mtimeNs, st.ctimeNs].join(':');
const isSharing = (e) => ['EBUSY', 'EPERM', 'EACCES', 'ETXTBSY'].includes(e?.code);
// Validate each component without following a junction or symlink. An 8.3 alias is
// acceptable only if it resolves to the same checked directory on the same drive.
async function physicalDir(dir, api, P) {
  const full = P.resolve(dir), base = P.parse(full).root;
  if (P === path.win32 && !/^[A-Z]:\\$/i.test(base)) return null;
  let p = base;
  for (const part of full.slice(base.length).split(P.sep).filter(Boolean)) {
    p = P.join(p, part);
    const st = await api.lstat(p);
    if (!st.isDirectory() || st.isSymbolicLink()) return null;
  }
  const real = P.resolve(await api.realpath(full));
  if (!samePath(P.parse(real).root, base)) return null;
  if (P !== path.win32 && !samePath(real, full)) return null;
  return real;
}
async function scan(t, { api = fs, P = path, now = Date.now, limit = 30000, budget = 20000 } = {}) {
  if (!t) return { error: 'twTempRoot' };
  try {
    const root = await physicalDir(t.root, api, P);
    const requested = t.requested && !samePath(t.requested, t.root) ? await physicalDir(t.requested, api, P) : root;
    if (!root || !requested || !samePath(root, requested) || (P === path.win32 && samePath(root, P.parse(root).root))) return { error: 'twTempRoot' };
    t = { ...t, root };
  } catch (_) { return { error: 'twTempRoot' }; }
  const deadline = now() + budget, cutoff = now() - t.age * DAY;
  const files = new Map(); let bytes = 0; let recent = 0; let unreadable = 0; let protectedCount = 0; let visited = 0, checked = 0, partial = false;
  const todo = [t.root];
  while (todo.length && !partial) {
    if (now() >= deadline || visited >= limit) { partial = true; break; }
    const dir = todo.pop();
    try {
      if (!samePath(await api.realpath(dir), dir)) { protectedCount++; continue; }
      const list = await api.opendir(dir);
      for await (const ent of list) {
        if (++visited > limit || now() >= deadline) { partial = true; break; }
        if (t.denyPrefetch && /^prefetch$/i.test(ent.name)) { protectedCount++; continue; }
        const file = P.join(dir, ent.name);
        if (!within(file, t.root, P) || ent.isSymbolicLink()) { protectedCount++; continue; }
        if (ent.isDirectory()) { if(!t.flat) todo.push(file); continue; }
        if (!ent.isFile() || (t.filter && !t.filter.test(ent.name))) { protectedCount++; continue; }
        checked++;
        try {
          const st = await api.lstat(file, { bigint: true });
          if (!st.isFile() || st.nlink !== 1n || !st.ino || !samePath(await api.realpath(file), file)) { protectedCount++; continue; }
          const bytesHere = Number(st.size), modified = Number(st.mtimeMs);
          if (!Number.isSafeInteger(bytesHere) || bytesHere < 0) { protectedCount++; continue; }
          if (modified > cutoff || Number(st.ctimeMs) > cutoff || Number(st.birthtimeMs) > cutoff) { recent++; continue; }
          const id = String(visited);
          files.set(id, { id, file, bytes: bytesHere, modified, identity: fingerprint(st) }); bytes += bytesHere;
        } catch (_) { unreadable++; }
      }
    } catch (_) { unreadable++; }
  }
  return { t, files, bytes, recent, unreadable, protectedCount, checked, partial: partial || unreadable > 0 };
}
async function clean(r, selection, { api = fs, P = path, now = Date.now } = {}) {
  const out = { deleted: 0, bytes: 0, changed: 0, unreadable: 0, locked: 0, protectedCount: 0, missing: 0 };
  const cutoff = now() - r.t.age * DAY;
  for (const id of selection) {
    const f = r.files.get(id);
    if (!f || !within(f.file, r.t.root, P) || (r.t.filter && !r.t.filter.test(P.basename(f.file))) || (r.t.flat && !samePath(P.dirname(f.file), r.t.root)) || (r.t.denyPrefetch && P.relative(r.t.root,f.file).split(P.sep).some(n=>/^prefetch$/i.test(n)))) { out.protectedCount++; continue; }
    try {
      if (!samePath(await api.realpath(r.t.root), r.t.root) || !samePath(await api.realpath(f.file), f.file)) { out.protectedCount++; continue; }
      const st = await api.lstat(f.file, { bigint: true });
      if (!st.isFile() || st.nlink !== 1n || !st.ino) { out.protectedCount++; continue; }
      if (fingerprint(st) !== f.identity || Number(st.mtimeMs) > cutoff || Number(st.ctimeMs) > cutoff || Number(st.birthtimeMs) > cutoff) { out.changed++; continue; }
      // Only the scanned file is removable; never remove a parent directory.
      await api.unlink(f.file);
      out.deleted++; out.bytes += Number(st.size);
    } catch (e) {
      if (e?.code === 'ENOENT') out.missing++;
      else if (isSharing(e)) out.locked++;
      else out.unreadable++;
    }
  }
  return out;
}
module.exports = { target, scan, clean, physicalDir };
