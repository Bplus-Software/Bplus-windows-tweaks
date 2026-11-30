'use strict';
// Common Windows problems: each one has a CHECK (reads only, changes nothing) and a FIX (runs only after the user presses the button).
// Fixes only restart services, clear user caches or call Windows' own repair tools (DISM, sfc). Nothing is disabled for good, no system file is edited or deleted by us.
// Every command is a fixed program + fixed arguments (no shell, no text from the screen), so there is nothing to inject into.
const fs = require('fs');
const path = require('path');
const win = require('./win');

const strip = (s) => String(s || '').replace(/\u0000/g, '').replace(/\r/g, '');
const svcScript = (names) => `$ErrorActionPreference='SilentlyContinue'; foreach($n in ${names.map((n) => `'${n}'`).join(',')}){ $s=Get-Service -Name $n; if($s){ [pscustomobject]@{n=$n;st=[string]$s.Status;sm=[string]$s.StartType} } }`;
async function services(ctx, names) { const r = await ctx.psJson(svcScript(names), { timeout: 30000 }); if (r == null) return null; const a = Array.isArray(r) ? r : [r]; return Object.fromEntries(a.map((x) => [x.n, x])); }
const MB = 1048576;
function dirSize(dir, pat) { let n = 0, files = []; try { for (const f of fs.readdirSync(dir)) { if (pat && !pat.test(f)) continue; try { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n += st.size; files.push(path.join(dir, f)); } } catch (e) {} } } catch (e) {} return { n, files }; }

// A service step: restart services in order (needs administrator). Names are fixed constants in this file.
async function restartSvc(ctx, names) {
  const script = `$ErrorActionPreference='Stop'; ` + names.map((n) => `try { Restart-Service -Name '${n}' -Force } catch { [Console]::Error.WriteLine('${n}: ' + $_.Exception.Message); exit 2 }`).join('; ');
  const r = await ctx.ps(script, { timeout: 90000 });
  return { ok: r.ok, detail: strip(r.err).split('\n')[0].slice(0, 200) };
}

