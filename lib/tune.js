'use strict';
const win = require('./win');
const fs = require('fs').promises;
const path = require('path');

const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
function driveReading(d) {
  const health = { healthy: 'good', warning: 'warning', unhealthy: 'bad' }[String(d.Health || '').toLowerCase()] || 'unknown';
  return { name: String(d.Name || ''), type: String(d.Type || ''), bus: String(d.Bus || ''), size: finite(d.Size), health,
    temp: finite(d.Temp) > 0 ? finite(d.Temp) : null, hours: finite(d.Hours), wear: finite(d.Wear),
    readErr: finite(d.ReadErr), writeErr: finite(d.WriteErr) };
}
async function driveHealth() {
  const p = await win.psJson("$ErrorActionPreference='Stop'; $items=@(Get-PhysicalDisk | ForEach-Object { $r=$null; try {$r=$_ | Get-StorageReliabilityCounter -ErrorAction Stop} catch {}; [pscustomobject]@{Name=$_.FriendlyName;Type=[string]$_.MediaType;Bus=[string]$_.BusType;Size=$_.Size;Health=[string]$_.HealthStatus;Temp=$r.Temperature;Wear=$r.Wear;Hours=$r.PowerOnHours;ReadErr=$r.ReadErrorsTotal;WriteErr=$r.WriteErrorsTotal} }); [pscustomobject]@{drives=$items}", { timeout: 40000 });
  return Array.isArray(p?.drives) ? { drives: p.drives.map(driveReading) } : { error: 'twDriveReadFailed' };
}
async function startupInventory() {
  const p = await win.psJson("$ErrorActionPreference='Stop'; $tasks=@(); $services=@(); $taskError=$false; $serviceError=$false; try { $tasks=@(Get-ScheduledTask | ForEach-Object { $m=@($_.Triggers | Where-Object { $_.CimClass.CimClassName -in ('MSFT_TaskBootTrigger','MSFT_TaskLogonTrigger') }); if($m.Count) { [pscustomobject]@{name=$_.TaskName;id=$_.TaskPath+$_.TaskName;boot=[bool]($m | Where-Object {$_.CimClass.CimClassName -eq 'MSFT_TaskBootTrigger' -and $_.Enabled});logon=[bool]($m | Where-Object {$_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' -and $_.Enabled});enabled=([string]$_.State -ne 'Disabled');system=$_.TaskPath.StartsWith('\\Microsoft\\Windows\\',[StringComparison]::OrdinalIgnoreCase)} } }) } catch {$taskError=$true}; try { $services=@(Get-CimInstance Win32_Service -Filter \"StartMode = 'Auto'\" | ForEach-Object { [pscustomobject]@{name=$_.DisplayName;id=$_.Name;running=([string]$_.State -eq 'Running');delayed=($_.DelayedAutoStart -eq $true)} }) } catch {$serviceError=$true}; [pscustomobject]@{tasks=$tasks;services=$services;taskError=$taskError;serviceError=$serviceError}", { timeout: 35000 });
  return p && Array.isArray(p.tasks) && Array.isArray(p.services) ? p : { error: 'twStartupReadFailed' };
}
async function volumes() {
  const p = await win.psJson("$ErrorActionPreference='Stop'; $items=@(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in (2,3) } | ForEach-Object { [pscustomobject]@{root=$_.DeviceID+'\\';name=$_.VolumeName} }); [pscustomobject]@{items=$items}", { timeout: 10000 });
  return Array.isArray(p?.items) ? { items: p.items.filter((v) => /^[A-Za-z]:\\$/.test(v?.root || '')) } : { error: 'twMapVolumesFailed' };
}

// Read-only walk. Each measured file contributes to one tile; skips/partial results stay visible.
async function scanSpace(root, { api = fs, P = path, now = Date.now, budget = 25000 } = {}) {
  const deadline = now() + budget; let skipped = 0, partial = false, filesHere = 0;
  const err = () => { skipped++; partial = true; };
  const original = P.resolve(root);
  const canonical = await api.realpath(original).catch(() => '');
  if (!canonical || canonical.toLowerCase() !== original.toLowerCase()) return { error: 'twMapReadFailed' };
  const entries = async (dir) => {
    try {
      if (now() >= deadline) { err(); return null; }
      if ((await api.realpath(dir)).toLowerCase() !== dir.toLowerCase()) { err(); return null; }
      return await api.readdir(dir, { withFileTypes: true });
    } catch (_) { err(); return null; }
  };
  const top = await entries(original);
  if (!top) return { error: 'twMapReadFailed' };
  const dirs = [], items = [];
  const fileSize = async (p) => {
    try { const st = await api.lstat(p); if (!st.isFile()) { err(); return 0; } return st.size; }
    catch (_) { err(); return 0; }
  };
  for (const e of top) {
    if (now() >= deadline) { err(); break; }
    const full = P.join(original, e.name);
    if (e.isSymbolicLink()) { err(); continue; }
    if (e.isDirectory()) dirs.push({ name: e.name, path: full, size: 0, partial: false });
    else if (e.isFile()) filesHere += await fileSize(full);
  }
  for (const d of dirs) {
    if (now() >= deadline) { err(); break; }
    const start = skipped, stack = [d.path];
    while (stack.length) {
      if (now() >= deadline) { err(); break; }
      const current = stack.pop();
      const ents = await entries(current);
      for (const e of ents || []) {
        if (now() >= deadline) { err(); break; }
        const full = P.join(current, e.name);
        if (e.isSymbolicLink()) { err(); continue; }
        if (e.isDirectory()) stack.push(full);
        else if (e.isFile()) d.size += await fileSize(full);
      }
    }
    d.partial = skipped !== start;
    if (d.size || !d.partial) items.push(d);
  }
  items.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  const all = items.reduce((s, x) => s + x.size, 0);
  const shown = items.slice(0, 70);
  return { dir: original, items: shown, filesHere, other: all - shown.reduce((s, x) => s + x.size, 0), total: filesHere + all, partial, skipped };
}

// Binary treemap; leaf areas are strictly proportional to measured size, even on partial scans.
function tiles(items, x = 0, y = 0, w = 100, h = 100, aspect = 3.2) {
  const good = items.filter((t) => Number.isFinite(t.size) && t.size > 0);
  if (!good.length) return [];
  if (good.length === 1) return [{ item: good[0], x, y, w, h }];
  const total = good.reduce((s, t) => s + t.size, 0);
  let cut = 1, left = good[0].size;
  while (cut < good.length - 1 && Math.abs(left + good[cut].size - total / 2) < Math.abs(left - total / 2)) left += good[cut++].size;
  const ratio = left / total;
  if (w * aspect >= h) return [...tiles(good.slice(0, cut), x, y, w * ratio, h, aspect), ...tiles(good.slice(cut), x + w * ratio, y, w * (1 - ratio), h, aspect)];
  return [...tiles(good.slice(0, cut), x, y, w, h * ratio, aspect), ...tiles(good.slice(cut), x, y + h * ratio, w, h * (1 - ratio), aspect)];
}
module.exports = { driveReading, driveHealth, startupInventory, volumes, scanSpace, tiles };
