'use strict';
const { spawn } = require('child_process');
const win = require('./win');
const leftovers = require('./leftovers');

let cache = new Map();
const removed = new Map(); // name|version -> details of a program whose uninstaller was started (read before it ran, since the entry disappears)
async function list() {
  const script = `$k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'; Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName } | Select-Object DisplayName,Publisher,DisplayVersion,InstallDate,EstimatedSize,UninstallString,QuietUninstallString,InstallLocation,PSChildName`;
  let data = await win.psJson(script, { timeout: 60000 });
  if (!data) return [];
  if (!Array.isArray(data)) data = [data];
  cache = new Map();
  const seen = new Set();
  const out = [];
  data.forEach((a, i) => {
    if (!a.UninstallString || seen.has(a.DisplayName + a.DisplayVersion)) return;
    seen.add(a.DisplayName + a.DisplayVersion);
    const id = 'app' + i;
    cache.set(id, { cmd: a.UninstallString, meta: leftovers.metaOf(a), key: a.DisplayName + '|' + (a.DisplayVersion || '') });
    out.push({ id, name: a.DisplayName, publisher: a.Publisher || '', version: a.DisplayVersion || '', installDate: a.InstallDate || '', sizeKB: a.EstimatedSize || 0 });
  });
  out.sort((x, y) => (y.sizeKB || 0) - (x.sizeKB || 0));
  return out;
}
function uninstall(id) {
  const e = cache.get(id);
  if (!e) return false;
  const cmd = e.cmd; removed.set(e.key, e.meta);
  // The string comes from the Windows uninstall registry of this PC (not from the UI).
  spawn('cmd.exe', ['/c', 'start', '""', cmd], { windowsHide: true, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  return true;
}
const removedMeta = (key) => removed.get(String(key)) || null;
module.exports = { list, uninstall, removedMeta };