const P = [
  { id: 'slow', adv: false, admin: false,
    async check(ctx) {
      const st = await ctx.startupList(); const on = st.filter((s) => s.enabled).length; const sys = await ctx.sysInfo();
      const mem = sys && sys.mem ? sys.mem.used / sys.mem.total : 0, dk = sys && sys.disk && sys.disk.total ? sys.disk.free / sys.disk.total : 1;
      const facts = [{ k: 'startup', p: { n: on } }, { k: 'mem', p: { n: Math.round(mem * 100) } }, { k: 'disk', p: { n: Math.round(dk * 100) } }];
      return { found: on > 8 || mem > 0.85 || dk < 0.1, facts };
    },
    async fix(ctx) { const sug = await ctx.startupSuggest(); let n = 0; for (const e of sug) { if (await ctx.startupSet(e.id, false)) n++; } return { ok: true, steps: [{ k: 'startupOff', ok: true, p: { n } }], undo: 'startup' }; } },
  { id: 'disk', adv: false, admin: false,
    async check(ctx) { const j = await ctx.cleanScan(); return { found: j.size > 500 * MB, facts: [{ k: 'junk', p: { n: Math.round(j.size / MB) } }] }; },
    async fix(ctx) { const r = await ctx.cleanRun(); return { ok: true, steps: [{ k: 'cleaned', ok: true, p: { n: Math.round((r.freed || 0) / MB) } }] }; } },
  { id: 'net', adv: false, admin: false,
    async check(ctx) {
      const ping = await ctx.run('ping.exe', ['-n', '2', '-w', '2000', '1.1.1.1'], { timeout: 15000 });
      const dns = await ctx.ps(`$ErrorActionPreference='Stop'; try { Resolve-DnsName -Name example.com -Type A -DnsOnly -QuickTimeout | Out-Null; 'ok' } catch { 'fail' }`, { timeout: 20000 });
      const dnsOk = /ok/.test(dns.out); const facts = [{ k: ping.ok ? 'pingOk' : 'pingFail' }, { k: dnsOk ? 'dnsOk' : 'dnsFail' }];
      return { found: !dnsOk || !ping.ok, facts, hint: !ping.ok ? 'noLink' : null };
    },
    async fix(ctx) { const a = await ctx.run('ipconfig.exe', ['/flushdns'], { timeout: 30000 }); const b = await ctx.run('ipconfig.exe', ['/registerdns'], { timeout: 30000 }); return { ok: a.ok, steps: [{ k: 'flushDns', ok: a.ok }, { k: 'registerDns', ok: b.ok }], after: 'recheck' }; } },
  { id: 'audio', adv: false, admin: true,
    async check(ctx) { const s = await services(ctx, ['Audiosrv', 'AudioEndpointBuilder']); if (!s) return { found: false, unknown: true, facts: [] }; const bad = ['Audiosrv', 'AudioEndpointBuilder'].filter((n) => !s[n] || s[n].st !== 'Running'); return { found: bad.length > 0, facts: bad.length ? bad.map((n) => ({ k: 'svcStopped', p: { n } })) : [{ k: 'svcRunning' }] }; },
    async fix(ctx) { const r = await restartSvc(ctx, ['AudioEndpointBuilder', 'Audiosrv']); return { ok: r.ok, steps: [{ k: 'restartAudio', ok: r.ok, detail: r.detail }], after: 'recheck' }; } },
  { id: 'bt', adv: false, admin: true,
    async check(ctx) { const s = await services(ctx, ['bthserv']); if (!s || !s.bthserv) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] }; const d = s.bthserv.sm === 'Disabled'; return { found: d, facts: [{ k: d ? 'svcDisabled' : s.bthserv.st === 'Running' ? 'svcRunning' : 'svcIdleOk' }] }; },
    async fix(ctx) { const a = await ctx.ps(`Set-Service -Name bthserv -StartupType Manual -ErrorAction Stop; Restart-Service -Name bthserv -Force -ErrorAction Stop`, { timeout: 60000 }); return { ok: a.ok, steps: [{ k: 'restartBt', ok: a.ok, detail: strip(a.err).split('\n')[0].slice(0, 200) }], after: 'recheck' }; } },
  { id: 'print', adv: false, admin: true,
    async check(ctx) {
      const s = await services(ctx, ['Spooler']); if (!s) return { found: false, unknown: true, facts: [] };
      const r = await ctx.psJson(`$ErrorActionPreference='SilentlyContinue'; $n=0; foreach($p in @(Get-Printer)){ $n+=@(Get-PrintJob -PrinterName $p.Name).Count }; [pscustomobject]@{jobs=$n}`, { timeout: 30000 });
      const run = s.Spooler && s.Spooler.st === 'Running', jobs = r && r.jobs != null ? +r.jobs : 0;
      return { found: !run || jobs > 0, facts: [{ k: run ? 'svcRunning' : 'svcStopped', p: { n: 'Spooler' } }, { k: 'jobs', p: { n: jobs } }] };
    },
    // the print queue is cleared with Windows' own commands (Remove-PrintJob), not by deleting files in the system folder
    async fix(ctx) { const a = await ctx.ps(`$ErrorActionPreference='Stop'; Stop-Service Spooler -Force; Start-Service Spooler; foreach($p in @(Get-Printer)){ Get-PrintJob -PrinterName $p.Name | Remove-PrintJob -ErrorAction SilentlyContinue }`, { timeout: 90000 }); return { ok: a.ok, steps: [{ k: 'clearQueue', ok: a.ok, detail: strip(a.err).split('\n')[0].slice(0, 200) }], after: 'recheck' }; } },
  { id: 'icons', adv: false, admin: false,
    async check(ctx) { const lad = ctx.env.LOCALAPPDATA || ''; const a = dirSize(path.join(lad, 'Microsoft', 'Windows', 'Explorer'), /^(iconcache|thumbcache).*\.db$/i); const b = dirSize(lad, /^IconCache\.db$/i); const n = a.n + b.n; return { found: n > 0, facts: [{ k: 'cache', p: { n: Math.round(n / MB) } }], files: a.files.concat(b.files).length }; },
    // user cache files only (in the user's own profile). Explorer is stopped, the files deleted, Explorer started again. Windows rebuilds the cache.
    async fix(ctx) {
      const lad = ctx.env.LOCALAPPDATA || ''; const list = dirSize(path.join(lad, 'Microsoft', 'Windows', 'Explorer'), /^(iconcache|thumbcache).*\.db$/i).files.concat(dirSize(lad, /^IconCache\.db$/i).files);
      await ctx.run('taskkill.exe', ['/F', '/IM', 'explorer.exe'], { timeout: 20000 }); await new Promise((r) => setTimeout(r, ctx.fast ? 0 : 1200));
      let n = 0, bad = 0; for (const f of list) { try { fs.unlinkSync(f); n++; } catch (e) { bad++; } }
      await ctx.start('explorer.exe');
      return { ok: bad === 0, steps: [{ k: 'iconsCleared', ok: bad === 0, p: { n, bad } }, { k: 'explorerBack', ok: true }] };
    } },
  { id: 'search', adv: true, admin: true,
    async check(ctx) { const s = await services(ctx, ['WSearch']); if (!s || !s.WSearch) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] }; const w = s.WSearch; return { found: w.st !== 'Running' || w.sm === 'Disabled', facts: [{ k: w.st === 'Running' ? 'svcRunning' : 'svcStopped', p: { n: 'WSearch' } }] }; },
    async fix(ctx) { const a = await ctx.ps(`$ErrorActionPreference='Stop'; Set-Service -Name WSearch -StartupType Automatic; Restart-Service -Name WSearch -Force`, { timeout: 60000 }); return { ok: a.ok, steps: [{ k: 'restartSearch', ok: a.ok, detail: strip(a.err).split('\n')[0].slice(0, 200) }], after: 'recheck' }; } },
  { id: 'netreset', adv: true, admin: true,
    // Windows' own reset of the network stack (winsock catalog and TCP/IP). It does not touch Wi-Fi passwords. A static IP, custom DNS or VPN settings can be lost, so the page says so first.
    async check(ctx) {
      const ping = await ctx.run('ping.exe', ['-n', '2', '-w', '2000', '1.1.1.1'], { timeout: 15000 });
      const dns = await ctx.ps(`$ErrorActionPreference='Stop'; try { Resolve-DnsName -Name example.com -Type A -DnsOnly -QuickTimeout | Out-Null; 'ok' } catch { 'fail' }`, { timeout: 20000 });
      const dnsOk = /ok/.test(dns.out); return { found: !dnsOk || !ping.ok, facts: [{ k: ping.ok ? 'pingOk' : 'pingFail' }, { k: dnsOk ? 'dnsOk' : 'dnsFail' }] };
    },
    async fix(ctx) {
      const a = await ctx.run('netsh.exe', ['winsock', 'reset'], { timeout: 60000 }); const b = await ctx.run('netsh.exe', ['int', 'ip', 'reset'], { timeout: 60000 }); const c = await ctx.run('ipconfig.exe', ['/flushdns'], { timeout: 30000 });
      return { ok: a.ok && b.ok, steps: [{ k: 'winsock', ok: a.ok }, { k: 'ipReset', ok: b.ok }, { k: 'flushDns', ok: c.ok }], after: 'reboot' };
    } },
  { id: 'index', adv: true, admin: true,
    // Asks Windows to rebuild its own search index: stop the service, clear the "setup completed" flag, start the service. Windows then rebuilds in the background (can be slow for a while).
    async check(ctx) {
      const s = await services(ctx, ['WSearch']); if (!s || !s.WSearch) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] };
      const edb = path.join(ctx.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Search', 'Data', 'Applications', 'Windows'); const d = dirSize(edb, /\.edb$/i);
      return { found: d.n > 2048 * MB || s.WSearch.st !== 'Running', facts: [{ k: 'idxSize', p: { n: Math.round(d.n / MB) } }, { k: s.WSearch.st === 'Running' ? 'svcRunning' : 'svcStopped', p: { n: 'WSearch' } }] };
    },
    async fix(ctx) {
      const a = await ctx.ps(`$ErrorActionPreference='Stop'; Stop-Service -Name WSearch -Force; Set-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows Search' -Name SetupCompletedSuccessfully -Value 0 -Type DWord; Start-Service -Name WSearch`, { timeout: 90000 });
      return { ok: a.ok, steps: [{ k: 'idxReset', ok: a.ok, detail: strip(a.err).split('\n')[0].slice(0, 200) }], after: 'recheck' };
    } },
  { id: 'wu', adv: true, admin: true,
    async check(ctx) {
      const s = await services(ctx, ['wuauserv', 'bits']); const root = path.join(ctx.env.SystemRoot || 'C:\\Windows', 'SoftwareDistribution', 'Download');
      const d = dirSize(root); const dis = s ? ['wuauserv', 'bits'].filter((n) => s[n] && s[n].sm === 'Disabled') : [];
      return { found: d.n > 1024 * MB || dis.length > 0, facts: [{ k: 'wuCache', p: { n: Math.round(d.n / MB) } }, ...dis.map((n) => ({ k: 'svcDisabled', p: { n } }))] };
    },
    // the update download folder is RENAMED (not deleted); Windows creates a new one. The old one can be put back or deleted by the user later.
    async fix(ctx) {
      const stamp = new Date(ctx.now ? ctx.now() : Date.now()).toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const a = await ctx.ps(`$ErrorActionPreference='Stop'; Stop-Service wuauserv -Force; Stop-Service bits -Force; $d=Join-Path $env:SystemRoot 'SoftwareDistribution'; if(Test-Path -LiteralPath $d){ Rename-Item -LiteralPath $d -NewName 'SoftwareDistribution.bak-${stamp}' }; Start-Service bits; Start-Service wuauserv`, { timeout: 120000 });
      return { ok: a.ok, steps: [{ k: 'wuReset', ok: a.ok, p: { bak: 'SoftwareDistribution.bak-' + stamp }, detail: strip(a.err).split('\n')[0].slice(0, 200) }], after: 'recheck' };
    } },
  { id: 'sfc', adv: true, admin: true, long: true,
    async check(ctx) {
      const r = await ctx.run('dism.exe', ['/Online', '/Cleanup-Image', '/CheckHealth'], { timeout: 120000 }); const t = strip(r.out);
      if (!r.ok && !t) return { found: false, unknown: true, facts: [{ k: 'dismNoRead' }] };
      const bad = /repairable|corrupt/i.test(t) && !/no component store corruption/i.test(t);
      return { found: bad, unknown: !/(No component store corruption|repairable|corrupt)/i.test(t), facts: [{ k: bad ? 'dismBad' : /no component store corruption/i.test(t) ? 'dismOk' : 'dismNoRead' }], note: 'sfcLong' };
    },
    async fix(ctx, onText) {
      const steps = []; const d = await ctx.stream('dism.exe', ['/Online', '/Cleanup-Image', '/RestoreHealth'], (l) => onText && onText(strip(l)), { timeout: 3600000 }); steps.push({ k: 'dism', ok: d.ok });
      let tail = ''; const s = await ctx.stream('sfc.exe', ['/scannow'], (l) => { const t = strip(l).trim(); if (t) { tail = t; onText && onText(t); } }, { timeout: 3600000 }); steps.push({ k: 'sfc', ok: s.ok, detail: tail.slice(0, 200) });
      return { ok: d.ok && s.ok, steps, after: 'reboot' };
    } }
];

