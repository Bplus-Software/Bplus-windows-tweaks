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
  if (scope === 'user' && (!E.TEMP || !samePath(P.resolve(E.TEMP), root))) return null;
  return { scope, root, age: scope === 'user' ? 1 : 2 };
}
function within(p, root, P) {
  const rel = P.relative(root, p);
  return !!rel && rel !== '..' && !rel.startsWith('..' + P.sep) && !P.isAbsolute(rel);
}
const fingerprint = (st) => [st.dev, st.ino, st.size, st.birthtimeNs, st.mtimeNs, st.ctimeNs].join(':');
const isSharing = (e) => ['EBUSY', 'EPERM', 'EACCES', 'ETXTBSY'].includes(e?.code);
async function scan(t, { api = fs, P = path, now = Date.now, limit = 30000, budget = 20000 } = {}) {
  if (!t) return { error: 'twTempRoot' };
  try { if (!samePath(await api.realpath(t.root), t.root) || !(await api.lstat(t.root)).isDirectory()) return { error: 'twTempRoot' }; }
  catch (_) { return { error: 'twTempRoot' }; }
  const deadline = now() + budget, cutoff = now() - t.age * DAY;
  const files = new Map(); let bytes = 0; let recent = 0; let unreadable = 0; let protectedCount = 0; let visited = 0, partial = false;
  const todo = [t.root];
  while (todo.length && !partial) {
    if (now() >= deadline || visited >= limit) { partial = true; break; }
    const dir = todo.pop();
    try {
      if (!samePath(await api.realpath(dir), dir)) { protectedCount++; continue; }
      const list = await api.opendir(dir);
      for await (const ent of list) {
        if (++visited > limit || now() >= deadline) { partial = true; break; }
        const file = P.join(dir, ent.name);
        if (!within(file, t.root, P) || ent.isSymbolicLink()) { protectedCount++; continue; }
        if (ent.isDirectory()) { todo.push(file); continue; }
        if (!ent.isFile()) { protectedCount++; continue; }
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
  return { t, files, bytes, recent, unreadable, protectedCount, partial: partial || unreadable > 0 };
}
async function clean(r, selection, { api = fs, P = path, now = Date.now } = {}) {
  const out = { deleted: 0, bytes: 0, changed: 0, unreadable: 0, locked: 0, protectedCount: 0, missing: 0 };
  const cutoff = now() - r.t.age * DAY;
  for (const id of selection) {
    const f = r.files.get(id);
    if (!f || !within(f.file, r.t.root, P)) { out.protectedCount++; continue; }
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
module.exports = { target, scan, clean };
