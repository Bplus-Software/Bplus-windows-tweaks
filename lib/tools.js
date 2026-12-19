'use strict';
const pawnio = require('./pawnio');
// Services, scheduled tasks, game mode, winget updates, context menu, disk health, network, disk map, wipe free space.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const win = require('./win');
const opt = require('./optimize');
const svc = require('./svc');

const psq = (x) => String(x).replace(/'/g, "''");
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// ---------------- Services ----------------
// Anything not in SAFE or CAREFUL is "protected": shown, never changeable.
const SAFE = new Set(['Fax', 'MapsBroker', 'RetailDemo', 'WMPNetworkSvc', 'XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc', 'DiagTrack', 'dmwappushservice', 'lfsvc', 'RemoteRegistry', 'TabletInputService', 'wisvc', 'WalletService', 'PhoneSvc', 'SEMgrSvc', 'icssvc']);
const CAREFUL = new Set(['SysMain', 'WSearch', 'Spooler', 'WerSvc', 'PcaSvc', 'DoSvc', 'bthserv', 'BthAvctpSvc', 'WbioSrvc', 'SSDPSRV', 'upnphost', 'stisvc', 'workfolderssvc']);
// Services with a plain-language reason (i18n key sv_<name>). Update, BITS, Themes and the like stay Protected on purpose.
const hasReason = (n) => SAFE.has(n) || CAREFUL.has(n);
function classify(name) {
  if (/_[0-9a-f]{4,}$/i.test(name)) return 'protected'; // per-user service instances
  if (SAFE.has(name)) return 'safe';
  if (CAREFUL.has(name)) return 'careful';
  return 'protected';
}
async function servicesList() {
  const l = await win.psJson(`Get-CimInstance Win32_Service | Select-Object Name,DisplayName,StartMode,State`, { timeout: 60000 });
  if (!l) return [];
  return arr(l).map((s) => ({ name: s.Name, display: s.DisplayName, mode: String(s.StartMode || '').toLowerCase(), state: s.State, tag: classify(s.Name), reason: hasReason(s.Name) }))
    .sort((a, b) => ({ safe: 0, careful: 1, protected: 2 }[a.tag] - { safe: 0, careful: 1, protected: 2 }[b.tag]) || a.display.localeCompare(b.display));
}
// Turn a service off or back on. Uses the shared helper: the startup type is set first, the service is started and the result is read back from Windows.
// Returns { ok, error, steps, type, state }. "error" is the real text from Windows, never a guess.
async function serviceSet(dataDir, name, mode, ctx) {
  if (!svc.NAME.test(name)) return { ok: false };
  if (classify(name) === 'protected') return { ok: false, protected: true };
  if (!['disabled', 'manual'].includes(mode)) return { ok: false };
  const cur = await svc.info(name, ctx);
  if (!cur.exists) return { ok: false, error: 'service not found', steps: [{ k: 'svcMissing', ok: false, p: { n: name } }] };
  if (mode === 'disabled') {
    const r = await svc.disable(name, ctx);
    if (r.ok && cur.type !== 'disabled') opt.recordUndo(dataDir, 'svc:' + name, [{ type: 'svc', name, prev: cur.type }]);
    return { ok: r.ok, steps: r.steps, type: r.type, state: r.state, error: r.ok ? '' : svc.det({ ok: false, code: r.code, err: (r.steps.find((x) => !x.ok) || {}).detail || '' }), canUndo: r.ok && cur.type !== 'disabled', prev: cur.type };
  }
  // turn on: go back to the type saved before it was turned off (the last saved entry for this service), else Windows' default
  let want = null;
  try { const u = opt.readUndo(dataDir).filter((x) => x.id === 'svc:' + name).pop(); const o = u && u.ops && u.ops.find((x) => x.type === 'svc'); if (o && o.prev && o.prev !== 'disabled') want = o.prev; } catch (e) {}
  const r = await svc.enable(name, want, ctx, { startNow: true });
  const bad = r.steps.find((x) => !x.ok);
  return { ok: r.ok, steps: r.steps, type: r.type, state: r.state, error: r.ok ? '' : svc.det({ ok: false, code: r.code, err: bad ? bad.detail : '' }) };
}

// ---------------- Scheduled tasks ----------------
const TELEMETRY = [
  ['\\Microsoft\\Windows\\Application Experience\\', 'Microsoft Compatibility Appraiser'],
  ['\\Microsoft\\Windows\\Application Experience\\', 'ProgramDataUpdater'],
  ['\\Microsoft\\Windows\\Customer Experience Improvement Program\\', 'Consolidator'],
  ['\\Microsoft\\Windows\\Customer Experience Improvement Program\\', 'UsbCeip'],
  ['\\Microsoft\\Windows\\Feedback\\Siuf\\', 'DmClient'],
  ['\\Microsoft\\Windows\\Feedback\\Siuf\\', 'DmClientOnScenarioDownload']
];
const isTel = (p, n) => TELEMETRY.some(([tp, tn]) => tp.toLowerCase() === p.toLowerCase() && tn.toLowerCase() === n.toLowerCase());
function taskClass(p, n) { if (isTel(p, n)) return 'safe'; if (!/^\\Microsoft\\/i.test(p)) return 'careful'; return 'protected'; }
async function tasksList() {
  const l = await win.psJson(`Get-ScheduledTask | Where-Object { $_.State -ne 'Disabled' } | Select-Object TaskPath,TaskName,@{n='State';e={[string]$_.State}}`, { timeout: 60000 });
  return arr(l).map((t) => ({ path: t.TaskPath, name: t.TaskName, state: t.State, tag: taskClass(t.TaskPath, t.TaskName) }))
    .filter((t) => t.tag !== 'protected').sort((a, b) => (a.tag === b.tag ? a.name.localeCompare(b.name) : a.tag === 'safe' ? -1 : 1));
}
async function taskDisable(dataDir, p, n) {
  if (typeof p !== 'string' || typeof n !== 'string' || taskClass(p, n) === 'protected') return { ok: false };
  const r = await win.ps(`Disable-ScheduledTask -TaskPath '${psq(p)}' -TaskName '${psq(n)}' -ErrorAction Stop | Out-Null`);
  if (r.ok) opt.recordUndo(dataDir, 'task:' + n, [{ type: 'task', path: p, name: n }]);
  return { ok: r.ok };
}

// ---------------- Game mode ----------------
const NEVER_CLOSE = new Set(['explorer', 'dwm', 'winlogon', 'csrss', 'services', 'lsass', 'svchost', 'system', 'idle', 'taskmgr', 'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'sihost', 'ctfmon', 'fontdrvhost', 'msmpeng', 'securityhealthsystray', 'applicationframehost', 'systemsettings', 'bplus windows tweaks', 'b+ windows tweaks', 'electron']);
async function gameApps() {
  const l = await win.psJson(`Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object Id,ProcessName,MainWindowTitle,@{n='Path';e={$_.Path}},@{n='MB';e={[math]::Round($_.WorkingSet64/1MB)}}`, { timeout: 30000 });
  return arr(l).filter((p) => p.Path && !NEVER_CLOSE.has(String(p.ProcessName).toLowerCase()) && !/\\Windows\\/i.test(p.Path) && p.Id !== process.pid)
    .map((p) => ({ id: p.Id, name: p.ProcessName, title: String(p.MainWindowTitle).slice(0, 80), path: p.Path, mb: p.MB })).sort((a, b) => b.mb - a.mb);
}
let gameState = null;
async function gameStart(dataDir, ids, power, onProgress = () => {}) {
  const cur = await gameApps();
  const chosen = cur.filter((p) => ids.includes(p.id));
  const closed = [];
  let k = 0;
  for (const p of chosen) {
    onProgress({ text: p.title || p.name, pct: k++ / Math.max(1, chosen.length) });
    const r = await win.ps(`$p=Get-Process -Id ${parseInt(p.id, 10)} -ErrorAction Stop; if($p.ProcessName -eq '${psq(p.name)}'){ if($p.CloseMainWindow()){ if(-not $p.WaitForExit(6000)){ 'stuck' } else { 'closed' } } else { 'nowin' } }`);
    if (/closed/.test(r.out)) closed.push({ name: p.name, path: p.path });
  }
  let prevScheme = null;
  if (power) { const ops = []; if (await opt.setScheme(ops, opt.HIGH)) { prevScheme = ops[0] && ops[0].prev; opt.recordUndo(dataDir, 'game:power', ops); } } // also in the undo list, so the old power plan can be put back even after a restart
  gameState = { closed, prevScheme, ts: Date.now() };
  return { closed: closed.length, asked: chosen.length, power: !!prevScheme };
}
async function gameStop() {
  if (!gameState) return { ok: false, none: true };
  const g = gameState; gameState = null;
  let schemeOk = true; if (g.prevScheme) { const r = await win.run('powercfg.exe', ['/setactive', g.prevScheme]); schemeOk = r.ok; }
  let n = 0;
  for (const c of g.closed) { try { if (fs.existsSync(c.path)) { spawn(c.path, [], { detached: true, stdio: 'ignore' }).unref(); n++; } } catch (e) {} }
  return { ok: schemeOk, reopened: n, schemeOk };
}
const gameActive = () => !!gameState;

// ---------------- Software updates (winget) ----------------
const WG_ID = /^[A-Za-z0-9][A-Za-z0-9.\-_+]{1,120}$/;
function parseWinget(out) {
  const lines = out.replace(/\r/g, '').split('\n');
  const hi = lines.findIndex((l) => /^Name\s+Id\s+Version\s+Available/.test(l));
  if (hi < 0) return [];
  const h = lines[hi];
  const c = { id: h.indexOf('Id'), ver: h.indexOf('Version'), av: h.indexOf('Available'), src: h.indexOf('Source') };
  const res = [];
  for (const l of lines.slice(hi + 2)) {
    if (!l.trim() || /^\d+ upgrades? available/i.test(l.trim()) || /^The following/.test(l)) continue;
    if (l.length < c.av) continue;
    const id = l.slice(c.id, c.ver).trim();
    if (!WG_ID.test(id)) continue;
    res.push({ name: l.slice(0, c.id).trim(), id, version: l.slice(c.ver, c.av).trim(), available: l.slice(c.av, c.src > 0 ? c.src : undefined).trim() });
  }
  return res;
}
// WinGet can redraw progress with VT escapes and carriage returns. Keep the native
// amounts verbatim: a percentage derived from rounded MB is explicitly approximate.
function wingetText(line) {
  return String(line || '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x09\x0b-\x0c\x0e-\x1f\x7f]/g, '').replace(/[\u2580-\u259f\u2800-\u28ff]/g, '').replace(/https?:\/\/[^\s)]+/gi, '[URL]').trim();
}
const wingetCode = (code) => Number.isInteger(code) ? '0x' + (code >>> 0).toString(16).toUpperCase().padStart(8, '0') : code || '';
async function wingetList() {
  const r = await win.run('winget.exe', ['upgrade', '--accept-source-agreements', '--disable-interactivity'], { timeout: 120000 });
  if (r.code === 'ENOENT') return { missing: true, items: [] };
  const code = wingetCode(r.code), text = wingetText(r.out);
  if (code === '0x8A15002B') return { items: [] }; // no applicable update, not a failed source query
  const items = r.ok ? parseWinget(text) : [];
  if (items.length || (r.ok && /^(?:No (?:available|applicable) (?:upgrade|update)s? found|No installed package found matching input criteria|0 upgrades? available)\.?\s*$/im.test(text))) return { items };
  return { error: 'swListFailed', code: r.ok ? '' : code, detail: wingetText(r.err || r.out).split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 300) };
}
function wingetProgress(line, phase) {
  const text = wingetText(line);
  if (!text || /^[\s\-\\|/]+$/.test(text)) return null;
  const amount = text.match(/^(\d+(?:[.,]\d+)?\s*[KMGT]?i?B(?:ytes?)?)\s*\/\s*(\d+(?:[.,]\d+)?\s*[KMGT]?i?B(?:ytes?)?)$/i);
  if (amount) {
    const bytes = (str) => {
      const fields = /^(\d+(?:[.,]\d+)?)\s*([KMGT]?)/i.exec(str);
      return Number(fields[1].replace(',', '.')) * 1024 ** (' KMGT'.indexOf(fields[2].toUpperCase() || ' '));
    };
    const got = bytes(amount[1]), total = bytes(amount[2]);
    const estimate = phase === 'download' && total > 0 && got <= total ? Math.min(99, Math.round(100 * got / total)) : undefined;
    return { phase, amount: `${amount[1]} / ${amount[2]}`, ...(estimate != null ? { estimate } : {}) };
  }
  const pct = text.match(/^(\d{1,3})\s*%$/);
  if (pct && +pct[1] <= 100) return { phase, pct: +pct[1] };
  if (/^Downloading\b/i.test(text)) return { phase: 'download' };
  if (/^Successfully verified installer hash\b|^Verifying installer\b/i.test(text)) return { phase: 'verify', text };
  if (/^Starting package install\b|^Installing package\b|^Starting install\b/i.test(text)) return { phase: 'install', text };
  if (/^Found\b|^This application is licensed\b|^Microsoft is not responsible\b|^The following dependencies\b/i.test(text)) return { phase: 'preparing', text };
  return { phase, text: text.slice(0, 300) };
}
async function wingetUpgrade(id, onProgress = () => {}) {
  if (!WG_ID.test(id)) return { ok: false, status: 'failed', code: 'BAD_ID' };
  let phase = 'starting', last = '', lastErr = '';
  onProgress({ phase });
  const r = await win.stream('winget.exe', ['upgrade', '--id', id, '--exact', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'], (line, channel) => {
    const update = wingetProgress(line, phase);
    if (!update) return;
    phase = update.phase;
    if (update.text) { last = update.text; if (channel === 'stderr') lastErr = last; }
    // A localized/unrecognized line still carries native evidence but cannot invent a phase.
    onProgress(update);
  }, { timeout: 1800000 });
  const code = wingetCode(r.code);
  const status = r.ok ? 'done' : ({ '0x8A15002B': 'noUpdate', '0x8A150109': 'restart', '0x8A15010A': 'restartRetry', '0x8A15010B': 'restarting', 'ENOENT': 'missing', 'TIMEOUT': 'timeout' })[code] || 'failed';
  return { ok: r.ok, status, code: r.ok ? '' : code, msg: (lastErr || wingetText(r.err) || last).slice(0, 300) };
}

// ---------------- Drive optimize (SSD TRIM or HDD defrag), with live progress ----------------
// /O = Windows picks the right action for the media: retrim for SSD, defrag for HDD (never /D on an SSD)
async function optimizeDrive(onProgress = () => {}, letter = 'C:', mode = 'quick') {
  if (!/^[A-Za-z]:$/.test(letter)) return { ok: false, msg: 'Bad drive letter' };
  const L = letter.toUpperCase();
  const drv = (await driveList().catch(() => [])).find((d) => String(d.letter).toUpperCase() === L) || {};
  const media = drv.media || 'Unknown';
  const full = mode === 'full' && media === 'HDD';   // full defrag only ever on a confirmed HDD
  const plan = full ? [['/D', '/U', '/V'], ['/X', '/U', '/V']] : [['/O', '/U', '/V']];
  const t0 = Date.now(); const ops = []; let before = null, after = null;
  if (media !== 'SSD') { onProgress({ text: 'Measuring fragmentation...' }); const f = await fragmentation(L); before = f.pct != null ? f.pct : null; }
  for (const a of plan) {
    const lines = []; const o0 = Date.now();
    onProgress({ text: 'defrag ' + L + ' ' + a[0] + ' ...' });
    const r = await win.stream('defrag.exe', [L, ...a], (line) => {
      lines.push(line); const m = line.match(/(\d{1,3})\s*%/);
      onProgress({ text: line.slice(0, 120), pct: m ? Math.min(1, +m[1] / 100) : undefined });
    }, { timeout: 14400000 });
    ops.push({ cmd: 'defrag.exe ' + L + ' ' + a.join(' '), exit: r.code, ok: r.ok, secs: Math.round((Date.now() - o0) / 1000), lines: lines.length, tail: lines.slice(-12) });
    if (!r.ok) break;
  }
  if (media !== 'SSD') { const f = await fragmentation(L); after = f.pct != null ? f.pct : null; }
  const bad = ops.find((o) => !o.ok);
  const joined = ops.map((o) => o.tail.join(' ')).join(' ');
  return { ok: !bad, letter: L, media, mode: full ? 'full' : 'quick', ops, before, after, secs: Math.round((Date.now() - t0) / 1000), retrim: /trim/i.test(joined), needsAdmin: !!bad && /access|administrator|0x8900/i.test(joined), msg: bad ? 'Windows reported an error (exit ' + bad.exit + ')' : 'Windows finished (exit 0)' };
}

// ---------------- Free RAM: trim working sets (no app is closed) ----------------
// EmptyWorkingSet asks Windows to move a process's idle pages to the standby list. The app keeps running; pages come back on demand.
async function freeRam() {
  const script = "$ErrorActionPreference='SilentlyContinue'; Add-Type -Namespace B -Name M -MemberDefinition '[DllImport(\"psapi.dll\")] public static extern bool EmptyWorkingSet(IntPtr h);'; " +
    "$os={ (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1024 }; $b=& $os; $n=0; foreach($p in Get-Process){ if($p.Id -gt 4 -and $p.Handle){ if([B.M]::EmptyWorkingSet($p.Handle)){ $n++ } } }; Start-Sleep -Milliseconds 800; $a=& $os; [pscustomobject]@{Before=$b;After=$a;Count=$n}";
  const r = await win.psJson(script, { timeout: 60000 });
  if (!r) return { ok: false, msg: 'Could not free memory' };
  return { ok: true, before: r.Before, after: r.After, freed: Math.max(0, r.After - r.Before), count: r.Count };
}

// ---------------- Context menu ----------------
const BLOCKED = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Blocked';
const CLSID_RE = /^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$/;
async function ctxList() {
  const raw = await win.psJson(`$out=@(); foreach($b in '*','Directory','Directory\\Background','AllFilesystemObjects'){ $p='Registry::HKEY_CLASSES_ROOT\\' + $b + '\\shellex\\ContextMenuHandlers'; if(Test-Path -LiteralPath $p){ foreach($k in Get-ChildItem -LiteralPath $p){ $d=(Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction SilentlyContinue).'(default)'; $out += [pscustomobject]@{Where=$b;Name=$k.PSChildName;Def=[string]$d} } } }; $out`, { timeout: 60000 });
  const rows = arr(raw).map((r) => { const clsid = CLSID_RE.test(String(r.Def).trim()) ? String(r.Def).trim() : (CLSID_RE.test(r.Name) ? r.Name : null); return { where: r.Where, name: r.Name, clsid }; }).filter((r) => r.clsid);
  const uniq = [...new Set(rows.map((r) => r.clsid.toLowerCase()))];
  const labels = {};
  if (uniq.length) {
    const lab = await win.psJson(`foreach($id in @(${uniq.map((u) => `'${u}'`).join(',')})){ [pscustomobject]@{Id=$id;Label=[string](Get-ItemProperty -LiteralPath ('Registry::HKEY_CLASSES_ROOT\\CLSID\\' + $id) -ErrorAction SilentlyContinue).'(default)'} }`, { timeout: 60000 });
    for (const l of arr(lab)) if (l.Label) labels[String(l.Id).toLowerCase()] = l.Label;
  }
  const blocked = (await win.regQuery(BLOCKED)) || {};
  const blockedSet = new Set(Object.keys(blocked).map((k) => k.toLowerCase()));
  const seen = new Set(); const res = [];
  for (const r of rows) {
    const k = r.clsid.toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    const label = labels[k];
    res.push({ clsid: r.clsid, name: label && label !== r.name ? label + ' (' + r.name + ')' : r.name, where: r.where, blocked: blockedSet.has(k) });
  }
  return res.sort((a, b) => a.name.localeCompare(b.name));
}
async function ctxSet(dataDir, clsid, block) {
  if (!CLSID_RE.test(clsid)) return { ok: false };
  const ops = [];
  if (block) { const ok = await opt.setReg(ops, BLOCKED, clsid, 'REG_SZ', 'B+ Windows Tweaks'); if (!ok) return { ok: false }; opt.recordUndo(dataDir, 'ctx:' + clsid, ops); return { ok: true }; }
  const r = await win.regDelete(BLOCKED, clsid);
  return { ok: r };
}

// ---------------- Disk health (read-only) ----------------
async function diskHealth() {
  const l = await win.psJson(`Get-PhysicalDisk | ForEach-Object { $r=$_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue; [pscustomobject]@{Name=$_.FriendlyName;Type=[string]$_.MediaType;Bus=[string]$_.BusType;Size=$_.Size;Health=[string]$_.HealthStatus;Op=[string]$_.OperationalStatus;Temp=$r.Temperature;Wear=$r.Wear;Hours=$r.PowerOnHours;ReadErr=$r.ReadErrorsTotal;WriteErr=$r.WriteErrorsTotal} }`, { timeout: 60000 });
  return arr(l);
}

// ---------------- Network ----------------
const DNS = { cloudflare: ['1.1.1.1', '1.0.0.1'], google: ['8.8.8.8', '8.8.4.4'], quad9: ['9.9.9.9', '149.112.112.112'], auto: null };
async function netInfo() {
  const l = await win.psJson(`Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { [pscustomobject]@{Index=$_.ifIndex;Name=$_.Name;Dns=@((Get-DnsClientServerAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4).ServerAddresses);Static=[bool]((Get-ItemProperty -LiteralPath ('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\' + $_.InterfaceGuid) -ErrorAction SilentlyContinue).NameServer)} }`, { timeout: 30000 });
  return arr(l).map((a) => ({ index: a.Index, name: a.Name, dns: arr(a.Dns), isStatic: !!a.Static }));
}
async function dnsSet(dataDir, preset) {
  if (!Object.prototype.hasOwnProperty.call(DNS, preset)) return { ok: false };
  const ads = await netInfo(); let n = 0;
  for (const a of ads) {
    const cmd = DNS[preset] ? `Set-DnsClientServerAddress -InterfaceIndex ${parseInt(a.index, 10)} -ServerAddresses ('${DNS[preset].join("','")}')` : `Set-DnsClientServerAddress -InterfaceIndex ${parseInt(a.index, 10)} -ResetServerAddresses`;
    const r = await win.ps(cmd + ' -ErrorAction Stop');
    if (r.ok) { n++; opt.recordUndo(dataDir, 'dns:' + a.name, [{ type: 'dns', index: a.index, prev: a.isStatic ? a.dns : [] }]); }
  }
  await win.run('ipconfig.exe', ['/flushdns']);
  return { ok: n > 0 && n === ads.length, adapters: n, failed: ads.length - n };
}
async function dnsFlush() { const r = await win.run('ipconfig.exe', ['/flushdns']); return { ok: !!r.ok }; }
async function netReset(onProgress = () => {}) {
  onProgress({ text: '1/3 Flushing DNS cache', pct: 0 });
  const a = await win.run('ipconfig.exe', ['/flushdns']);
  onProgress({ text: '2/3 Resetting Winsock', pct: 0.33 });
  const b = await win.run('netsh.exe', ['winsock', 'reset']);
  onProgress({ text: '3/3 Resetting TCP/IP', pct: 0.66 });
  const c = await win.run('netsh.exe', ['int', 'ip', 'reset']);
  onProgress({ text: 'Done', pct: 1 });
  return { ok: a.ok && b.ok && c.ok, needsAdmin: !(b.ok && c.ok) };
}

// ---------------- Disk map (read-only) ----------------
async function dirSize(p, deadline, state) {
  let total = 0;
  const stack = [p];
  while (stack.length) {
    if (Date.now() > deadline) { state.partial = true; break; }
    const d = stack.pop();
    let ents;
    try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
    await Promise.all(ents.map(async (e) => {
      const f = path.join(d, e.name);
      if (e.isSymbolicLink()) return;
      if (e.isDirectory()) stack.push(f);
      else if (e.isFile()) { try { total += (await fs.promises.stat(f)).size; } catch (x) {} }
    }));
  }
  return total;
}
async function diskMap(dir, budgetMs = 60000) {
  if (typeof dir !== 'string' || !/^[A-Za-z]:\\/.test(dir)) return { error: 'bad path' };
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return { error: 'cannot read' }; }
  const deadline = Date.now() + budgetMs; const out = []; let partial = false; let files = 0;
  const dirs = ents.filter((e) => e.isDirectory() && !e.isSymbolicLink());
  const per = Math.max(3000, Math.floor(budgetMs / Math.max(1, dirs.length)));
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isFile()) { try { files += (await fs.promises.stat(f)).size; } catch (x) {} }
  }
  for (const e of dirs) {
    const st = { partial: false };
    const size = await dirSize(path.join(dir, e.name), Math.min(deadline, Date.now() + per * 3), st);
    if (st.partial) partial = true;
    out.push({ name: e.name, path: path.join(dir, e.name), size, partial: st.partial });
  }
  out.sort((a, b) => b.size - a.size);
  return { dir, items: out.slice(0, 60), filesHere: files, partial };
}

