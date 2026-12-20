'use strict';
const { spawn } = require('child_process');
const { createHash } = require('crypto');
const win = require('./win');
const leftovers = require('./leftovers');

const isEdgeStable = (a) => /^Microsoft Edge$/i.test(String(a.DisplayName || '').trim()) && /^Microsoft( Corporation)?$/i.test(String(a.Publisher || '').trim());

let cache = new Map();
const removed = new Map(); // name|version -> details of a program whose uninstaller was started (read before it ran, since the entry disappears)
async function list() {
  const script = `$ErrorActionPreference='Stop'; $k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; $e = @(foreach ($root in $k) { if (Test-Path -LiteralPath $root -ErrorAction Stop) { Get-ChildItem -LiteralPath $root -ErrorAction Stop | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction Stop } } }); $e = @($e | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName } | Select-Object DisplayName,Publisher,DisplayVersion,InstallDate,EstimatedSize,UninstallString,QuietUninstallString,InstallLocation,PSPath); [pscustomobject]@{ok=$true;entries=$e}`;
  let data = await win.psJson(script, { timeout: 60000 });
  if (data == null) {
    if (!win.isWin) return [];
    return { error: 'appsReadFailed' };
  }
  if (data.ok !== true || !Array.isArray(data.entries)) return { error: 'appsReadFailed' };
  data = data.entries;
  cache = new Map();
  const seen = new Set();
  const out = [];
  data.forEach((a) => {
    const edge = isEdgeStable(a);
    if ((!a.UninstallString && !edge) || seen.has(JSON.stringify([a.DisplayName, a.DisplayVersion]))) return;
    seen.add(JSON.stringify([a.DisplayName, a.DisplayVersion]));
    const id = 'app-' + createHash('sha256').update(JSON.stringify([a.PSPath, a.DisplayName, a.DisplayVersion, a.UninstallString])).digest('hex');
    cache.set(id, { cmd: a.UninstallString, regPath:a.PSPath, edge, meta: leftovers.metaOf(a), key: a.DisplayName + '|' + (a.DisplayVersion || '') });
    out.push({ id, name: a.DisplayName, publisher: a.Publisher || '', version: a.DisplayVersion || '', installDate: a.InstallDate || '', sizeKB: a.EstimatedSize || 0, ...(edge ? { uninstallAvailability: 'unverifiedEdge' } : {}) });
  });
  out.sort((x, y) => (y.sizeKB || 0) - (x.sizeKB || 0));
  return out;
}
function uninstall(id) {
  const e = cache.get(id);
  if (!e) return false;
  if (e.edge) return { ok: false, reason: 'unverifiedEdge' };
  // The string comes from the Windows uninstall registry of this PC (not from the UI).
  return new Promise((resolve) => {
    const child = spawn('cmd.exe', ['/c', 'start', '""', e.cmd], { windowsHide: true, detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
    child.once('error', () => resolve(false));
    child.once('exit', (code) => { if (code === 0) removed.set(e.key, e.meta); resolve(code === 0); });
  });
}
const removedMeta = (key) => removed.get(String(key)) || null;
function queueEntry(id) { const e = cache.get(id); return e && !e.edge ? e : null; }
function recordQueueRemoval(e) { if (e?.key && e.meta) removed.set(e.key, e.meta); }
module.exports = { list, uninstall, removedMeta, queueEntry, recordQueueRemoval };
