'use strict';
// Reduce Microsoft Edge background activity and remove unneeded Microsoft Store apps. Everything here is reversible or reinstallable.
// Edge and WebView2 themselves are never uninstalled (Windows features and other apps depend on them).
const win = require('./win');
const opt = require('./optimize');

const EDGE_POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge';
const RUN_APPR = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const psq = (x) => String(x).replace(/'/g, "''");
const dword = (k, n, v) => ({ key: k, name: n, type: 'REG_DWORD', data: v });

// harmful = pre-ticked. Advanced = shown unticked.
const edgeTweaks = [
  { id: 'edge_boost', harmful: true, admin: true, regs: [dword(EDGE_POL, 'StartupBoostEnabled', 0), dword(EDGE_POL, 'BackgroundModeEnabled', 0)] },
  { id: 'edge_telemetry', harmful: true, admin: true, regs: [dword(EDGE_POL, 'MetricsReportingEnabled', 0), dword(EDGE_POL, 'PersonalizationReportingEnabled', 0), dword(EDGE_POL, 'SpotlightExperiencesAndRecommendationsEnabled', 0)] },
  { id: 'edge_junk', harmful: true, admin: true, regs: [dword(EDGE_POL, 'HubsSidebarEnabled', 0), dword(EDGE_POL, 'EdgeShoppingAssistantEnabled', 0), dword(EDGE_POL, 'ShowRecommendationsEnabled', 0)] },
  { id: 'edge_autostart', harmful: true, admin: false, custom: 'autostart' },
  { id: 'ms_consumer', harmful: true, admin: true, regs: [dword('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\CloudContent', 'DisableWindowsConsumerFeatures', 1)] },
  { id: 'edge_update', harmful: false, admin: true, custom: 'update' } // stops Edge security updates: advanced only
];

// Store apps: allowlist only. Sticky Notes and OneNote are not offered: notes kept only on this PC would be lost. Anything not listed here is never offered.
const APPS = [
  ['Microsoft.BingNews', true], ['Microsoft.MicrosoftSolitaireCollection', true], ['Clipchamp.Clipchamp', true], ['Microsoft.GetHelp', true], ['Microsoft.Getstarted', true],
  ['Microsoft.WindowsFeedbackHub', true], ['Microsoft.MicrosoftOfficeHub', true], ['Microsoft.549981C3F5F10', true], ['MicrosoftTeams', true], ['MSTeams', true], ['Microsoft.BingSearch', true],
  ['Microsoft.SkypeApp', false], ['Microsoft.MixedReality.Portal', false], ['Microsoft.Microsoft3DViewer', false], ['Microsoft.Print3D', false], ['Microsoft.People', false],
  ['Microsoft.WindowsMaps', false], ['Microsoft.Todos', false], ['Microsoft.PowerAutomateDesktop', false], ['Microsoft.BingWeather', false],
  ['Microsoft.YourPhone', false], ['Microsoft.ZuneMusic', false], ['Microsoft.ZuneVideo', false]
];
const APPMAP = new Map(APPS);

async function edgeState(t) {
  if (t.regs) { for (const r of t.regs) { const v = await win.regGet(r.key, r.name); if (!v || win.dwordToInt(v.data) !== r.data) return false; } return true; }
  if (t.custom === 'autostart') {
    const vals = (await win.regQuery(RUN)) || {}, ap = (await win.regQuery(RUN_APPR)) || {};
    const names = Object.keys(vals).filter((n) => /^MicrosoftEdgeAutoLaunch/i.test(n));
    return names.length === 0 || names.every((n) => ap[n] && (parseInt(String(ap[n].data).slice(0, 2), 16) & 1) === 1);
  }
  return false;
}
async function list() {
  const edge = [];
  for (const t of edgeTweaks) edge.push({ id: t.id, harmful: t.harmful, admin: t.admin, applied: await edgeState(t) });
  const raw = await win.psJson("Get-AppxPackage | Select-Object Name,PackageFullName,PackageFamilyName", { timeout: 60000 });
  const have = (raw == null ? [] : Array.isArray(raw) ? raw : [raw]).filter((p) => APPMAP.has(p.Name));
  const apps = have.map((p) => ({ id: p.Name, name: p.Name.replace(/^Microsoft\./, '').replace(/^MicrosoftCorporationII\./, ''), family: p.PackageFamilyName, harmful: APPMAP.get(p.Name) }));
  return { edge, apps };
}
async function applyEdge(ids, dataDir) {
  const out = [];
  for (const id of ids || []) {
    const t = edgeTweaks.find((x) => x.id === id); if (!t) continue;
    const ops = []; let ok = true;
    try {
      if (t.regs) for (const r of t.regs) ok = (await opt.setReg(ops, r.key, r.name, r.type, r.data)) && ok;
      else if (t.custom === 'autostart') {
        const vals = (await win.regQuery(RUN)) || {};
        for (const n of Object.keys(vals).filter((x) => /^MicrosoftEdgeAutoLaunch/i.test(x))) ok = (await opt.setReg(ops, RUN_APPR, n, 'REG_BINARY', '030000000000000000000000')) && ok;
      } else if (t.custom === 'update') {
        for (const n of ['MicrosoftEdgeUpdateTaskMachineCore', 'MicrosoftEdgeUpdateTaskMachineUA']) {
          const r = await win.ps(`Disable-ScheduledTask -TaskPath '\\' -TaskName '${psq(n)}' -ErrorAction Stop | Out-Null`);
          if (r.ok) ops.push({ type: 'task', path: '\\', name: n }); else ok = false;
        }
      }
    } catch (e) { ok = false; }
    opt.recordUndo(dataDir, 'ms:' + id, ops);
    out.push({ id, ok });
  }
  return out;
}
async function removeApps(names) {
  const out = [];
  for (const n of names || []) {
    if (!APPMAP.has(n)) continue; // allowlist only
    const r = await win.ps(`Get-AppxPackage -Name '${psq(n)}' | Remove-AppxPackage -ErrorAction Stop`, { timeout: 180000 });
    out.push({ id: n, ok: r.ok });
  }
  return out;
}
module.exports = { list, applyEdge, removeApps, edgeTweaks, APPS };
