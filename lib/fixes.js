'use strict';
// Common Windows problems: each one has a CHECK (reads only, changes nothing) and a FIX (runs only after the user presses the button).
// Fixes only restart services, clear user caches or call Windows' own repair tools (DISM, sfc). Nothing is disabled for good, no system file is edited or deleted by us.
// Every command is a fixed program + fixed arguments (no shell, no text from the screen), so there is nothing to inject into.
const fs = require('fs');
const path = require('path');
const win = require('./win');
const svc = require('./svc');

const strip = (s) => String(s || '').replace(/\u0000/g, '').replace(/\r/g, '');
const svcScript = (names) => `$ErrorActionPreference='SilentlyContinue'; foreach($n in ${names.map((n) => `'${n}'`).join(',')}){ $s=Get-Service -Name $n; if($s){ [pscustomobject]@{n=$n;st=[string]$s.Status;sm=[string]$s.StartType} } }`;
async function services(ctx, names) { const r = await ctx.psJson(svcScript(names), { timeout: 30000 }); if (r == null) return null; const a = Array.isArray(r) ? r : [r]; return Object.fromEntries(a.map((x) => [x.n, x])); }
const MB = 1048576;
function dirSize(dir, pat) { let n = 0, files = []; try { for (const f of fs.readdirSync(dir)) { if (pat && !pat.test(f)) continue; try { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n += st.size; files.push(path.join(dir, f)); } } catch (e) {} } } catch (e) {} return { n, files }; }

// Shared service work lives in lib/svc.js. A fix is OK only when every start was read back as Running from Windows.
const sctx = (ctx) => ({ run: ctx.run, psJson: ctx.psJson, sleep: ctx.sleep, fast: ctx.fast });
const svcOk = (steps) => steps.filter((s) => ['svcStart', 'svcAuto', 'svcStop', 'svcMissing', 'error'].includes(s.k)).every((s) => s.ok);
const errLine = (r) => { const e = svc.errText(r); return ((e.code != null ? '#' + e.code + ' ' : '') + e.text).trim().slice(0, 200); };
// An explicit JSON envelope distinguishes a successful empty list from failed PowerShell output.
const printerFields = `[pscustomobject]@{ name=[string]$_.Name; driver=[string]$_.DriverName; port=[string]$_.PortName }`;
async function printers(ctx) {
  const r = await ctx.psJson(`$ErrorActionPreference='Stop'; $p=@(Get-Printer | ForEach-Object { ${printerFields} }); [pscustomobject]@{ printers=$p }`, { timeout: 30000 });
  return Array.isArray(r?.printers) ? r.printers : null;
}
async function printJobs(ctx) {
  const r = await ctx.psJson(`$ErrorActionPreference='Stop'; $n=0; foreach($p in @(Get-Printer)){ $n+=@(Get-PrintJob -PrinterName $p.Name).Count }; [pscustomobject]@{jobs=$n}`, { timeout: 30000 });
  return Number.isSafeInteger(r?.jobs) && r.jobs >= 0 ? r.jobs : null;
}
const cancelPrintJobs = (ctx) => ctx.ps(`$ErrorActionPreference='Stop'; foreach($p in @(Get-Printer)){ Get-PrintJob -PrinterName $p.Name | Remove-PrintJob }`, { timeout: 90000 });
const PDF_FEATURE = 'Printing-PrintToPDFServices-Features';
const isPdf = p => [p.name, p.driver].some(x => String(x || '').trim().toLowerCase() === 'microsoft print to pdf');
const readPdfFeature = async ctx => {
  const r = await ctx.psJson(`$ErrorActionPreference='Stop'; $f=Get-WindowsOptionalFeature -Online -FeatureName '${PDF_FEATURE}'; [pscustomobject]@{ feature=[string]$f.State }`, { timeout: 60000 });
  return ['Enabled', 'Disabled', 'DisabledWithPayloadRemoved', 'EnablePending', 'DisablePending'].includes(r?.feature) ? r.feature : null;
};
const pdfPending = (state) => state === 'EnablePending' || state === 'DisablePending';


