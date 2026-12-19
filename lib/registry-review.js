'use strict';
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const win = require('./win');
const legacy = require('./registry');
const RUN = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const CACHE = 'Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache';
const config = { run: RUN, cache: CACHE };
const kinds = new Set(['String', 'ExpandString']);
const valid = (x) => Object.hasOwn(config, x.group) && typeof x.name === 'string' && x.name.length > 0 && x.name.length < 640 && !x.name.includes('\0') && (x.group !== 'cache' || /\.(FriendlyAppName|ApplicationCompany)$/i.test(x.name)) && kinds.has(x.kind) && typeof x.data === 'string' && x.data.length < 2048 && !x.data.includes('\0');
const SCRIPT = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$q=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__REQ__')) | ConvertFrom-Json
$reg=[Microsoft.Win32.Registry]::CurrentUser
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$readOpts=[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
$keys=@{run='Software\Microsoft\Windows\CurrentVersion\Run';cache='Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache'}
if($q.mode -eq 'scan') {
 $failed=@(); $items=@(); foreach($group in @('run','cache')) {
  $k=$null; try {
   $k=$reg.OpenSubKey($keys[$group],$false)
   if($k) { $items+=@($k.GetValueNames() | ForEach-Object { $kind=[string]$k.GetValueKind($_); if($kind -in ('String','ExpandString')) {[pscustomobject]@{group=$group;name=$_;kind=$kind;data=$k.GetValue($_,$null,$readOpts)}} }) }
  } catch { $failed+=$group } finally { if($k){$k.Close()} }
 }
 $drives=@([IO.DriveInfo]::GetDrives() | Where-Object {$_.DriveType -eq 'Fixed' -and $_.IsReady} | ForEach-Object {$_.Name})
 return [pscustomobject]@{sid=$sid;items=$items;failed=$failed;drives=$drives;profile=[Environment]::GetFolderPath('UserProfile')}
}
if($q.sid -cne $sid -or !$keys.ContainsKey([string]$q.group)){return [pscustomobject]@{status='identity'}}
$k=$reg.OpenSubKey($keys[$q.group], ($q.mode -in ('remove','restore')))
if(!$k){return [pscustomobject]@{status='unavailable'}}
try {
 $name=[string]$q.name
 $exists=$k.GetValueNames() -contains $name
 $kind=[string]$q.kind
 $data=[string]$q.data
 $equal=$exists -and ([string]$k.GetValueKind($name) -ceq $kind) -and ([string]$k.GetValue($name,$null,$readOpts) -ceq $data)
 if($q.mode -eq 'verify'){return [pscustomobject]@{status=$(if($equal){'verified'}else{'changed'})}}
 if($q.mode -eq 'remove'){
  if(!$equal){return [pscustomobject]@{status='changed'}}
  $k.DeleteValue($name,$true)
  return [pscustomobject]@{status=$(if($k.GetValueNames() -notcontains $name){'removed'}else{'unverified'})}
 }
 if($q.mode -eq 'restore'){
  if($exists){return [pscustomobject]@{status=$(if($equal){'present'}else{'changed'})}}
  $k.SetValue($name,$data,[Microsoft.Win32.RegistryValueKind]$kind)
  $verified=([string]$k.GetValueKind($name) -ceq $kind) -and ([string]$k.GetValue($name,$null,$readOpts) -ceq $data)
  return [pscustomobject]@{status=$(if($verified){'restored'}else{'unverified'})}
 }
} finally { $k.Close() }
`;
const pscall = (q) => win.psJson(SCRIPT.replace('__REQ__', Buffer.from(JSON.stringify(q), 'utf8').toString('base64')), { timeout: 35000 });
function exe(x) {
  const raw = (x.group === 'cache' ? x.name.replace(/\.(FriendlyAppName|ApplicationCompany)$/i, '') : x.data).trim();
  if (x.group === 'cache') return /^[A-Z]:\\[^%"\r\n]+\.exe$/i.test(raw) ? raw : null;
  const m = raw.match(/^"([A-Z]:\\[^%"\r\n]+\.exe)"(?:\s.*)?$/i) || raw.match(/^([A-Z]:\\[^%"\s]+\.exe)$/i);
  return m?.[1] || null;
}
async function isMissing(file, scope, api = fs) {
  const P = path.win32;
  if (!file || /[<>|?*]|[\x00-\x1f]/.test(file) || file.slice(2).includes(':') || !scope?.profile || !scope.drives?.some((d) => d.toLowerCase() === P.parse(file).root.toLowerCase())) return false;
  const f = P.normalize(file), profile = P.normalize(scope.profile).replace(/\\$/, '');
  if (f !== file || !f.toLowerCase().startsWith(profile.toLowerCase() + '\\')) return false;
  try { await api.lstat(f); return false; } catch (e) { if (e.code !== 'ENOENT') return false; }
  for (let parent = P.dirname(f); parent.toLowerCase().startsWith(profile.toLowerCase()); parent = P.dirname(parent)) {
    try { return (await api.realpath(parent)).toLowerCase() === parent.toLowerCase() && (await api.lstat(parent)).isDirectory(); }
    catch (e) { if (e.code !== 'ENOENT') return false; }
  }
  return false;
}
async function scan({ call = pscall, missing = isMissing, diagnostic = legacy.scan } = {}) {
  const [raw, diagnostics] = await Promise.all([call({ mode: 'scan' }), diagnostic().catch(() => null)]);
  if (!raw?.sid || !Array.isArray(raw.items) || !Array.isArray(raw.drives)) return { error: 'twRegScanFailed' };
  const scope = { sid: raw.sid, profile: raw.profile, drives: raw.drives };
  const eligible = [], scopeStats = {};
  for (const group of Object.keys(config)) scopeStats[group] = { checked: 0, excluded: 0, failed: raw.failed?.includes(group) ? 1 : 0 };
  for (const x of raw.items.slice(0, 5000)) {
    const st = scopeStats[x?.group];
    if (!st) continue;
    st.checked++;
    if (!valid(x)) { st.excluded++; continue; }
    const file = exe(x);
    if (!file) { st.excluded++; continue; }
    if (await missing(file, scope)) eligible.push({ ...x, id: crypto.randomUUID(), detail: file, key: 'HKCU\\' + config[x.group], cat: x.group === 'cache' ? 'muicache' : 'run_broken', eligible: true });
  }
  const idOf = (x) => [x.cat, x.key, x.name].map((v) => String(v).toLowerCase()).join('\0');
  const already = new Set(eligible.map(idOf));
  const diag = (diagnostics?.items || []).filter((i) => !already.has(idOf(i))).map((i) => ({ id: crypto.randomUUID(), cat: i.cat, name: i.name, detail: i.detail, key: i.key, eligible: false }));
  const items = [...eligible, ...diag], categories = {};
  for (const cat of Object.keys(legacy.CATS)) {
    const st = diagnostics?.stats?.[cat];
    const extra = cat === 'run_broken' ? scopeStats.run : cat === 'muicache' ? scopeStats.cache : null;
    categories[cat] = { checked: st?.checked ?? extra?.checked ?? 0, excluded: st?.excluded ?? extra?.excluded ?? 0,
      failed: !st || !!st.failed || !!extra?.failed, absent: st?.absent ?? 0, sourcesRead: st?.sourcesRead ?? 0, eligible: 0, readOnly: 0 };
  }
  for (const item of items) if (categories[item.cat]) categories[item.cat][item.eligible ? 'eligible' : 'readOnly']++;
  const capped = raw.items.length > 5000;
  return { scope, items, categories, capped, partial: capped || Object.values(categories).some((x) => x.failed) };
}
const root = (dir) => path.join(dir, 'reg-value-backups');
const isId = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
async function backup(dir, entry) {
  await fs.mkdir(root(dir), { recursive: true, mode: 0o700 });
  const id = crypto.randomUUID(), file = path.join(root(dir), id + '.json'), data = JSON.stringify(entry);
  const fh = await fs.open(file, 'wx', 0o600);
  try { await fh.writeFile(data, 'utf8'); await fh.sync(); } finally { await fh.close(); }
  if ((await fs.readFile(file, 'utf8')) !== data) throw new Error('backup unreadable');
  return id;
}
async function remove(sel, scope, dir, { call = pscall, missing = isMissing, save = backup } = {}) {
  const result = [];
  for (const x of sel) {
    if (!x.eligible || !valid(x) || !scope?.sid) { result.push({ name: x.name, status: 'protected' }); continue; }
    const { group, name, kind, data } = x, q = { group, name, kind, data, sid: scope.sid, time: Date.now() };
    let id;
    try {
      if (!await missing(exe(x), scope) || (await call({ ...q, mode: 'verify' }))?.status !== 'verified') { result.push({ name, status: 'changed' }); continue; }
      try { id = await save(dir, q); } catch (_) { result.push({ name, status: 'backupFailed' }); continue; }
      if (!await missing(exe(x), scope)) { result.push({ name, status: 'changed' }); continue; }
      result.push({ name, status: (await call({ ...q, mode: 'remove' }))?.status || 'unverified', backup: id });
    } catch (_) { result.push({ name, status: 'unverified', backup: id }); }
  }
  return result;
}
async function readBackup(dir, id) {
  if (!isId(id)) return null;
  try {
    const file = path.join(root(dir), id + '.json');
    const st = await fs.lstat(file);
    if (!st.isFile() || st.size > 12000) return null;
    const q = JSON.parse(await fs.readFile(file, 'utf8'));
    return valid(q) && typeof q.sid === 'string' && /^S-1-(?:\d+-)*\d+$/.test(q.sid) && Number.isFinite(q.time) ? q : null;
  } catch (_) { return null; }
}
async function list(dir) {
  try {
    const ids = (await fs.readdir(root(dir))).filter((f) => f.endsWith('.json')).slice(-400).map((f) => f.slice(0, -5));
    const rows = await Promise.all(ids.map(async (id) => { const q = await readBackup(dir, id); return q && { id, ts: q.time, name: q.name, key: 'HKCU\\' + config[q.group] }; }));
    return rows.filter(Boolean).sort((a, b) => b.ts - a.ts).slice(0, 50);
  } catch (_) { return []; }
}
async function restore(dir, id, { call = pscall } = {}) {
  const q = await readBackup(dir, id);
  if (!q) return { status: 'unavailable' };
  const { group, name, kind, data, sid } = q;
  return await call({ group, name, kind, data, sid, mode: 'restore' }) || { status: 'unverified' };
}
module.exports = { scan, remove, backup, list, restore, exe, isMissing, pscall };