// ---------------- Wipe free space (cipher /w) ----------------
let wipeProc = null;
function wipeStart(letter, onDone) {
  if (!/^[A-Za-z]$/.test(letter) || !win.isWin || wipeProc) return false;
  wipeProc = spawn('cipher.exe', ['/w:' + letter.toUpperCase() + ':\\'], { windowsHide: true });
  wipeProc.on('exit', (code) => { wipeProc = null; onDone && onDone(code); });
  wipeProc.on('error', () => { wipeProc = null; onDone && onDone(-1); });
  return true;
}
function wipeStop() { if (wipeProc) { try { wipeProc.kill(); } catch (e) {} wipeProc = null; return true; } return false; }
const wipeRunning = () => !!wipeProc;

module.exports = { freeRam, optimizeDrive, hasReason, classify, servicesList, serviceSet, taskClass, tasksList, taskDisable, gameApps, gameStart, gameStop, gameActive, parseWinget, wingetList, wingetProgress, wingetUpgrade, ctxList, ctxSet, diskHealth, DNS, netInfo, dnsSet, netReset, diskMap, wipeStart, wipeStop, wipeRunning, CLSID_RE };

// ---------------- CPU / system temperature (no driver, no admin when Windows exposes it) ----------------
// Windows only reports what the PC's firmware publishes as ACPI thermal zones. Many laptops expose one; many desktops expose none.
async function cpuTemp() {
  // 1) read-only look at HWiNFO / Core Temp shared memory (only exists while one of them is running); 2) ACPI thermal zone (no driver).
  // Start the PawnIO reader at the same time as the shared-memory look so the first number is not delayed by the slower step.
  const acpiP = win.psJson("$z=@(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction SilentlyContinue | Select-Object Name,Temperature,HighPrecisionTemperature); if(-not $z.Count){ $z=@(Get-CimInstance -Namespace root/wmi MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{Name=$_.InstanceName;Temperature=[math]::Round($_.CurrentTemperature/10)} }) }; $z", { timeout: 15000 }).catch(() => null); // started now, in parallel, so a failed first source does not add a second wait
  const pioP = pawnio.status().then((ps) => (ps.installed ? pawnio.readLive() : null)).catch(() => null);
  const sm = await win.psJson(SM_SCRIPT, { timeout: 15000 });
  const hint = sm ? (sm.hwRun && !sm.hwMap ? 'hwinfo-off' : sm.ctRun && !sm.ctMap ? 'coretemp-off' : null) : null;
  if (sm && sm.src && sm.c > 0 && sm.c < 125) return { ok: true, c: Math.round(sm.c), src: sm.src, label: sm.label || '' };
  // 3) PawnIO driver, only when the user installed it from the app.
  let pioHint = null;
  try { const pr = await pioP; if (pr && pr.ok) return { ok: true, c: Math.round(pr.c), src: 'pawnio' }; if (pr) pioHint = pr.err === 'access' ? 'pawnio-admin' : null; } catch (e) {}
  const r = await acpiP;
  const zones = (r == null ? [] : Array.isArray(r) ? r : [r]).map((z) => ({ name: String(z.Name || ''), c: Math.round((z.HighPrecisionTemperature ? z.HighPrecisionTemperature / 10 : z.Temperature) - 273.15) })).filter((z) => z.c > 0 && z.c < 120);
  if (!zones.length) return { ok: false, hint: hint || pioHint || null };
  return { ok: true, c: Math.max(...zones.map((z) => z.c)), src: 'acpi', zones };
}
// Read-only: opens the other program's shared memory for reading, never writes, no driver, no admin.
// HWiNFO layout (header strides, "HWiS" signature, reading type 1 = temperature) and Core Temp layout (CoreTempMappingObjectEx) are from their public documentation.
const SM_SCRIPT = String.raw`$ErrorActionPreference='SilentlyContinue'
$R=[System.IO.MemoryMappedFiles.MemoryMappedFileRights]::Read; $A=[System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read
function Op($n){ try{ [System.IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting($n,[System.IO.MemoryMappedFiles.MemoryMappedFileOptions]::None,$R) }catch{ $null } }
function Str($v,$p,$n){ $sb=New-Object System.Text.StringBuilder; for($i=0;$i -lt $n;$i++){ $b=$v.ReadByte($p+$i); if($b -eq 0){break}; [void]$sb.Append([char]$b) }; $sb.ToString() }
$o=[ordered]@{src=$null;c=0;label='';hwRun=$false;ctRun=$false;hwMap=$false;ctMap=$false}
$o.hwRun=[bool](Get-Process -Name 'HWiNFO64','HWiNFO32','HWiNFO64A','HWiNFO' -ErrorAction SilentlyContinue)
$o.ctRun=[bool](Get-Process -Name 'Core Temp','Core Temp 64','CoreTemp' -ErrorAction SilentlyContinue)
$m=Op 'Global\HWiNFO_SENS_SM2'
if($m){ try{
  $v=$m.CreateViewAccessor(0,0,$A)
  if((Str $v 0 4) -eq 'HWiS'){
    $o.hwMap=$true
    $poll=$v.ReadInt64(12); $now=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    if([math]::Abs($now-$poll) -lt 180){
      $so=$v.ReadUInt32(20); $ss=$v.ReadUInt32(24); $ro=$v.ReadUInt32(32); $rs=$v.ReadUInt32(36); $rc=$v.ReadUInt32(40)
      $cands=@()
      for($i=0;$i -lt $rc -and $i -lt 4000;$i++){
        $p=$ro+$i*$rs
        if($v.ReadUInt32($p) -ne 1){continue}
        $si=$v.ReadUInt32($p+4); $grp=Str $v ($so+$si*$ss+8) 128
        if($grp -notlike 'CPU*'){continue}
        $val=$v.ReadDouble($p+284); if($val -le 1 -or $val -ge 125){continue}
        $cands+=[pscustomobject]@{L=(Str $v ($p+12) 128);V=$val}
      }
      $pick=$null
      foreach($pat in 'CPU Package','CPU (Tctl/Tdie)','CPU Die (average)','Core Max','Tctl','Tdie'){ $pick=$cands | Where-Object { $_.L -like ('*'+$pat+'*') } | Select-Object -First 1; if($pick){break} }
      if(-not $pick){ $pick=$cands | Where-Object { $_.L -like '*Core*' } | Sort-Object V -Descending | Select-Object -First 1 }
      if($pick){ $o.src='hwinfo'; $o.c=[double]$pick.V; $o.label=$pick.L }
    }
  }
  $v.Dispose() }catch{} ; $m.Dispose() }
if(-not $o.src){
  $m=Op 'CoreTempMappingObjectEx'; if(-not $m){ $m=Op 'Global\CoreTempMappingObjectEx' }
  if($m){ try{
    $v=$m.CreateViewAccessor(0,0,$A)
    $cc=$v.ReadUInt32(1536); $pc=$v.ReadUInt32(1540)
    if($cc -gt 0 -and $cc -le 256 -and $pc -gt 0 -and $pc -le 128){
      $o.ctMap=$true; $n=[math]::Min(256,$cc*$pc); $fah=$v.ReadByte(2684); $dl=$v.ReadByte(2685); $best=0
      for($i=0;$i -lt $n;$i++){ $t=[double]$v.ReadSingle(1544+4*$i); if($fah -eq 1){$t=($t-32)/1.8}; if($dl -eq 1){ $tj=$v.ReadUInt32(1024+4*[math]::Floor($i/$cc)); $t=$tj-$t }; if($t -gt $best -and $t -lt 125){$best=$t} }
      if($best -gt 1){ $o.src='coretemp'; $o.c=$best; $o.label='Core Temp (hottest core)' }
    }
    $v.Dispose() }catch{} ; $m.Dispose() }
}
[pscustomobject]$o`;
// Live refresh (every 5 s): after a first full look, only ask the source that worked last time; look at all sources again every 12th read.
let lastSrc = null; let liveN = 0;
async function cpuTempLive() {
  liveN++;
  if (lastSrc && liveN % 12 !== 0) {
    if (lastSrc === 'pawnio') { const r = await pawnio.readLive(); if (r && r.ok) return { ok: true, c: Math.round(r.c), src: 'pawnio' }; }
    else if (lastSrc === 'hwinfo' || lastSrc === 'coretemp') { const sm = await win.psJson(SM_SCRIPT, { timeout: 15000 }); if (sm && sm.src === lastSrc && sm.c > 0 && sm.c < 125) return { ok: true, c: Math.round(sm.c), src: sm.src, label: sm.label || '' }; }
  }
  const r = await cpuTemp(); lastSrc = r && r.ok ? r.src : null; return r;
}
// Cache + in-flight sharing: the app pre-reads at start, so the dashboard's first request gets the result at once.
let tcache = null, tflight = null;
function cpuTempFast() {
  if (tcache && (Date.now() - tcache.at < 3000 || (!tcache.used && Date.now() - tcache.at < 20000))) { tcache.used = true; return Promise.resolve(tcache.r); }
  if (tflight) return tflight;
  const t0 = Date.now();
  tflight = cpuTempLive().then((r) => { tcache = { at: Date.now(), r }; module.exports.tempTimings.push({ src: r && r.ok ? r.src : 'none', ms: Date.now() - t0 }); if (module.exports.tempTimings.length > 20) module.exports.tempTimings.shift(); return r; }).finally(() => { tflight = null; });
  return tflight;
}
module.exports.tempTimings = []; // last reads: { src, ms } (for the log; never shown as a promise)
module.exports.cpuTempFast = cpuTempFast;
module.exports.dnsFlush = dnsFlush;
module.exports.cpuTemp = cpuTemp;
module.exports.cpuTempLive = cpuTempLive;

