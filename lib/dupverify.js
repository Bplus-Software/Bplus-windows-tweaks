'use strict';
const fs = require('fs/promises');
const path = require('path');
const sig = s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
const norm = p => process.platform === 'win32' ? p.toLowerCase() : p;
async function exact(p) {
  const v = await fs.lstat(p, { bigint: true });
  const real = await fs.realpath(p);
  if (!v.isFile() || norm(real) !== norm(path.resolve(p))) throw Error('Unsupported file');
  return v;
}
// Revalidate BOTH modes against current bytes. Keep separate open handles and reject changing files or aliases.
async function retainedCopy(source, candidate) {
  if (norm(source.path) === norm(candidate.path)) return false;
  let a, b;
  try {
    const sa = await exact(source.path), sb = await exact(candidate.path);
    if (sa.size !== sb.size || Number(sa.size) !== source.size || (sa.dev === sb.dev && sa.ino === sb.ino) || !Number.isSafeInteger(Number(sa.size))) return false;
    if (Math.abs(Number(sa.mtimeNs) / 1e6 - source.mtime) > 1 || Math.abs(Number(sb.mtimeNs) / 1e6 - candidate.mtime) > 1) return false;
    a = await fs.open(source.path, 'r'); b = await fs.open(candidate.path, 'r');
    if (sig(await a.stat({ bigint: true })) !== sig(sa) || sig(await b.stat({ bigint: true })) !== sig(sb)) return false;
    const x = Buffer.allocUnsafe(1048576), y = Buffer.allocUnsafe(1048576);
    for (let pos = 0; pos < Number(sa.size);) {
      const n = Math.min(x.length, Number(sa.size) - pos);
      const [ra,rb] = await Promise.all([a.read(x,0,n,pos), b.read(y,0,n,pos)]);
      if (ra.bytesRead !== n || rb.bytesRead !== n || !x.subarray(0,n).equals(y.subarray(0,n))) return false;
      pos += n;
    }
    return sig(await exact(source.path)) === sig(sa) && sig(await exact(candidate.path)) === sig(sb);
  } catch (_) { return false; }
  finally { await Promise.allSettled([a?.close(),b?.close()]); }
}
module.exports = { retainedCopy };
