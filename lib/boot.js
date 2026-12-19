'use strict';
// Boot time popup helpers: reads Windows' own boot measurement (never invents a number) and picks heavy, non-essential startup items.
const win = require('./win');

const EVLOG = 'Microsoft-Windows-Diagnostics-Performance/Operational';
const RUN_NAME = 'BplusWindowsTweaksBootPopup';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const bootCommand = (exe) => '"' + exe + '" --boot-popup';
// The generic Startup list uses scope|name IDs. Hide only this per-user Run entry.
const isPopupRunEntry = (entry) => typeof entry?.id === 'string' && entry.id.toLowerCase() === ('HKCU|' + RUN_NAME).toLowerCase();

function parseBoot(raw, includePhases = false) {
  if (!raw || !raw.LastBoot) return { bootId: null, secs: null };
  const boot = Date.parse(raw.LastBoot);
  if (!Number.isFinite(boot)) return { bootId: null, secs: null };
  const eventBoot = Date.parse(raw.EventBoot);
  const ms = Number(raw.BootMs);
  // Compare the event's boot start, not when the event happened to be written.
  // This rejects late writes from an earlier boot and never substitutes an old reading.
  const secs = Number.isFinite(eventBoot) && Math.abs(eventBoot - boot) <= 60000 && Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round(ms / 1000)) : null;
  const out = { bootId: String(boot), secs };
  if (includePhases) {
    const phase = (v) => secs != null && v != null && /^\d+$/.test(String(v)) && Number(v) <= ms ? Math.round(Number(v) / 1000) : null;
    out.mainSecs = phase(raw.MainMs); out.postSecs = phase(raw.PostMs);
  }
  return out;
}

async function bootInfo(timeout = 4000, includePhases = false) {
  const script = "$ErrorActionPreference='Stop'; $lb=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime; $ms=$null; $bt=$null; $main=$null; $post=$null; try { " +
    "$e=Get-WinEvent -FilterHashtable @{LogName='" + EVLOG + "';Id=100} -MaxEvents 1 -ErrorAction Stop; $x=[xml]$e.ToXml(); " +
    "$ms=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'BootTime' }).'#text'; $main=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'MainPathBootTime' }).'#text'; $post=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'BootPostBootTime' }).'#text'; $bt=($x.Event.EventData.Data | Where-Object { $_.Name -eq 'BootStartTime' }).'#text'; " +
    "} catch {} ; [pscustomobject]@{BootMs=$ms;MainMs=$main;PostMs=$post;EventBoot=$bt;LastBoot=$lb.ToString('o')}";
  return parseBoot(await win.psJson(script, { timeout }), includePhases);
}

async function logonId() {
  const r = await win.run('whoami.exe', ['/logonid'], { timeout: 2500 });
  return r.ok ? (r.out.match(/\bS-1-5-5-\d+-\d+\b/i)?.[0] || null) : null;
}

function popupIdentity(bootId, sessionId) {
  if (sessionId && /^S-1-5-5-\d+-\d+$/i.test(sessionId)) return 'session-' + (bootId || 'unknown') + '-' + sessionId.toUpperCase();
  return null; // No session evidence: do not suppress another login using only kernel uptime.
}

async function waitForBoot({ read = bootInfo, session = logonId, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), isEnabled, lastShown, now = Date.now, delays = [0, 3000] }) {
  if (!isEnabled()) return null;
  const identifying = Promise.resolve().then(session).catch(() => null);
  let bootId = null;
  for (const delay of delays) {
    if (delay) await pause(delay);
    if (!isEnabled()) return null;
    let reading;
    try { reading = await read(); } catch (_) { continue; }
    if (!reading?.bootId) continue;
    bootId = reading.bootId;
    const identity = popupIdentity(bootId, await identifying);
    if (identity && identity === lastShown?.identity) return null;
    // A new sign-in on the same kernel boot still gets a card. Do not reuse
    // its old duration, including after hybrid startup or signing in again.
    if (bootId === lastShown?.bootId || now() - Number(bootId) > 600000) break;
    if (reading.secs != null) return isEnabled() ? { ...reading, identity } : null;
  }
  const identity = popupIdentity(bootId, await identifying);
  return isEnabled() && (!identity || identity !== lastShown?.identity) ? { bootId, identity, secs: null } : null;
}

function registrationState(raw, exe) {
  if (!raw || raw.ok !== true) return 'unknown';
  if (raw.command == null) return 'missing';
  if (typeof raw.command !== 'string' || raw.command.toLowerCase() !== bootCommand(exe).toLowerCase()) return 'mismatch';
  if (raw.approved != null && (!Number.isInteger(raw.approved) || raw.approved < 0 || raw.approved > 255)) return 'unknown';
  return raw.approved != null && (raw.approved & 1) ? 'disabled' : 'registered';
}

async function registration(exe) {
  if (!win.isWin) return 'notWindows';
  const runPath = RUN_KEY.replace(/^HKCU/, 'HKCU:');
  const script = "$ErrorActionPreference='Stop'; $command=$null; $approved=$null; " +
    `if (Test-Path -LiteralPath '${runPath}') { $command=(Get-Item -LiteralPath '${runPath}').GetValue('${RUN_NAME}') }; ` +
    `if (Test-Path -LiteralPath '${APPROVED_KEY}') { $v=(Get-Item -LiteralPath '${APPROVED_KEY}').GetValue('${RUN_NAME}'); if ($null -ne $v) { if ($v -is [byte[]] -and $v.Length) { $approved=[int]$v[0] } else { $approved='invalid' } } }; ` +
    '[pscustomobject]@{ok=$true;command=$command;approved=$approved}';
  return registrationState(await win.psJson(script, { timeout: 8000 }), exe);
}

async function setRegistration(exe, enabled) {
  if (!win.isWin) return { ok: false, status: 'notWindows' };
  if (enabled) await win.regSet(RUN_KEY, RUN_NAME, 'REG_SZ', bootCommand(exe));
  else await win.regDelete(RUN_KEY, RUN_NAME);
  const status = await registration(exe);
  // Preserve StartupApproved. If Windows disabled the entry, don't undo that choice.
  return { status, ok: enabled ? ['registered', 'disabled'].includes(status) : status === 'missing' };
}

const NEVER = /defender|security|antivir|antimalware|realtek|nvidia|intel|amd|radeon|audio|touchpad|synaptics|elan|bluetooth|driver|ctfmon|igfx|bplus|b\+|windows|microsoft\s*(security|defender)|vpn|backup/i;
const HEAVY = /discord|steam|onedrive|teams|spotify|skype|epic|zoom|dropbox|googledrive|google drive|utorrent|bittorrent|whatsapp|telegram|ccleaner|java|updat|adobe|creative cloud|acrobat|origin|ubisoft|battle\.net|riot|opera|cortana|yourphone|phone link|onenote|slack|anydesk|teamviewer/i;
function suggest(list) {
  return (list || []).filter((e) => e.enabled && !NEVER.test(e.name + ' ' + e.command) && HEAVY.test(e.name + ' ' + e.command));
}
module.exports = { bootInfo, parseBoot, waitForBoot, logonId, popupIdentity, registrationState, registration, setRegistration, bootCommand, isPopupRunEntry, suggest };