// ---------------- Bad sectors: health check + optional chkdsk /r ----------------
// Software cannot repair a physically damaged sector. chkdsk /r only finds unreadable sectors and tells the file system not to use them.
const DRIVE_RE = /^[A-Za-z]:$/;
async function fixedDrives() {
  const r = await win.psJson("Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName,Size", { timeout: 20000 });
  return (r == null ? [] : Array.isArray(r) ? r : [r]).map((d) => ({ letter: d.DeviceID, label: d.VolumeName || '', size: d.Size || 0, system: String(d.DeviceID).toUpperCase() === String(process.env.SystemDrive || 'C:').toUpperCase() }));
}
async function badHealth(letter) {
  if (!DRIVE_RE.test(letter || '')) return { ok: false, msg: 'Bad drive letter' };
  const L = letter[0].toUpperCase();
  const script = "$ErrorActionPreference='SilentlyContinue'; $p=Get-Partition -DriveLetter " + L + "; $d=$p | Get-Disk | Get-PhysicalDisk; $c=$d | Get-StorageReliabilityCounter; " +
    "$s=$null; try { $s=(Repair-Volume -DriveLetter " + L + " -Scan -ErrorAction Stop | Out-String).Trim() } catch { $s='ERR:' + $_.Exception.Message }; " +
    "[pscustomobject]@{Health=[string]$d.HealthStatus;Op=[string]$d.OperationalStatus;Media=[string]$d.MediaType;Model=[string]$d.FriendlyName;ReadErr=$c.ReadErrorsTotal;WriteErr=$c.WriteErrorsTotal;Wear=$c.Wear;Realloc=$null;Scan=$s}";
  const r = await win.psJson(script, { timeout: 600000 });
  if (!r) return { ok: false, msg: 'Could not read the drive status (administrator may be needed)' };
  const scanErr = /^ERR:/.test(r.Scan || '');
  const bad = (r.Health && r.Health !== 'Healthy') || (r.ReadErr > 0) || (r.WriteErr > 0) || /Errors/i.test(r.Scan || '') && !/NoErrorsFound/i.test(r.Scan || '');
  return { ok: true, health: r.Health, op: r.Op, media: r.Media, model: r.Model, readErr: r.ReadErr, writeErr: r.WriteErr, wear: r.Wear, scan: scanErr ? null : (/NoErrorsFound/i.test(r.Scan) ? 'clean' : r.Scan || ''), scanNote: scanErr ? String(r.Scan).slice(4, 140) : null, warn: !!bad };
}
let chkProc = false;
async function chkdskSurface(letter, onProgress = () => {}) {
  if (!DRIVE_RE.test(letter || '')) return { ok: false, msg: 'Bad drive letter' };
  if (!(await win.isAdmin())) return { ok: false, msg: 'Needs administrator' };
  if (chkProc) return { ok: false, msg: 'Already running' };
  const L = letter[0].toUpperCase() + ':';
  const sys = L === String(process.env.SystemDrive || 'C:').toUpperCase();
  chkProc = true;
  try {
    if (sys) { // the system drive cannot be checked while Windows is running: schedule it for the next restart
      const r = await win.run('cmd.exe', ['/c', 'echo Y| chkdsk ' + L + ' /r']);
      return { ok: r.ok, scheduled: r.ok, msg: r.ok ? 'Scheduled for the next restart' : 'Could not schedule the disk check' };
    }
    let bad = null, last = '';
    const r = await win.stream('chkdsk.exe', [L, '/r', '/x'], (line) => {
      last = line; const p = line.match(/(\d{1,3})\s*(?:percent|%)/i); const kb = line.match(/(\d[\d,.]*)\s*KB in bad sectors/i); if (kb) bad = kb[1];
      onProgress({ text: line.slice(0, 120), pct: p ? Math.min(1, +p[1] / 100) : undefined });
    }, { timeout: 24 * 3600 * 1000 });
    return { ok: r.ok, badKB: bad, msg: r.ok && bad != null ? undefined : last.slice(0, 160) };
  } finally { chkProc = false; }
}
module.exports.fixedDrives = fixedDrives; module.exports.badHealth = badHealth; module.exports.chkdskSurface = chkdskSurface;


