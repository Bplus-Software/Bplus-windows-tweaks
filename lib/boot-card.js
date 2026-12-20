'use strict';
const win = require('./win');

const isArabic = (tag) => typeof tag === 'string' && /^ar(?:[-_]|$)/i.test(tag);
const primaryTag = (s) => typeof s === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(s) ? s : '';
const cardLang = (setting, windowsLang) => ['en', 'ar'].includes(setting) ? setting : isArabic(windowsLang) ? 'ar' : 'en';
// The taskbar may reserve work-area space on any edge. Standard bottom taskbars
// end at the clock's locale-dependent side. Do not overlap bars that reserve
// space, or place a hidden bottom taskbar's card against the screen edge.
function position({ bounds, workArea }, clockLeft) {
  const wa = workArea;
  const gapX = Math.min(12, Math.floor(wa.width / 8));
  const width = Math.max(1, Math.min(440, wa.width - 2 * gapX));
  const barInset = wa.y + wa.height < bounds.y + bounds.height ? 0 : 48;
  const gapY = Math.min(wa.height > 160 ? 12 + barInset : 4, Math.floor(wa.height / 4));
  const height = Math.max(1, Math.min(352, wa.height - 2 * gapY));
  return { width, height, x: clockLeft ? wa.x + gapX : wa.x + wa.width - width - gapX,
    y: wa.y + wa.height - height - gapY };
}

const metric = (n, max) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= max ? n : null;
function device(raw) {
  return { windowsLang: primaryTag(raw?.Ui), cpuMHz: metric(raw?.CpuMHz, 20000), ramBytes: metric(raw?.RamBytes, Number.MAX_SAFE_INTEGER) };
}

async function readDevice(timeout = 2600) {
  if (!win.isWin) return device(null);
  // Bounded, local, read-only. No benchmark or performance rating at sign-in.
  // One failing query does not stop the other and never prevents the card.
  const script = "$ui=(Get-UICulture).Name; $cpu=$null; $ram=$null; " +
    "try { $cpu=(Get-CimInstance -ClassName Win32_Processor -Property MaxClockSpeed -ErrorAction Stop | Measure-Object -Property MaxClockSpeed -Maximum).Maximum } catch {}; " +
    "try { $ram=(Get-CimInstance -ClassName Win32_ComputerSystem -Property TotalPhysicalMemory -ErrorAction Stop | Select-Object -First 1).TotalPhysicalMemory } catch {}; " +
    '[pscustomobject]@{Ui=$ui;CpuMHz=$cpu;RamBytes=$ram}';
  return device(await win.psJson(script, { timeout }));
}

module.exports = { cardLang, isArabic, position, readDevice, device };
