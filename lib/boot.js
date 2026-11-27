'use strict';
// Boot time popup helpers: reads Windows' own boot measurement (never invents a number) and picks heavy, non-essential startup items.
const win = require('./win');

const EVLOG = 'Microsoft-Windows-Diagnostics-Performance/Operational';
async function bootInfo() {
  const script = "$ErrorActionPreference='Stop'; $lb=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime; $e=Get-WinEvent -FilterHashtable @{LogName='" + EVLOG + "';Id=100} -MaxEvents 1; $x=[xml]$e.ToXml(); $bt=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'BootTime' }).'#text'; [pscustomobject]@{BootMs=[int64]$bt;Time=$e.TimeCreated.ToString('o');LastBoot=$lb.ToString('o')}";
  const r = await win.psJson(script, { timeout: 30000 });
  if (!r || !(r.BootMs > 0)) return null;
  const t = Date.parse(r.Time), lb = Date.parse(r.LastBoot);
  return { secs: Math.round(r.BootMs / 1000), time: t, fresh: !isNaN(t) && !isNaN(lb) && t >= lb - 60000 };
}

const NEVER = /defender|security|antivir|antimalware|realtek|nvidia|intel|amd|radeon|audio|touchpad|synaptics|elan|bluetooth|driver|ctfmon|igfx|bplus|b\+|windows|microsoft\s*(security|defender)|vpn|backup/i;
const HEAVY = /discord|steam|onedrive|teams|spotify|skype|epic|zoom|dropbox|googledrive|google drive|utorrent|bittorrent|whatsapp|telegram|ccleaner|java|updat|adobe|creative cloud|acrobat|origin|ubisoft|battle\.net|riot|opera|cortana|yourphone|phone link|onenote|slack|anydesk|teamviewer/i;
function suggest(list) {
  return (list || []).filter((e) => e.enabled && !NEVER.test(e.name + ' ' + e.command) && HEAVY.test(e.name + ' ' + e.command));
}
module.exports = { bootInfo, suggest };