// ---------------- Drive list with type, and fragmentation (HDD only) ----------------
async function driveList() {
  const script = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { $l=$_.DeviceID.Substring(0,1); $m=$null; try { $m=[string](Get-Partition -DriveLetter $l | Get-Disk | Get-PhysicalDisk).MediaType } catch {}; [pscustomobject]@{Letter=$_.DeviceID;Label=$_.VolumeName;Size=$_.Size;Free=$_.FreeSpace;Media=$m} }";
  const r = await win.psJson(script, { timeout: 30000 });
  return (r == null ? [] : Array.isArray(r) ? r : [r]).map((d) => ({ letter: d.Letter, label: d.Label || '', size: d.Size || 0, free: d.Free || 0, media: /ssd/i.test(d.Media || '') ? 'SSD' : /hdd/i.test(d.Media || '') ? 'HDD' : '' }));
}
async function fragmentation(letter) {
  if (!/^[A-Za-z]:$/.test(letter || '')) return { ok: false };
  let pct = null, any = null;
  const r = await win.stream('defrag.exe', [letter.toUpperCase(), '/A', '/V'], (line) => {
    const m = line.match(/(\d{1,3})\s*%/); if (!m) return; any = +m[1];
    if (/fragment/i.test(line) && /total/i.test(line)) pct = +m[1];
  }, { timeout: 600000 });
  if (pct == null) pct = any; // other Windows languages: use the last percentage in the report
  return { ok: r.ok && pct != null, pct, msg: r.ok ? undefined : 'Needs administrator' };
}
module.exports.driveList = driveList; module.exports.fragmentation = fragmentation;

// ---------------- Dashboard: system drive stats (type, health, live read/write) ----------------
async function sysDriveStats() {
  const L = String(process.env.SystemDrive || 'C:')[0].toUpperCase();
  const script = "$ErrorActionPreference='SilentlyContinue'; $d=Get-Partition -DriveLetter " + L + " | Get-Disk | Get-PhysicalDisk; $p=Get-CimInstance Win32_PerfFormattedData_PerfDisk_LogicalDisk -Filter \"Name='" + L + ":'\"; [pscustomobject]@{Media=[string]$d.MediaType;Health=[string]$d.HealthStatus;Model=[string]$d.FriendlyName;Read=$p.DiskReadBytesPersec;Write=$p.DiskWriteBytesPersec;Busy=$p.PercentDiskTime}";
  const r = await win.psJson(script, { timeout: 15000 });
  if (!r) return { ok: false };
  return { ok: true, media: r.Media || '', health: r.Health || '', model: r.Model || '', read: r.Read == null ? null : +r.Read, write: r.Write == null ? null : +r.Write, busy: r.Busy == null ? null : +r.Busy };
}
module.exports.sysDriveStats = sysDriveStats;