const P = [
  { id: 'slow', adv: false, admin: false,
    async check(ctx) {
      const st = await ctx.startupList(); const on = st.filter((s) => s.enabled).length; const sys = await ctx.sysInfo();
      const mem = sys && sys.mem ? sys.mem.used / sys.mem.total : 0, dk = sys && sys.disk && sys.disk.total ? sys.disk.free / sys.disk.total : 1;
      const facts = [{ k: 'startup', p: { n: on } }, { k: 'mem', p: { n: Math.round(mem * 100) } }, { k: 'disk', p: { n: Math.round(dk * 100) } }];
      return { found: on > 8 || mem > 0.85 || dk < 0.1, facts };
    },
    async fix(ctx) { const sug = await ctx.startupSuggest(); let n = 0, bad = 0; for (const e of sug) { if (await ctx.startupSet(e.id, false)) n++; else bad++; } const steps = [{ k: 'startupOff', ok: true, p: { n } }]; if (bad) steps.push({ k: 'startupFail', ok: false, p: { n: bad } }); return { ok: bad === 0, steps, undo: 'startup' }; } },
  { id: 'disk', adv: false, admin: false,
    async check(ctx) { const j = await ctx.cleanScan(); return { found: j.size > 500 * MB, unknown: !!j.incomplete && j.size <= 500 * MB, facts: [{ k: 'junk', p: { n: Math.round(j.size / MB) } }, ...(j.incomplete ? [{ k: 'junkPartial' }] : [])] }; },
    async fix(ctx) { const r = await ctx.cleanRun(); const fail = r && r.skipped ? +r.skipped : 0; const steps = [{ k: 'cleaned', ok: !!r && !r.error, p: { n: Math.round(((r && r.freed) || 0) / MB) } }]; if (fail) steps.push({ k: 'cleanSkip', ok: true, p: { n: fail } }); return { ok: !!r && !r.error, steps }; } },
  { id: 'net', adv: false, admin: false,
    async check(ctx) {
      const ping = await ctx.run('ping.exe', ['-n', '2', '-w', '2000', '1.1.1.1'], { timeout: 15000 });
      const dns = await ctx.ps(`$ErrorActionPreference='Stop'; try { Resolve-DnsName -Name example.com -Type A -DnsOnly -QuickTimeout | Out-Null; 'ok' } catch { 'fail' }`, { timeout: 20000 });
      const dnsOk = /ok/.test(dns.out); const facts = [{ k: ping.ok ? 'pingOk' : 'pingFail' }, { k: dnsOk ? 'dnsOk' : 'dnsFail' }];
      return { found: !dnsOk || !ping.ok, facts, hint: !ping.ok ? 'noLink' : null };
    },
    async fix(ctx) { const a = await ctx.run('ipconfig.exe', ['/flushdns'], { timeout: 30000 }); const b = await ctx.run('ipconfig.exe', ['/registerdns'], { timeout: 30000 }); return { ok: a.ok && b.ok, steps: [{ k: 'flushDns', ok: a.ok, detail: a.ok ? '' : errLine(a) }, { k: 'registerDns', ok: b.ok, detail: b.ok ? '' : errLine(b) }], after: 'recheck' }; } },
  { id: 'audio', adv: false, admin: true,
    async check(ctx) { const s = await services(ctx, ['Audiosrv', 'AudioEndpointBuilder']); if (!s) return { found: false, unknown: true, facts: [] }; const bad = ['Audiosrv', 'AudioEndpointBuilder'].filter((n) => !s[n] || s[n].st !== 'Running'); return { found: bad.length > 0, facts: bad.length ? bad.map((n) => ({ k: 'svcStopped', p: { n } })) : [{ k: 'svcRunning' }] }; },
    async fix(ctx) { const steps = await svc.restartSteps(['AudioEndpointBuilder', 'Audiosrv'], sctx(ctx)); return { ok: svcOk(steps), steps, after: 'recheck' }; } },
  { id: 'bt', adv: false, admin: true,
    async check(ctx) { const s = await services(ctx, ['bthserv']); if (!s || !s.bthserv) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] }; const d = s.bthserv.sm === 'Disabled'; return { found: d, facts: [{ k: d ? 'svcDisabled' : s.bthserv.st === 'Running' ? 'svcRunning' : 'svcIdleOk' }] }; },
    async fix(ctx) { const steps = await svc.restartSteps(['bthserv'], sctx(ctx)); return { ok: svcOk(steps), steps, after: 'recheck' }; } },
  { id: 'print', adv: false, admin: true,
    async check(ctx) {
      const s = await services(ctx, ['Spooler']);
      if (!s?.Spooler) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] };
      const run = s.Spooler.st === 'Running', dis = s.Spooler.sm === 'Disabled';
      const jobs = run ? await printJobs(ctx) : null;
      return { found: !run || dis || jobs > 0, unknown: run && !dis && jobs == null, facts: [
        { k: run ? 'svcRunning' : 'svcStopped', p: { n: 'Spooler' } },
        ...(dis ? [{ k: 'svcDisabled', p: { n: 'Spooler' } }] : []),
        jobs == null ? { k: 'jobsUnreadable' } : { k: 'jobs', p: { n: jobs } }
      ] };
    },
    // Never removes a printer, driver or port. Only acts on a verified readable queue, after the user confirms.
    async fix(ctx) {
      const sc = sctx(ctx); const steps = []; let i = await svc.info('Spooler', sc);
      if (!i.exists) return { ok: false, steps: [{ k: 'svcMissing', ok: false, p: { n: 'Spooler' } }] };
      if (i.type === 'disabled') { const t = await svc.setStartup('Spooler', 'auto', sc); steps.push({ k: 'svcAuto', ok: t.ok, p: { n: 'Spooler', t: 'auto' }, detail: svc.det(t) }); }
      if (i.state !== 'Running') { const r = await svc.start('Spooler', sc); steps.push({ k: 'svcStart', ok: r.ok, p: { n: 'Spooler' }, detail: svc.det(r) }); }
      i = await svc.info('Spooler', sc);
      if (i.state !== 'Running') return { ok: false, steps: [...steps, { k: 'svcNotRun', ok: false, p: { n: 'Spooler' } }] };
      const before = await printers(ctx);
      const initial = before == null ? null : await printJobs(ctx);
      if (initial == null) {
        if (before == null) steps.push({ k: 'printersUnreadable', ok: false });
        steps.push({ k: 'queueSkipped', ok: false });
      } else if (initial === 0) steps.push({ k: 'queueEmpty', ok: true });
      else {
        let c = await cancelPrintJobs(ctx);
        let remaining = await printJobs(ctx);
        if (remaining > 0) {
          const rs = await svc.restartSteps(['Spooler'], sc); steps.push(...rs);
          if (svcOk(rs)) { c = await cancelPrintJobs(ctx); remaining = await printJobs(ctx); }
        }
        const detail = c.ok ? '' : errLine(c);
        if (!c.ok) steps.push({ k: 'queueCommandFailed', ok: false, detail });
        if (remaining == null) steps.push({ k: 'queueUnverified', ok: false });
        else if (remaining > 0) steps.push({ k: 'queueLeft', ok: false, p: { n: remaining } });
        else steps.push({ k: 'queueEmptyAfter', ok: true, p: { n: initial } });
      }
      const fin = await svc.info('Spooler', sc);
      if (fin.state !== 'Running') { const r = await svc.start('Spooler', sc); steps.push({ k: 'svcStart', ok: r.ok, p: { n: 'Spooler' }, detail: svc.det(r) }); }
      const after = await printers(ctx); const fin2 = await svc.info('Spooler', sc);
      if (before && after) {
        const missing = before.filter((b) => !after.some((x) => x.name === b.name)).map((x) => x.name);
        steps.push(missing.length ? { k: 'printersMissing', ok: false, p: { n: missing.join(', ') } } : { k: 'printersKept', ok: true, p: { n: before.length } });
      } else if (before != null) steps.push({ k: 'printersUnreadable', ok: false });
      const run = fin2.state === 'Running';
      steps.push({ k: run ? 'svcRunNow' : 'svcNotRun', ok: run, p: { n: 'Spooler' } });
      return { ok: steps.every((x) => x.ok), steps, printers: { before, after }, after: 'recheck' };
    } },
  { id: 'icons', adv: false, admin: false,
    async check(ctx) { const lad = ctx.env.LOCALAPPDATA || ''; const a = dirSize(path.join(lad, 'Microsoft', 'Windows', 'Explorer'), /^(iconcache|thumbcache).*\.db$/i); const b = dirSize(lad, /^IconCache\.db$/i); const n = a.n + b.n; return { found: n > 0, facts: [{ k: 'cache', p: { n: Math.round(n / MB) } }], files: a.files.concat(b.files).length }; },
    // user cache files only (in the user's own profile). Explorer is stopped, the files deleted, Explorer started again. Windows rebuilds the cache.
    async fix(ctx) {
      const lad = ctx.env.LOCALAPPDATA || ''; const list = dirSize(path.join(lad, 'Microsoft', 'Windows', 'Explorer'), /^(iconcache|thumbcache).*\.db$/i).files.concat(dirSize(lad, /^IconCache\.db$/i).files);
      await ctx.run('taskkill.exe', ['/F', '/IM', 'explorer.exe'], { timeout: 20000 }); await new Promise((r) => setTimeout(r, ctx.fast ? 0 : 1200));
      let n = 0, bad = 0; for (const f of list) { try { fs.unlinkSync(f); n++; } catch (e) { bad++; } }
      // Explorer is started even when a file could not be deleted, and it is checked that it really runs again.
      const up = async () => { const t = await ctx.run('tasklist.exe', ['/FI', 'IMAGENAME eq explorer.exe', '/NH'], { timeout: 20000 }); return t.ok && /explorer\.exe/i.test(t.out || ''); };
      await ctx.start('explorer.exe'); await new Promise((r) => setTimeout(r, ctx.fast ? 0 : 2500));
      let back = await up(); if (!back) { await ctx.start('explorer.exe'); await new Promise((r) => setTimeout(r, ctx.fast ? 0 : 3000)); back = await up(); }
      return { ok: bad === 0 && back, steps: [{ k: 'iconsCleared', ok: bad === 0, p: { n, bad } }, { k: back ? 'explorerBack' : 'explorerNot', ok: back }] };
    } },
  { id: 'search', adv: true, admin: true,
    async check(ctx) { const s = await services(ctx, ['WSearch']); if (!s || !s.WSearch) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] }; const w = s.WSearch; return { found: w.st !== 'Running' || w.sm === 'Disabled', facts: [{ k: w.st === 'Running' ? 'svcRunning' : 'svcStopped', p: { n: 'WSearch' } }] }; },
    async fix(ctx) { const steps = await svc.restartSteps(['WSearch'], sctx(ctx)); return { ok: svcOk(steps), steps, after: 'recheck' }; } },
  { id: 'netreset', adv: true, admin: true,
    // Windows' own reset of the network stack (winsock catalog and TCP/IP). It does not touch Wi-Fi passwords. A static IP, custom DNS or VPN settings can be lost, so the page says so first.
    async check(ctx) {
      const ping = await ctx.run('ping.exe', ['-n', '2', '-w', '2000', '1.1.1.1'], { timeout: 15000 });
      const dns = await ctx.ps(`$ErrorActionPreference='Stop'; try { Resolve-DnsName -Name example.com -Type A -DnsOnly -QuickTimeout | Out-Null; 'ok' } catch { 'fail' }`, { timeout: 20000 });
      const dnsOk = /ok/.test(dns.out); return { found: !dnsOk || !ping.ok, facts: [{ k: ping.ok ? 'pingOk' : 'pingFail' }, { k: dnsOk ? 'dnsOk' : 'dnsFail' }] };
    },
    async fix(ctx) {
      const a = await ctx.run('netsh.exe', ['winsock', 'reset'], { timeout: 60000 }); const b = await ctx.run('netsh.exe', ['int', 'ip', 'reset'], { timeout: 60000 }); const c = await ctx.run('ipconfig.exe', ['/flushdns'], { timeout: 30000 });
      return { ok: a.ok && b.ok && c.ok, steps: [{ k: 'winsock', ok: a.ok, detail: a.ok ? '' : errLine(a) }, { k: 'ipReset', ok: b.ok, detail: b.ok ? '' : errLine(b) }, { k: 'flushDns', ok: c.ok, detail: c.ok ? '' : errLine(c) }], after: 'reboot' };
    } },
  { id: 'index', adv: true, admin: true,
    // Asks Windows to rebuild its own search index: stop the service, clear the "setup completed" flag, start the service. Windows then rebuilds in the background (can be slow for a while).
    async check(ctx) {
      const s = await services(ctx, ['WSearch']); if (!s || !s.WSearch) return { found: false, unknown: true, facts: [{ k: 'svcMissing' }] };
      const edb = path.join(ctx.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Search', 'Data', 'Applications', 'Windows'); const d = dirSize(edb, /\.edb$/i);
      return { found: d.n > 2048 * MB || s.WSearch.st !== 'Running', facts: [{ k: 'idxSize', p: { n: Math.round(d.n / MB) } }, { k: s.WSearch.st === 'Running' ? 'svcRunning' : 'svcStopped', p: { n: 'WSearch' } }] };
    },
    async fix(ctx) {
      // the "setup completed" flag is cleared only while the service is stopped; the service is started again in every case
      const steps = await svc.restartSteps(['WSearch'], sctx(ctx), { between: async (stopsOk, st) => {
        if (!stopsOk) { st.push({ k: 'idxReset', ok: false, detail: 'the service did not stop' }); return; }
        const a = await ctx.ps(`$ErrorActionPreference='Stop'; Set-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows Search' -Name SetupCompletedSuccessfully -Value 0 -Type DWord`, { timeout: 60000 });
        st.push({ k: 'idxReset', ok: a.ok, detail: a.ok ? '' : errLine(a) });
      } });
      return { ok: svcOk(steps) && steps.filter((x) => x.k === 'idxReset').every((x) => x.ok), steps, after: 'recheck' };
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
      // the update services are always started again, even when the rename fails
      const steps = await svc.restartSteps(['bits', 'wuauserv'], sctx(ctx), { between: async (stopsOk, st) => {
        if (!stopsOk) { st.push({ k: 'wuNotStopped', ok: false }); return; }
        const a = await ctx.ps(`$ErrorActionPreference='Stop'; $d=Join-Path $env:SystemRoot 'SoftwareDistribution'; $bak=Join-Path $env:SystemRoot 'SoftwareDistribution.bak-${stamp}'; if (!(Test-Path -LiteralPath $d -PathType Container)){ 'WU_ABSENT'; return }; if (Test-Path -LiteralPath $bak){ throw 'Backup destination already exists' }; Rename-Item -LiteralPath $d -NewName 'SoftwareDistribution.bak-${stamp}'; if (!(Test-Path -LiteralPath $bak -PathType Container)){ throw 'Backup directory could not be verified' }; 'WU_RENAMED'`, { timeout: 60000 });
        const result = strip(a.out).trim();
        if (a.ok && result === 'WU_ABSENT') st.push({ k: 'wuFolderAbsent', ok: true, info: true });
        else if (a.ok && result === 'WU_RENAMED') st.push({ k: 'wuReset', ok: true, p: { bak: 'SoftwareDistribution.bak-' + stamp } });
        else st.push({ k: 'wuNotRenamed', ok: false, detail: a.ok ? '' : errLine(a) });
      } });
      const ok = steps.every((x) => x.ok);
      return { ok, noChange: ok && steps.some((x) => x.k === 'wuFolderAbsent'), steps, after: 'recheck' };
    } },
  { id: 'pdf', adv: true, admin: true,
    // No printer objects are manually added or removed. Read the optional feature separately from the spooler's inventory.
    async check(ctx) {
      const [feature, installed] = await Promise.all([readPdfFeature(ctx), printers(ctx)]);
      if (pdfPending(feature)) return { found: false, unknown: true, facts: [{ k: 'pdfPending' }] };
      const on = feature === 'Enabled', pr = installed?.some(isPdf);
      const canCheck = !!feature && installed != null;
      return { found: canCheck && (!on || !pr), unknown: !canCheck, facts: [
        { k: !feature ? 'pdfNoRead' : on ? 'pdfFeatOn' : 'pdfFeatOff' },
        { k: installed == null ? 'pdfPrinterUnreadable' : pr ? 'pdfPrinterOk' : 'pdfPrinterMissing' }
      ] };
    },
    async fix(ctx) {
      const sc = sctx(ctx); const steps = []; const i = await svc.info('Spooler', sc);
      if (!i.exists) return { ok: false, steps: [{ k: 'svcMissing', ok: false, p: { n: 'Spooler' } }] };
      if (i.type === 'disabled' || i.state !== 'Running') {
        const r = await svc.enable('Spooler', i.type === 'disabled' ? 'auto' : i.type, sc, { startNow: true }); steps.push(...r.steps);
        if (!r.ok || (await svc.info('Spooler', sc)).state !== 'Running') return { ok: false, steps: [...steps, { k: 'svcNotRun', ok: false, p: { n: 'Spooler' } }] };
      }
      const [feature, before] = await Promise.all([readPdfFeature(ctx), printers(ctx)]);
      if (pdfPending(feature)) return { ok: false, pending: true, steps, after: 'reboot' };
      if (!feature || before == null) return { ok: false, steps: [...steps, { k: 'pdfBaselineUnreadable', ok: false }] };
      if (feature === 'Enabled' && before.some(isPdf)) return { ok: true, noChange: 'pdf', steps, printers: { before, after: before } };
      const dism = (op) => ctx.run('dism.exe', ['/Online', '/' + op + '-Feature', '/FeatureName:' + PDF_FEATURE, '/NoRestart'], { timeout: 600000 });
      const good = r => r.ok || r.code === 3010;
      let restartRequired = false;
      if (feature === 'Enabled') {
        const a = await dism('Disable');
        restartRequired = a.code === 3010;
        steps.push({ k: a.code === 3010 ? 'pdfOffPending' : 'pdfOff', ok: good(a), info: a.code === 3010, detail: good(a) ? '' : errLine(a) });
        // Always request restoration after a disable attempt, even if the command reported an error.
      }
      const b = await dism('Enable');
      steps.push({ k: b.code === 3010 ? 'pdfOnPending' : 'pdfOn', ok: good(b), info: b.code === 3010, detail: good(b) ? '' : errLine(b) });
      restartRequired ||= b.code === 3010;
      const [state, after] = await Promise.all([readPdfFeature(ctx), printers(ctx)]);
      const has = !!after?.some(isPdf);
      if (!restartRequired && state === 'Enabled' && has && steps.every(x => x.ok)) {
        steps.push({ k: 'pdfFeatureVerified', ok: true }, { k: 'pdfPrinterOk', ok: true });
        return { ok: true, steps, printers: { before, after }, after: 'recheck' };
      }
      const pending = restartRequired || pdfPending(state);
      if (!pending) steps.push(state === 'Enabled' ? { k: 'pdfFeatureVerified', ok: true } : { k: 'pdfFeatureUnverified', ok: false });
      steps.push(after == null ? { k: 'pdfPrinterUnreadable', ok: false } : has ? { k: 'pdfPrinterOk', ok: true } : { k: 'pdfPrinterMissing', ok: false });
      return { ok: false, pending, steps, printers: { before, after }, after: pending ? 'reboot' : 'recheck' };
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