const byId = (id) => P.find((x) => x.id === id);
const list = () => P.map((x) => ({ id: x.id, adv: x.adv, admin: x.admin, long: !!x.long }));
async function check(id, ctx) { const p = byId(id); if (!p) return { error: 'unknown' }; try { return { id, ...(await p.check(ctx)) }; } catch (e) { return { id, found: false, unknown: true, facts: [], error: String(e && e.message || e) }; } }
async function fix(id, ctx, onText) {
  const p = byId(id); if (!p) return { error: 'unknown' };
  if (p.admin && !(await ctx.isAdmin())) return { id, ok: false, needsAdmin: true, steps: [] };
  try { return { id, ...(await p.fix(ctx, onText)) }; } catch (e) { return { id, ok: false, steps: [{ k: 'error', ok: false, detail: String(e && e.message || e).slice(0, 200) }] }; }
}
// The program's own context: real commands. Tests pass fakes.
function realCtx(extra = {}) {
  return { run: win.run, ps: win.ps, psJson: win.psJson, stream: win.stream, isAdmin: win.isAdmin, env: process.env, start: async (exe) => { win.run('cmd.exe', ['/c', 'start', '', exe], { timeout: 10000 }); }, ...extra };
}
module.exports = { list, check, fix, byId, realCtx, strip };
