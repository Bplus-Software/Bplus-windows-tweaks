'use strict';
const $ = (s) => document.querySelector(s);
const state = { page: 'dashboard', lang: 'en', boot: null, sys: null, scan: null, sel: {}, opt: null, preset: 'custom', optSel: {} };
const T = (k) => (I18N[state.lang][k] != null ? I18N[state.lang][k] : (I18N.en[k] != null ? I18N.en[k] : k));

// DOM replaceChildren()/append() turn a null into the text "null" (this showed as "nullnull" in 0.3.5): drop empty values first.
for (const fn of ['replaceChildren', 'append']) { const o = Element.prototype[fn]; Element.prototype[fn] = function (...k) { return o.apply(this, k.flat().filter((x) => x != null && x !== false)); }; }
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
function fmt(b) { if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB'; if (b >= 1048576) return Math.round(b / 1048576) + ' MB'; if (b >= 1024) return Math.round(b / 1024) + ' KB'; return b + ' B'; }
function toast(msg, ms = 4500) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = 'none'), ms); }
function confirmBox(text, extra, okLabel, danger = false) {
  if (typeof okLabel !== 'string' || !okLabel.trim()) throw new TypeError('Confirmation needs an action label');
  return new Promise((res) => {
    $('#modalBody').replaceChildren(h('p', {}, text), ...extra.map((x) => h('p', { class: 'muted' }, x)));
    $('#modalBtns').replaceChildren(h('button', { class: 'sec', onclick: () => { $('#modal').hidden = true; res(false); } }, T('cancel')), h('button', { class: danger ? 'danger' : '', onclick: () => { $('#modal').hidden = true; res(true); } }, okLabel));
    $('#modal').hidden = false;
  });
}

// Optional PawnIO driver for CPU temperature. Only installs after the user confirms; never automatic.
function pioButtons(hint, refresh) {
  const box = h('div', { class: 'row', style: 'margin-top:8px;gap:8px' });
  if (hint === 'pawnio-admin') { box.append(h('button', { onclick: async () => { await call('sys:relaunchAdmin'); } }, T('pioRelaunch'))); return box; }
  const st = h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' });
  const go = h('button', { onclick: async () => {
    const ok = await confirmBox(T('pioAsk'), [T('pio1'), T('pio2'), T('pio3'), T('pio4'), T('pio5')], T('pioInstall'));
    if (!ok) return;
    go.disabled = true; st.textContent = T('pioWorking');
    const off = window.api.on('pio:progress', (p) => { st.textContent = T('pioWorking') + ' ' + Math.round((p || 0) * 100) + '%'; });
    const r = await call('pio:install'); off();
    if (r && r.ok) { toast(r.reboot ? T('pioReboot') : T('pioDone'), 8000); setTimeout(refresh, 800); box.remove(); st.remove(); }
    else { go.disabled = false; st.textContent = T('pioFail') + (r && r.msg ? ': ' + (M(r.msg) || r.msg) : ''); }
  } }, T('pioEnable'));
  box.append(go, h('button', { class: 'sec', onclick: () => confirmBox(T('pioWhatTitle'), [T('pio1'), T('pio2'), T('pio3'), T('pio4'), T('pio5')], T('ok')) }, T('pioWhat')));
  const wrap = h('div', {}, box, st); wrap.className = ''; return wrap;
}

function pioSettings() {
  const box = h('div', {}), st = h('p', { class: 'muted', style: 'font-size:12px' });
  const draw = async () => {
    const s = await call('pio:status'); const on = s && s.installed;
    const btn = on ? h('button', { class: 'sec', onclick: async (e) => {
      if (!(await confirmBox(T('pioRemoveAsk'), [], T('pioRemove')))) return;
      e.target.disabled = true; const r = await call('pio:remove'); toast(r && r.ok ? T('pioRemoved') : T('pioFail'), 6000); draw();
    } }, T('pioRemove')) : h('button', { onclick: async () => {
      if (!(await confirmBox(T('pioAsk'), [T('pio1'), T('pio2'), T('pio3'), T('pio4'), T('pio5')], T('pioInstall')))) return;
      st.textContent = T('pioWorking'); const r = await call('pio:install'); toast(r && r.ok ? (r.reboot ? T('pioReboot') : T('pioDone')) : T('pioFail') + (r && r.msg ? ': ' + r.msg : ''), 8000); draw();
    } }, T('pioEnable'));
    box.replaceChildren(h('p', {}, T('pioStatus') + ': ', h('b', { class: on ? 'ok' : '' }, on ? T('pioOn') + (s.version ? ' (' + s.version + ')' : '') : T('pioOff'))), h('p', { class: 'muted', style: 'font-size:12px' }, T('pioOrder')), btn, st);
  };
  draw(); return box;
}
// Engine messages come from the main process in English; show them in the UI language.
const MSG = [[/^Needs administrator$/, 'needsAdmin'], [/^Bad drive letter$/, 'mBadLetter'], [/^Could not free memory$/, 'mRamFail'], [/^Could not read the drive status.*$/, 'mReadFail'], [/^Already running$/, 'mRunning'], [/^Scheduled for the next restart$/, 'badScheduled'], [/^Could not schedule the disk check$/, 'failed'], [/^DNS cache flushed$/, 'mDns'], [/^Windows finished \(exit 0\)$/, 'mWinOk'], [/^Windows reported an error \(exit (\d+)\)$/, 'mWinErr'], [/^Creating a restore point\.\.\.$/, 'mRestorePt'], [/^Scanning folders: (\d+) files$/, 'mScan'], [/^1\/3 Flushing DNS cache$/, 'mNet1'], [/^2\/3 Resetting Winsock$/, 'mNet2'], [/^3\/3 Resetting TCP\/IP$/, 'mNet3'], [/^Signature check failed$/, 'pioSigFail'], [/^Cancelled or needs administrator$/, 'pioCancel'], [/^Installation did not complete$/, 'pioIncomplete'], [/^Uninstaller not found$/, 'pioNoUn'], [/^Checksum mismatch, file removed$/, 'pioHash'], [/^Download failed: .*$/, 'pioDl'], [/^Done$/, 'mDone'], [/^Measuring fragmentation\.\.\.$/, 'mMeasure'], [/^Starting\.\.\.?.*$/, 'jobStarting']];
function M(s) { if (typeof s !== 'string') return s; for (const [re, k] of MSG) { const m = s.match(re); if (m) return T(k).replace('{n}', m[1] || ''); } return s; }
function tmsg(r) { if (r && typeof r === 'object') { if (Array.isArray(r)) r.forEach(tmsg); else if (typeof r.msg === 'string') r.msg = M(r.msg); } return r; }
const call = (ch, ...a) => (window.__mock ? Promise.resolve(window.__mock(ch, ...a)) : window.api.invoke(ch, ...a).then(tmsg)); // __mock exists only in the smoke test
const groups = [['overview', ['dashboard']], ['cleanG', ['clean', 'registry', 'duplicates', 'disk', 'diskmap', 'privacy']], ['speedG', ['optimize', 'startup', 'services', 'tasks', 'game']], ['toolsG', ['problems', 'apps', 'swupdate', 'ctx', 'network', 'device', 'msapps']], ['diskG', ['diskopt', 'badsectors', 'health']], ['safetyG', ['guard', 'forcedel', 'restore']]];
const pages = [...groups.flatMap((g) => g[1]), 'settings'];
const navName = (p) => T('nav_' + p);

function applyLang() {
  const s = state.boot.settings;
  state.lang = s.lang === 'auto' ? (/^ar/i.test(state.boot.locale) ? 'ar' : 'en') : s.lang;
  document.documentElement.lang = state.lang; document.documentElement.dir = I18N[state.lang].dir;
  document.body.classList.toggle('light', s.theme === 'light');
}
function renderNav() {
  if (!state.open) state.open = {};
  const owner = groups.find(([, ps]) => ps.includes(state.page));
  if (owner && state.lastOwner !== state.page) { state.open[owner[0]] = true; state.lastOwner = state.page; }
  const links = $('#navLinks');
  const scrollTop = links.scrollTop;
  const focused = links.contains(document.activeElement) ? document.activeElement.id : null;
  links.replaceChildren(...groups.flatMap(([g, ps]) => {
    const open = state.open[g] === true;
    const id = 'nav-group-' + g;
    const toggle = h('button', { id, type: 'button', class: 'grp', 'aria-expanded': String(open), 'aria-controls': id + '-items', onclick: () => {
      state.open[g] = !open; renderNav(); document.getElementById(id)?.focus({ preventScroll: true });
    } }, h('span', { class: 'nav-heading' }, navMark(g), T('grp_' + g)), h('i', { 'aria-hidden': 'true' }, open ? '\u25BE' : '\u25B8'));
    const routes = h('div', { id: id + '-items', class: 'nav-group-items', hidden: !open }, ...ps.map((p) => h('a', {
      id: 'nav-route-' + p, href: '#' + p, class: p === state.page ? 'on' : '', 'aria-current': p === state.page ? 'page' : null,
      onclick: (e) => { e.preventDefault(); go(p); },
    }, navName(p))));
    return [toggle, routes];
  }));
  links.scrollTop = scrollTop;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  const settingsLink = $('#navSettings');
  settingsLink.replaceChildren(navMark('settings'), navName('settings'));
  settingsLink.classList.toggle('on', state.page === 'settings');
  if (state.page === 'settings') settingsLink.setAttribute('aria-current', 'page');
  else settingsLink.removeAttribute('aria-current');
  const tag = $('#adminTag');
  if (state.sys) tag.replaceChildren(...(state.sys.admin ? [h('span', { class: 'ok' }, '● ' + T('admin'))] : [h('span', {}, T('notAdmin')), h('button', { onclick: () => call('sys:relaunchAdmin') }, T('restartAdmin'))]));
}
function go(p) { state.page = p; renderNav(); renderPage(); }
function renderPage() {
  const m = $('#main'); m.replaceChildren();
  if (!state.boot.isWin) m.append(h('div', { class: 'banner' }, T('notWindows')));
  ({ dashboard, clean: tempReviewEntry, optimize, startup: startupReviewEntry, apps: roadmapApps, disk, privacy, restore, settings, registry: registryReview, duplicates: duplicatesPage, services: servicesPage, tasks: tasksPage, game: gamePage, swupdate: swupdatePage, ctx: ctxPage, health: diskHealthReview, network: networkPage, diskmap: spaceReview, device: roadmapDevice, badsectors: badSectorsPage, msapps: msAppsPage, diskopt: diskOptPage, guard: guardPage, forcedel: forcedelPage, problems: roadmapProblems }[state.page])(m);
}

// ---------- Dashboard ----------
async function dashboard(m) {
  m.append(h('h1', {}, T('dashboard')));
  m.append(twBar(cl('Preset'),cl('ShortcutHint'),twButton(cl('OpenPreset'),()=>{state.cleanPreset=true;go('clean');},'')));
  rmProcessPanel(m);
  const box = h('div', {}); m.append(box);
  const row = h('div', { class: 'row' }, h('button', { id: 'anBtn', onclick: runScore }, T('analyze')));
  async function runScore() {
    const btn = $('#anBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true; btn.textContent = T('analyzing');
    try {
      const r = await call('score');
      if (!r || r.error) { toast(r?.error || T('failed')); return; }
      state.sys = r.sys; state.scan = r.items; state.dash = r;
      renderNav();
      if (btn.isConnected) draw();
    } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = T('analyze'); } }
  }
  async function freeRam() {
    const b = $('#ramBtn'); b.disabled = true; b.textContent = T('analyzing');
    const r = await call('ram:free');
    const res = $('#ramRes'); if (res) res.textContent = r && r.ok ? T('ramDone') + ': ' + fmt(r.freed) + ' (' + r.count + ' ' + T('ramProcs') + '). ' + T('freeRamNote') : (r && r.msg) || T('needsAdmin');
    b.disabled = false; b.textContent = T('freeRam');
    const s = await call('sys:info'); if (s && s.mem && state.dash) { state.dash.sys = s; state.sys = s; }
  }
  // The page is drawn at once (placeholders), then every card fills as its own data arrives. The temperature card is created once and keeps its chart.
  const tempCard = h('div', { class: 'card span3', id: 'tempCard' },
    h('div', { class: 'tophead' }, h('div', {}, h('h3', {}, T('cpuTemp')), h('div', { class: 'muted', style: 'font-size:12px', id: 'tempLive' }, '')),
      h('div', { class: 'tval' }, h('div', { class: 'big sm', id: 'tempVal', style: 'font-size:22px' }, T('tempReading')), h('div', { class: 'muted', style: 'font-size:12px', id: 'tempNote' }, T('tempWait')))),
    h('div', { id: 'tempChart', class: 'tchart' }), h('div', { class: 'tstats', id: 'tempStats' }));
  const knownQuantity = (total, amount) => Number.isFinite(total) && total > 0 && Number.isFinite(amount) && amount >= 0 && amount <= total;
  const ph = () => h('span', { class: 'skel' }, '\u00A0\u00A0\u00A0\u00A0\u00A0');
  function draw() {
    const r = state.dash, sy = r ? r.sys : state.sysPart;
    const hasScore = Number.isFinite(r?.score);
    const col = hasScore ? (r.score >= 85 ? 'ok' : r.score >= 60 ? 'wr' : 'bd') : '';
    const diskKnown = knownQuantity(sy?.disk?.total, sy?.disk?.free), memKnown = knownQuantity(sy?.mem?.total, sy?.mem?.used);
    const du = diskKnown ? (1 - sy.disk.free / sy.disk.total) : null, mu = memKnown ? sy.mem.used / sy.mem.total : null;
    const safe = r ? r.items.filter((i) => i.safety === 'safe').reduce((a, i) => a + i.size, 0) : 0, rev = r ? r.items.filter((i) => i.safety === 'review').reduce((a, i) => a + i.size, 0) : 0;
    const bar = (v) => v == null ? null : h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.round(v * 100) + '%' }));
    const kv = (k, v, id, extra) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', Object.assign({}, id ? { id } : {}, extra || {}), v));
    const wait = h('div', { class: 'muted', style: 'font-size:13px' }, h('span', { class: 'spin' }), ' ' + T('analyzing'));
    const scoreMissing = () => h('div', { class: 'muted', role: 'status' }, T('dashScoreIncomplete'));
    const noReading = () => h('span', { role: 'status' }, T('tempNA'));
    const dm = h('div', { class: 'dgrid' },
      h('div', { class: 'card hc' }, h('h3', {}, T('healthScore')), hasScore ? gauge(r.score, col) : r ? scoreMissing() : wait, hasScore ? h('div', { class: 'muted c', style: 'font-size:12px' }, T('outOf100')) : null),
      h('div', { class: 'card', id: 'dashDisk' }, h('h3', {}, T('diskC')), diskKnown ? h('div', { class: 'muted' }, fmt(sy.disk.total - sy.disk.free) + ' ' + T('of') + ' ' + fmt(sy.disk.total)) : sy ? h('div', { class: 'muted' }, noReading()) : ph(), bar(du),
        h('div', { class: 'kvs' }, kv(T('freeSp'), diskKnown ? fmt(sy.disk.free) : sy ? noReading() : ph(), 'dashDiskFree'), kv(T('dType'), '...', 'dvType'), kv(T('dHealth'), '...', 'dvHealth'), kv(T('dRW'), '...', 'dvRW', { style: 'direction:ltr' }))),
      h('div', { class: 'card' }, h('h3', {}, T('memory')), memKnown ? h('div', { class: 'muted' }, fmt(sy.mem.used) + ' ' + T('of') + ' ' + fmt(sy.mem.total)) : sy ? h('div', { class: 'muted' }, noReading()) : ph(), bar(mu),
        h('div', { class: 'kvs' },
          h('div', { class: 'kv ramRow' }, h('button', { class: 'sec', id: 'ramBtn', onclick: freeRam }, T('freeRam')),
            h('span', { class: 'muted', style: 'font-size:12px;white-space:nowrap' }, T('ramEvery')), h('select', { onchange: async (e) => { state.boot.settings = await call('settings:set', { ramAuto: +e.target.value }); } }, [0, 5, 10, 30, 60].map((v) => h('option', { value: v, selected: (state.boot.settings.ramAuto || 0) === v }, v ? v + ' ' + T('minShort') : T('toggleOff'))))),
          h('div', { class: 'muted', id: 'ramRes', style: 'font-size:12px' }, T('freeRamNote')))),
      h('div', { class: 'card span2' }, h('h3', {}, T('recs')), h('div', { id: 'recs' })),
      h('div', { class: 'card' }, h('h3', {}, T('startupApps')), r ? h('div', { class: 'big sm' }, r.startupEnabled) : h('div', { class: 'big sm' }, ph()), h('div', { class: 'muted', style: 'font-size:12px' }, T('enabled'))),
      tempCard,
      h('div', { class: 'card span2' }, h('h3', {}, T('whyScore')),
        hasScore ? (r.factors.length ? r.factors.map((f) => h('div', { class: 'factor' }, h('span', {}, T('f_' + f.key) + ' (' + f.detail + ')'), h('b', { class: 'bd' }, '-' + f.points))) : h('div', { class: 'ok' }, T('nothingWrong'))) : r ? scoreMissing() : wait.cloneNode(true),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'sec', onclick: () => go('optimize') }, T('goOptimize')))),
      h('div', { class: 'card' }, h('h3', {}, T('scanSummary')),
        h('div', { class: 'factor' }, h('span', { class: 'ok' }, '\u25cf ' + T('safeRemove')), h('b', {}, r ? fmt(safe) : ph())),
        h('div', { class: 'factor' }, h('span', { class: 'wr' }, '\u25cf ' + T('reviewFirst')), h('b', {}, r ? fmt(rev) : ph())),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { onclick: () => go('clean') }, T('goClean')))));
    box.replaceChildren(dm);
    drawRecs(); fillDrive();
  }
  m.append(row);
  draw(); // immediate: placeholders, or the last full result when the page is opened again
  if (!state.dash) { call('sys:info').then((x) => { if (!state.dash && x && !x.error && $('#anBtn')) { state.sysPart = x; state.sys = x; draw(); } }); runScore(); }
  async function showDrive() {
    const d = state.driveInfo = await call('sys:drive'); fillDrive();
  }
  function fillDrive() {
    const d = state.driveInfo; const g = (i) => $('#' + i); if (!d || !g('dvType')) return;
    const mb = (v) => (v / 1048576).toFixed(1);
    state.driveHealth = d && d.ok ? d.health : '';
    if (!d || !d.ok) { ['dvType', 'dvHealth', 'dvRW'].forEach((i) => { g(i).textContent = T('tempNA'); }); return; }
    g('dvType').textContent = /ssd/i.test(d.media) ? 'SSD' : /hdd|unspec/i.test(d.media) ? (/unspec/i.test(d.media) ? T('tempNA') : 'HDD') : (d.media || T('tempNA'));
    g('dvHealth').textContent = d.health ? (/healthy/i.test(d.health) ? T('dOk') : d.health) : T('tempNA');
    g('dvHealth').className = /healthy/i.test(d.health) ? 'ok' : d.health ? 'wr' : '';
    g('dvRW').textContent = d.read == null ? T('tempNA') : mb(d.read) + ' / ' + mb(d.write) + ' MB/s' + (d.busy != null ? '  |  ' + d.busy + '%' : '');
  }
  function drawRecs() {
    const el = $('#recs'); if (!el) return; const R = [];
    if (!state.dash) { el.replaceChildren(h('div', { class: 'muted' }, h('span', { class: 'spin' }), ' ' + T('analyzing'))); return; }
    const junk = state.dash.items.filter((i) => i.safety === 'safe').reduce((s, i) => s + i.size, 0);
    if (junk > 500 * 1048576) R.push(['rJunk', fmt(junk), 'clean', 'goClean']);
    if (state.dash.startupEnabled > 8) R.push(['rStartup', state.dash.startupEnabled, 'startup', 'rGoStartup']);
    const mem = state.dash.sys.mem; if (knownQuantity(mem?.total, mem?.used) && mem.used / mem.total > 0.8) R.push(['rRam', Math.round(100 * mem.used / mem.total) + '%', 'dashboard', 'freeRam']);
    const dk = state.dash.sys.disk; if (knownQuantity(dk?.total, dk?.free) && dk.free / dk.total < 0.15) R.push(['rDisk', fmt(dk.free), 'diskmap', 'rGoDisk']);
    if (state.driveHealth && !/healthy/i.test(state.driveHealth)) R.push(['rHealth', state.driveHealth, 'badsectors', 'rGoHealth']);
    if (state.swCount > 0) R.push(['rUpd', state.swCount, 'swupdate', 'rGoUpd']);
    el.replaceChildren(...(R.length ? R.slice(0, 4).map(([k, v, pg, bt]) => h('div', { class: 'rec' }, h('span', {}, T(k).replace('{v}', v)), h('button', { class: 'sec', style: 'padding:5px 14px;font-size:12px;flex:none', onclick: () => (pg === 'dashboard' ? freeRam() : go(pg)) }, T(bt)))) : [h('div', { class: Number.isFinite(state.dash.score) ? 'ok' : 'muted' }, T(Number.isFinite(state.dash.score) ? 'rNone' : 'dashScoreIncomplete'))]));
  }
  if (state.swCount === undefined) call('sw:list').then((x) => { state.swCount = x && x.items ? x.items.length : 0; drawRecs(); }).catch(() => {});
  setTimeout(() => showDrive().then(() => { drawRecs(); }), 300);
  // Live temperature: every 5 s while this page is open and the window is visible. History is kept in memory only (last 10 minutes).
  const WIN = 600000; state.tempHist = state.tempHist || [];
  function drawTemp(t) {
    const v = $('#tempVal'), n = $('#tempNote'), ch = $('#tempChart'), st = $('#tempStats'), lv = $('#tempLive'); if (!v) return;
    if (t && t.ok) {
      const old = $('#pioBox'); if (old) old.remove();
      v.style.fontSize = ''; v.textContent = '\u200E' + t.c + ' \u00B0C'; v.className = 'big sm ' + (t.c < 70 ? 'ok' : t.c < 85 ? 'wr' : 'bd');
      n.textContent = t.src === 'pawnio' ? T('pioSrc') : t.src === 'hwinfo' ? T('tempSrcHw') : t.src === 'coretemp' ? T('tempSrcCt') : T('tempNote');
      lv.textContent = '\u25cf ' + T('tempLive');
      const now = Date.now(); state.tempHist.push({ t: now, c: t.c }); state.tempHist = state.tempHist.filter((p) => now - p.t <= WIN);
      const hs = state.tempHist, cs = hs.map((p) => p.c), mx = Math.max(...cs), mn = Math.min(...cs), av = cs.reduce((x, y) => x + y, 0) / cs.length;
      const lo = Math.floor(Math.min(40, mn - 3) / 10) * 10, hi = Math.ceil(Math.max(70, mx + 3) / 10) * 10, W = Math.max(300, (ch.clientWidth || 700) - 40), H = 120;
      const X = (p) => ((p.t - (now - WIN)) / WIN) * (W - 1), Y = (c) => 6 + H - ((c - lo) / (hi - lo)) * H;
      let grid = ''; for (let g = lo; g <= hi; g += 10) grid += '<line x1="0" x2="' + W + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '" stroke="#323746" stroke-width="1"/><text x="' + (W + 6) + '" y="' + (Y(g) + 4).toFixed(1) + '" fill="#6f788f" font-size="11">' + g + '\u00B0</text>';
      const pts = hs.map((p) => X(p).toFixed(1) + ' ' + Y(p.c).toFixed(1)), line = pts.length > 1 ? 'M' + pts.join(' L') : '', last = hs[hs.length - 1];
      const area = pts.length > 1 ? line + ' L' + X(last).toFixed(1) + ' ' + (H + 6) + ' L' + X(hs[0]).toFixed(1) + ' ' + (H + 6) + ' Z' : '';
      ch.innerHTML = '<svg viewBox="0 0 ' + (W + 36) + ' ' + (H + 14) + '" width="' + (W + 36) + '" height="' + (H + 14) + '" style="direction:ltr;display:block">' + grid + (area ? '<path d="' + area + '" fill="#3b82f6" fill-opacity="0.10"/><path d="' + line + '" fill="none" stroke="#3b82f6" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' : '') + '<circle cx="' + X(last).toFixed(1) + '" cy="' + Y(last.c).toFixed(1) + '" r="3.5" fill="#3b82f6"/></svg><div class="muted tax"><span>' + T('tempAgo') + '</span><span>' + T('tempNowLbl') + '</span></div>';
      const fm = (x) => '\u200E' + Math.round(x) + ' \u00B0C';
      st.replaceChildren(h('div', {}, T('tempMax'), h('b', {}, fm(mx))), h('div', {}, T('tempAvg'), h('b', {}, fm(av))), h('div', {}, T('tempMin'), h('b', {}, fm(mn))));
    } else {
      v.textContent = T('tempNA'); v.className = 'big sm'; v.style.fontSize = '22px'; lv.textContent = ''; ch.replaceChildren(); st.replaceChildren();
      n.textContent = (t && t.hint === 'hwinfo-off' ? T('tempHintHw') : t && t.hint === 'coretemp-off' ? T('tempHintCt') : t && t.hint === 'pawnio-admin' ? T('pioAdminNote') : T('tempNAnote'));
      if (!$('#pioBox')) { const b = pioButtons(t && t.hint, () => { state.tempHist = []; startTemp(); }); b.id = 'pioBox'; n.after(b); }
    }
  }
  function startTemp() {
    const id = state.tempLoop = (state.tempLoop || 0) + 1;
    const tick = async () => {
      if (id !== state.tempLoop || !$('#tempVal')) return;
      if (!document.hidden) { const t = await call('cpu:temp', { live: true }); if (id !== state.tempLoop || !$('#tempVal')) return; drawTemp(t); }
      setTimeout(tick, 5000);
    };
    tick();
  }
  startTemp(); // starts at once; it does not wait for the health scan
}

// ---------- Clean / Privacy (shared list) ----------
function cleanList(groups, container, state2, manual = false) {
  const items = () => state2.items || []; // read live: the list is filled after the scan, not when the page opens
  const sel = state2.sel;
  const sum = () => items().filter((i) => sel[i.id]).reduce((a, i) => a + i.size, 0);
  const canSelect = (i) => i.info?.status === 'action' || (['found', undefined].includes(i.info?.status) && !!(i.count || i.size));
  const label = h('b', {});
  const upd = () => { label.textContent = T('selected') + ': ' + fmt(sum()); btn.disabled = !items().some((i) => sel[i.id]); };
  const btn = h('button', { onclick: async () => {
    const ids = items().filter((i) => sel[i.id]).map((i) => i.id);
    const notes = manual ? ids.map((id) => T('c_' + id)) : [];
    if (ids.some((id) => items().find((i) => i.id === id).safety === 'review' && id !== 'recycle')) notes.push(T('trashNote'));
    if (ids.includes('recycle')) notes.push(T('recycleNote'));
    if (!(await confirmBox(T('confirmClean') + ' (' + fmt(sum()) + ')', notes, T('cleanSelected')))) return;
    btn.disabled = true; btn.textContent = T('analyzing');
    const r = await call('clean:run', ids);
    if (r.error) toast(T(r.error)); else toast(T('cleanedDone') + ': ' + T('freed') + ' ' + fmt(r.freed) + ', ' + r.deleted + ' ' + T('files') + ', ' + r.skipped + ' ' + T('skipped'), 9000);
    state2.items = null; await rescan();
  } }, T('cleanSelected'));
  async function rescan() {
    container.replaceChildren(h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing')));
    const r = await call('clean:scan', groups);
    if (!Array.isArray(r)) { container.replaceChildren(twError(r)); return; }
    btn.textContent = T('cleanSelected'); state2.items = r;
    for (const i of r) {
      if (!canSelect(i) || i.info?.status === 'action' || i.info?.status === 'partial') sel[i.id] = false;
      else if (sel[i.id] == null) sel[i.id] = !manual && i.safety === 'safe';
    }
    draw();
  }
  function draw() {
    const its = state2.items;
    container.replaceChildren(
      h('div', { class: 'list' }, its.map((i) => {
        const cb = h('input', { type: 'checkbox', checked: !!sel[i.id], disabled: !canSelect(i), 'aria-label': T('c_' + i.id), onchange: (e) => { sel[i.id] = e.target.checked; upd(); } });
        const sample = i.sample && i.sample.length ? h('details', {}, h('summary', {}, T('previewList') + ' (' + i.sample.length + (i.count > i.sample.length ? '+' : '') + ')'), i.sample.map((f) => h('div', {}, f.path + '  (' + fmt(f.size) + ')'))) : null;
        return h('div', { class: 'item' }, cb,
          h('div', { class: 't' }, h('b', {}, T('c_' + i.id)), h('span', {}, T('c_' + i.id + '_w')),
            i.info ? h('div', { class: ['partial','unavailable'].includes(i.info.status) ? 'wr' : 'muted', style: 'font-size:12px' }, twScanState(i.info)) : null,
            twScanCounts(i.info) ? h('div', { class: 'muted', style: 'font-size:12px' }, twScanCounts(i.info)) : null, sample),
          i.admin && !(state.sys && state.sys.admin) ? h('span', { class: 'tag admin' }, T('needsAdmin')) : null,
          h('span', { class: 'tag ' + i.safety }, T(i.safety)),
          h('span', { class: 'sz' }, ['unavailable','absent','action'].includes(i.info?.status) ? '' : (i.id === 'recycle' || i.size ? fmt(i.size) : (i.count ? twNum(i.count) : '0 B'))));
      })),
      h('div', { class: 'row' }, btn, label));
    upd();
  }
  if (state2.items) draw(); else rescan();
  return rescan;
}
const cleanState = { sel: {}, items: null }, privState = { sel: {}, items: null };
function tempReviewEntry(m) { const preset=state.cleanPreset===true;state.cleanPreset=false;tempReviewPage(m,cleanPage,preset); }
function cleanPage(m) {
  m.append(twCallout(tw('Advanced'), tw('TempAdvancedNote')));
  const c = h('div', {}); m.append(c);
  const re = cleanList(['clean'], c, cleanState, true);
  const dupBtn = h('button', { class: 'sec', onclick: () => go('duplicates') }, T('findDupes'));
  m.append(h('p', { class: 'ok', style: 'font-size:13px' }, T('neverTouch')), h('div', { class: 'row' }, h('button', { class: 'sec', onclick: () => { cleanState.items = null; re(); } }, T('scan')), dupBtn));
}
function privacy(m) {
  m.append(h('h1', {}, T('privTitle')), h('p', { class: 'sub' }, T('privSub')));
  const c = h('div', {}); m.append(c);
  cleanList(['privacy'], c, privState);
  m.append(h('h1', { style: 'margin-top:26px;font-size:18px' }, T('shredTitle')), h('p', { class: 'sub' }, T('shredSub')));
  const out = h('div', { class: 'list' });
  let picked = [];
  const go2 = h('button', { class: 'danger', disabled: true, onclick: async () => {
    if (!(await confirmBox(T('shredConfirm'), picked, T('fdWipeBtn'), true))) return;
    const r = await runJob(T('shredTitle'), () => call('shred:run', picked)); if (!r) return; toast(T('shredded') + ': ' + r.n + (r.failed ? '  |  ' + T('failed') + ': ' + r.failed : ''), r.failed ? 9000 : undefined); picked = []; out.replaceChildren(); go2.disabled = true;
  } }, T('shredTitle'));
  m.append(h('div', { class: 'row' }, h('button', { class: 'sec', onclick: async () => { picked = await call('shred:pick'); out.replaceChildren(...picked.map((p) => h('div', { class: 'item' }, p))); go2.disabled = !picked.length; } }, T('pickFiles')), go2), out);
  wipeSection(m);
}

// ---------- Optimize ----------
async function optimize(m) {
  m.append(h('h1', {}, T('optTitle')), h('p', { class: 'sub' }, T('optNote')));
  const list = await call('opt:list');
  if (list.error) { m.append(h('p', { class: 'bd' }, list.error)); return; }
  state.opt = list;
  const presetKeys = ['balanced', 'gaming', 'battery', 'custom'];
  const body = h('div', {});
  const pills = h('div', { class: 'pills' });
  function pick(p) {
    state.preset = p;
    if (p !== 'custom') for (const t of list) state.optSel[t.id] = !!t.presets[p] && !t.applied && !(t.ssdOnly && state.sys && state.sys.ssd === false);
    if (p === 'battery') state.optSel.power_balanced_battery = true;
    draw();
  }
  if (!Object.keys(state.optSel).length) for (const t of list) state.optSel[t.id] = false;
  function draw() {
    pills.replaceChildren(...presetKeys.map((p) => h('span', { class: 'pill' + (state.preset === p ? ' on' : ''), onclick: () => pick(p) }, T('p_' + p))));
    const shown = list.filter((t) => t.id !== 'power_balanced_battery' || state.preset === 'battery');
    body.replaceChildren(
      h('div', { class: 'list' }, shown.map((t) => {
        const cb = h('input', { type: 'checkbox', checked: !!state.optSel[t.id] || t.applied, disabled: t.applied, onchange: (e) => { state.optSel[t.id] = e.target.checked; state.preset = 'custom'; } });
        return h('div', { class: 'item' }, h('label', { class: 'sw' }, cb, h('s')),
          h('div', { class: 't' }, h('b', {}, T('t_' + t.id)), h('span', { style: 'white-space:normal' }, T('t_' + t.id + '_i'))),
          t.ssdOnly ? h('span', { class: 'tag admin' }, T('ssdOnly')) : null,
          t.admin && !(state.sys && state.sys.admin) ? h('span', { class: 'tag admin' }, T('needsAdmin')) : null,
          t.applied ? h('span', { class: 'tag safe' }, T('applied')) : null);
      })),
      h('div', { class: 'row' },
        h('button', { onclick: async () => {
          const ids = list.filter((t) => state.optSel[t.id] && !t.applied).map((t) => t.id); if (!ids.length) return;
          if (!(await confirmBox(T('applySel') + ' (' + ids.length + ')?', [], T('applySel')))) return;
          const r = await call('opt:apply', ids);
          const bad = (r || []).filter((x) => !x.ok).length; toast(bad ? bad + ' ' + T('mFailedN') : T('ok'));
          state.optSel = {}; state.dash = null; go('optimize');
        } }, T('applySel')),
        h('button', { class: 'sec', onclick: async () => { const r = await call('opt:undoLast'); toast(r.none ? T('none') : r.ok ? 'OK' : T('failed') + ' (' + (r.failed || 0) + ')', r.ok || r.none ? undefined : 9000); state.dash = null; go('optimize'); } }, T('undoLast'))),
      h('div', { class: 'list', style: 'margin-top:20px' }, ['trim', 'dns'].map((a) => {
        const b = h('button', { class: 'sec', onclick: async () => { b.disabled = true; const r = await runJob(T('a_' + a), () => call('opt:action', a)); if (r) toast(r.msg || (r.ok ? T('ok') : T('failed')), 9000); b.disabled = false; } }, T('run'));
        return h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, T('a_' + a))), b);
      })));
  }
  m.append(h('div', { class: 'row' }, h('span', { class: 'muted' }, T('presets') + ':'), pills), body);
  draw();
}

// ---------- Startup ----------
let undo = null;
function startupReviewEntry(m) { startupReview(m, startup); }
async function startup(m, nested = false) {
  if (!nested) m.append(h('h1', {}, T('startupTitle')), h('p', { class: 'sub' }, T('startupSub')));
  const l = await call('startup:list');
  if (l.error || !Array.isArray(l)) { m.append(h('p', { class: 'bd' }, l.error || T('none'))); return; }
  if (!l.length) m.append(h('p', { class: 'muted' }, T('none')));
  const sg = await call('startup:suggest');
  if (Array.isArray(sg) && sg.length) {
    const pick = {}; sg.forEach((e) => { pick[e.id] = true; });
    let done = [];
    const msg = h('span', { class: 'muted' });
    const card = h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('sugTitle')), h('p', { class: 'muted' }, T('sugNote')),
      ...sg.map((e) => h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: true, onchange: (ev) => { pick[e.id] = ev.target.checked; } }), e.name)),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { onclick: async () => {
          const ids = sg.filter((e) => pick[e.id]).map((e) => e.id); if (!ids.length) return;
          if (!(await confirmBox(T('sugConfirm') + ' (' + ids.length + ')', sg.filter((e) => pick[e.id]).map((e) => e.name), T('confirmStartupOff')))) return;
          done = []; for (const id of ids) { const ok = await call('startup:set', id, false); if (ok && !ok.error) done.push(id); }
          state.dash = null; msg.textContent = T('sugDone') + ': ' + done.length + (done.length < ids.length ? ' (' + T('needsAdmin') + ')' : '');
          if (done.length) { undo.hidden = false; }
        } }, T('sugApply')),
        (() => { var u = h('button', { class: 'sec', hidden: true, onclick: async () => { for (const id of done) await call('startup:set', id, true); done = []; u.hidden = true; state.dash = null; msg.textContent = T('sugUndone'); setTimeout(() => go('startup'), 600); } }, T('sugUndo')); undo = u; return u; })(), msg));
    m.append(card);
  }
  m.append(h('div', { class: 'list' }, l.sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
    const cb = h('input', { type: 'checkbox', checked: e.enabled, onchange: async (ev) => { const ok = await call('startup:set', e.id, ev.target.checked); if (!ok || ok.error) { toast(T('needsAdmin')); ev.target.checked = !ev.target.checked; } else state.dash = null; } });
    return h('div', { class: 'item' }, h('label', { class: 'sw' }, cb, h('s')), h('div', { class: 't' }, h('b', {}, e.name), h('span', {}, e.command)), h('span', { class: 'tag admin' }, e.source));
  })));
}

// ---------- Apps ----------
const appKey = (a) => a.name + '|' + a.version;
const pendingUninstalls = new Map();
const leftBox = h('div', { 'aria-live': 'polite' });
let uninstallTimer = null, inventoryRequest = null, updateAppsInventory = null;
function readAppsInventory() {
  if (inventoryRequest) return inventoryRequest;
  inventoryRequest = (async () => {
    const list = await call('apps:list');
    if (Array.isArray(list)) {
      const keys = new Set(list.map(appKey));
      for (const [key, pending] of pendingUninstalls) {
        if (keys.has(key)) continue;
        pendingUninstalls.delete(key);
        const stillInstalled = list.some((a) => String(a.name).trim().toLowerCase() === pending.name.trim().toLowerCase());
        leftOffer(key, pending.name, stillInstalled ? 'loStillInstalled' : null);
        if (state.page !== 'apps') toast(T(stillInstalled ? 'loStillInstalled' : 'loAutoNotice'));
      }
    }
    updateAppsInventory?.(list);
    return list;
  })().finally(() => { inventoryRequest = null; });
  return inventoryRequest;
}
function pollUninstalls() {
  if (uninstallTimer !== null) return;
  const tick = async () => {
    uninstallTimer = null;
    for (const [key, pending] of pendingUninstalls) {
      if (Date.now() < pending.expires) continue;
      pendingUninstalls.delete(key);
      if (state.page === 'apps') toast(T('loUninstallUnconfirmed'));
    }
    try { await readAppsInventory(); } catch (_) { updateAppsInventory?.(null); }
    finally { if (pendingUninstalls.size && uninstallTimer === null) uninstallTimer = setTimeout(tick, 4000); }
  };
  uninstallTimer = setTimeout(tick, 4000);
}
function leftOffer(key, name, blocked = null) {
  const KINDS = { folder: 'lo_kFolder', appdata: 'lo_kData', shortcut: 'lo_kLnk', regkey: 'lo_kReg', service: 'lo_kSvc', task: 'lo_kTask' };
    const card = h('div', { class: 'card', style: 'margin-bottom:12px' }); leftBox.prepend(card);
    const close = () => card.remove();
    if (blocked) { card.append(h('h3', {}, name), h('p', { class: 'wr' }, T(blocked)), h('button', { class: 'sec', onclick: close }, T('lo_close'))); return; }
    void scanIt();
    async function scanIt() {
      card.replaceChildren(h('h3', {}, key ? T('lo_done').replace('{n}', name) : name), h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ' + T('lo_scanning')));
      const r = await call('lo:scan', key, key ? '' : name).catch(() => null);
      if (!r || !Array.isArray(r.items) || r.ok === false) { card.replaceChildren(h('h3', {}, name), h('p', { class: 'wr' }, r?.error ? T(r.error) : r?.reason === 'nameTooGeneric' ? T('lo_generic') : T('lo_scanFail')), h('div', { class: 'row' }, h('button', { onclick: scanIt }, T('lo_scan')), h('button', { class: 'sec', onclick: close }, T('lo_close')))); return; }
      show(r);
    }
    function show(r) {
      const sel = new Set(r.items.filter((i) => i.basic).map((i) => i.id)); let advOpen = false;
      const rowOf = (i) => h('label', { class: 'lo-it' }, h('input', { type: 'checkbox', checked: sel.has(i.id), onchange: (e) => { if (e.target.checked) sel.add(i.id); else sel.delete(i.id); } }),
        h('div', { class: 'n' }, h('b', {}, T(KINDS[i.kind]) + (i.kind === 'service' || i.kind === 'task' ? ': ' + (i.label || i.name) : '')), h('div', { class: 'p' }, i.path || i.key || ''), i.size ? h('span', { class: 'muted' }, fmt(i.size)) : null));
      function draw2() {
        const basic = r.items.filter((i) => i.basic), adv = r.items.filter((i) => !i.basic);
        if (!r.items.length) { card.replaceChildren(h('h3', {}, name), h('p', { class: 'ok' }, T('lo_none')), h('div', { class: 'row' }, h('button', { onclick: close }, T('lo_close')))); return; }
        card.replaceChildren(h('h3', {}, name + ': ' + T('lo_found').replace('{n}', r.items.length)), h('p', { class: 'muted' }, T('lo_review')),
          basic.length ? h('div', { class: 'lo-grp' }, T('lo_basic')) : null, ...basic.map(rowOf),
          adv.length ? h('button', { class: 'sec', style: 'margin-top:10px', onclick: () => { advOpen = !advOpen; draw2(); } }, (advOpen ? '\u25BE ' : '\u25B8 ') + T('lo_adv') + ' (' + adv.length + ')') : null,
          advOpen ? h('p', { class: 'wr', style: 'font-size:12.5px' }, T('lo_advWarn')) : null, ...(advOpen ? adv.map(rowOf) : []),
          h('p', { class: 'muted', style: 'font-size:12px;margin-top:10px' }, T('lo_safety')),
          h('div', { class: 'row' }, h('button', { onclick: removeSel }, T('lo_remove')), h('button', { class: 'sec', onclick: close }, T('lo_close'))));
      }
      async function removeSel() {
        const ids = [...sel]; if (!ids.length) { toast(T('lo_pick')); return; }
        if (!(await confirmBox(T('lo_confirm').replace('{n}', ids.length), [], T('lo_remove')))) return;
        card.replaceChildren(h('h3', {}, name), h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ' + T('lo_removing')));
        const x = await call('lo:clean', r.token, ids);
        if (x.error) { card.replaceChildren(h('h3', {}, name), h('p', { class: 'wr' }, x.error === 'restorePointRequired' ? T('lo_rpRequired') : T(x.error)), h('div', { class: 'row' }, h('button', { onclick: close }, T('lo_close')))); return; }
        const adminFail = (x.results || []).some((y) => !y.ok && y.reason === 'admin');
        card.replaceChildren(h('h3', { class: 'ok' }, T('lo_removed').replace('{n}', x.done)), x.failed ? h('p', { class: 'wr' }, T('lo_failed').replace('{n}', x.failed) + (adminFail ? ' ' + T('lo_needAdmin') : '')) : null,
          h('p', { class: 'muted' }, (x.restorePoint ? T('lo_rp') + ' ' : T('lo_noRp') + ' ') + T('lo_undoNote')),
          h('div', { class: 'row' }, h('button', { class: 'sec', onclick: async (e) => { e.target.disabled = true; const u = await call('lo:undo', x.ts); e.target.textContent = u && u.restored != null ? T('lo_undone').replace('{n}', u.restored) : T('failed'); } }, T('lo_undo')), h('button', { class: 'sec', onclick: () => call('lo:bin') }, T('lo_bin')), h('button', { onclick: close }, T('lo_close'))));
      }
      draw2();
    }
}
async function apps(m) {
  m.append(h('h1', {}, T('appsTitle')), h('p', { class: 'sub' }, T('appsSub')));
  let l = [], readFailed = false;
  const nameIn = h('input', { type: 'text', placeholder: T('lo_byNamePh') });
  const byName = h('details', { style: 'margin:0 0 12px' }, h('summary', { class: 'muted', style: 'cursor:pointer' }, T('lo_byName')), h('div', { class: 'row', style: 'margin-top:8px' }, nameIn, h('button', { class: 'sec', onclick: () => { const v = nameIn.value.trim(); if (v.length >= 3) leftOffer('', v); else toast(T('lo_nameShort')); } }, T('lo_scan'))));
  const q = h('input', { type: 'text', placeholder: T('search') });
  let sortBy = 'size';
  const sortSel = h('select', { onchange: (e) => { sortBy = e.target.value; draw(); } }, [['size', T('sortSize')], ['name', T('sortName')], ['date', T('sortDate')]].map(([v, t]) => h('option', { value: v }, t)));
  const out = h('div', { class: 'list' });
  function refresh(list) {
    if (!out.isConnected) return;
    readFailed = !Array.isArray(list);
    if (!readFailed) l = list;
    draw();
  }
  updateAppsInventory = refresh;
  const reload = () => readAppsInventory().catch(() => refresh(null));
  function draw() {
    const f = l.filter((a) => a.name.toLowerCase().includes(q.value.toLowerCase())).sort((x, y) => sortBy === 'name' ? x.name.localeCompare(y.name) : sortBy === 'date' ? String(y.installDate || '').localeCompare(String(x.installDate || '')) : (y.sizeKB || 0) - (x.sizeKB || 0));
    out.replaceChildren(...f.map((a) => {
      const edge = a.uninstallAvailability === 'unverifiedEdge', wait = pendingUninstalls.has(appKey(a));
      const size = a.sizeKB ? fmt(a.sizeKB * 1024) : '';
      return h('div', { class: 'item' + (edge ? ' edgeInventory' : '') }, h('div', { class: 't' }, h('b', {}, a.name), h('span', {}, [a.publisher, a.version, a.installDate].filter(Boolean).join('  |  ')),
        edge ? h('p', { class: 'muted edgeInstallNote' }, T('appsEdgeUnavailable')) : null),
        h('span', { class: 'sz', title: size ? T('appsSizeEstimate') : '' }, size, edge && size ? h('small', { class: 'muted' }, T('appsEstimated')) : null),
        edge ? null : wait ? h('span', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('uninstalling'))
          : h('button', { class: 'sec', onclick: async () => { if (await confirmBox(T('confirmUninstall') + ' ' + a.name + '?', [], T('confirmOpenUninstaller'))) { const started = await call('apps:uninstall', a.id); if (started !== true) { toast(T(started?.error === 'rmQueueBusy' ? 'rmQueueBusy' : started?.reason === 'unverifiedEdge' ? 'appsEdgeUnavailable' : 'failed')); return; } state.dash = null; pendingUninstalls.set(appKey(a), { name: a.name, expires: Date.now() + 10 * 60000 }); draw(); pollUninstalls(); } } }, T('uninstall')));
    }));
    if (!f.length && !readFailed) out.replaceChildren(h('p', { class: 'muted' }, T('none')));
    if (readFailed) out.prepend(h('p', { class: 'wr', role: 'status' }, T('appsReadFailed')));
  }
  const onFocus = () => { if (out.isConnected) reload(); };
  window.addEventListener('focus', onFocus);
  new MutationObserver((_, ob) => { if (!out.isConnected) { if (updateAppsInventory === refresh) updateAppsInventory = null; window.removeEventListener('focus', onFocus); ob.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
  q.addEventListener('input', draw);
  m.append(leftBox, h('div', { class: 'row' }, q, sortSel, h('button', { class: 'sec', onclick: reload }, T('refresh'))), byName, out); out.replaceChildren(loading()); await reload();
}

// ---------- Big files ----------
const bigModel = { where: 'common', path: null, min: 100, kind: '', result: null, active: false, picking: false, progress: null, stopping: false };
let bigPaint = () => {};
async function disk(m) {
  m.append(h('h1', {}, T('diskTitle')), h('p', { class: 'sub' }, T('diskSub')));
  const b = bigModel;
  const min = h('input', { type: 'number', value: b.min, min: 10, max: 5000, step: 1, style: 'width:100px', 'aria-label': T('minSize'), oninput: () => { b.min = min.value; b.result = null; bigPaint(); } });
  const out = h('div', { class: 'list' });
  const status = h('p', { class: 'muted', role: 'status' });
  const where = h('select', { class: 'big-scope', 'aria-label': T('bigWhere') }, h('option', { value: 'common' }, T('dupWhereCommon')), h('option', { value: 'folder' }, T('dupWhereFolder')));
  const folder = h('button', { class: 'sec', onclick: pick }, T('dupChangeFolder'));
  const folderName = h('span', { class: 'muted tw-path', dir: 'auto' });
  const volumeNote = h('p', { class: 'muted' });
  const kind = h('select', { 'aria-label': T('bigKind'), onchange: () => { b.kind = kind.value; paintResults(); } }, [['', T('kindAll')], ['videos', T('kindVideos')], ['archives', T('kindArchives')], ['other', T('kindOther')]].map(([v, t]) => h('option', { value: v, selected: b.kind === v }, t)));
  const scan = h('button', { onclick: start }, T('scan'));
  const stop = h('button', { class: 'sec', hidden: true, onclick: async () => { b.stopping = true; bigPaint(); await call('disk:bigStop'); } }, T('bigStop'));
  const value = () => b.where === 'drive' ? 'drive:' + b.path : b.where;
  const paint = bigPaint = (results = true) => {
    if (!out.isConnected) return;
    where.value = value();
    where.disabled = folder.disabled = scan.disabled = b.active || b.picking;
    min.disabled = b.active;
    folder.hidden = b.where !== 'folder';
    folderName.textContent = b.where === 'folder' ? b.path : '';
    stop.hidden = !b.active;
    stop.disabled = b.stopping;
    status.textContent = b.stopping ? T('bigStopping') : b.active ? (b.progress ? T('bigScanningCounts').replace('{files}', twNum(b.progress.checked)).replace('{folders}', twNum(b.progress.dirs)) : T('bigScanning')) : '';
    if (results) paintResults();
  };
  async function pick() {
    b.picking = true; bigPaint(false);
    try {
      const p = await call('disk:bigPick');
      if (typeof p === 'string') { b.where = 'folder'; b.path = p; b.result = null; }
      else if (p?.error) toast(T('bigInvalidScope'));
    } catch (_) { toast(T('bigInvalidScope')); }
    finally { b.picking = false; bigPaint(); }
  }
  where.addEventListener('change', () => {
    const next = where.value;
    if (next === 'folder') { void pick(); return; }
    b.where = next.startsWith('drive:') ? 'drive' : 'common';
    b.path = b.where === 'drive' ? next.slice(6) : null;
    b.result = null; bigPaint();
  });
  async function start() {
    if (b.active || b.picking || !min.reportValidity()) return;
    b.active = true; b.result = b.progress = null;
    bigPaint();
    const off = window.api.on('disk:bigProgress', (p) => { b.progress = p; bigPaint(false); });
    try { b.result = await call('disk:big', +min.value, { where: b.where, path: b.path }); }
    catch (_) { b.result = { error: 'failed' }; }
    finally { off(); b.active = b.stopping = false; bigPaint(); }
  }
  function paintResults() {
    const r = b.result;
    if (!r) { out.replaceChildren(); return; }
    const l = Array.isArray(r) ? r : r.files;
    if (!Array.isArray(l)) { out.replaceChildren(twError(r)); return; }
    const kinds = { videos: /\.(mp4|mkv|avi|mov|wmv|webm|ts)$/i, archives: /\.(iso|zip|rar|7z|tar|gz|img|vhdx?)$/i };
    const shown = l.filter((f) => !b.kind || (b.kind === 'other' ? !kinds.videos.test(f.path) && !kinds.archives.test(f.path) : kinds[b.kind].test(f.path)));
    const tot = h('p', { class: 'muted' }, shown.length + ' ' + T('files') + '  |  ', h('bdi', { dir: 'ltr' }, fmt(shown.reduce((x, f) => x + f.size, 0))));
    out.replaceChildren(r.info ? h('p', { class: ['partial','unavailable'].includes(r.info.status) ? 'wr' : 'muted', role: 'status' }, r.stopped ? T('bigStopped') : twScanState(r.info), ' · ', twScanCounts(r.info)) : null,
      r.total > l.length ? h('p', { class: 'muted' }, tw('ScanTopFiles').replace('{shown}', twNum(l.length)).replace('{total}', twNum(r.total))) : null,
      shown.some((f) => f.canTrash === false) && !r.stopped ? h('p', { class: 'muted' }, T('bigOutsideReadOnly')) : null,
      shown.length || ['found','empty'].includes(r.info?.status) ? tot : null,
      ...(shown.length ? shown.map((f) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, h('bdi', { dir: 'auto' }, f.path.split(/[\\/]/).pop())), h('span', { title: f.path }, h('bdi', { dir: 'auto' }, f.path))), h('span', { class: 'sz' }, h('bdi', { dir: 'ltr' }, fmt(f.size))),
        h('button', { class: 'sec', onclick: () => call('disk:reveal', f.path) }, T('showFolder')),
        f.canTrash === true ? h('button', { class: 'danger', onclick: async () => {
          if (!(await confirmBox(T('toBin') + '?', [f.path], T('toBin')))) return;
          const ok = await call('disk:trash', f.path);
          if (ok !== true) { toast(T('bigTrashFailed')); return; }
          r.files = r.files.filter((item) => item.path !== f.path); r.total = Math.max(0, r.total - 1); bigPaint();
        } }, T('toBin')) : null)) : b.kind && l.length ? [h('p', { class: 'muted' }, T('none'))] : []));
  }
  const controls = h('div', { class: 'card measured-task' }, h('div', { class: 'row' }, h('span', { class: 'muted' }, T('bigWhere')), where, folder, folderName), volumeNote,
    h('div', { class: 'row' }, h('span', { class: 'muted' }, T('minSize')), min, kind, scan, stop), status);
  m.append(controls, out);
  if (b.where === 'drive') where.append(h('option', { value: value() }, T('dupWhereDrive') + ' ' + b.path));
  paint();
  volumeNote.textContent = T('bigDrivesLoading');
  const drives = await call('disk:bigDrives').catch(() => null);
  if (!controls.isConnected) return;
  where.querySelectorAll('option').forEach((o) => { if (o.value.startsWith('drive:')) o.remove(); });
  for (const d of drives?.items || []) where.append(h('option', { value: 'drive:' + d.root }, T('dupWhereDrive') + ' ' + d.root + (d.name ? ' · ' + d.name : '')));
  if (b.where === 'drive' && !Array.from(where.options).some((o) => o.value === value())) where.append(h('option', { value: value() }, T('dupWhereDrive') + ' ' + b.path));
  volumeNote.textContent = !drives || drives.error ? T('bigDrivesUnavailable') : '';
  paint(false);
}

// ---------- Restore ----------
async function restore(m) {
  m.append(h('h1', {}, T('restoreTitle')), h('p', { class: 'sub' }, T('restoreSub')));
  const cnt = await call('opt:undoCount');
  const rp = h('div', { class: 'list' });
  m.append(h('div', { class: 'row' },
    h('button', { onclick: async (e) => { e.target.disabled = true; const r = await call('restore:create'); toast(r.ok ? T('rpDone') : T('rpFail') + (r.msg ? ': ' + r.msg : ''), 9000); e.target.disabled = false; load(); } }, T('createRP')),
    h('button', { class: 'sec', onclick: () => call('restore:open') }, T('openRP'))),
    h('div', { class: 'card', style: 'margin:14px 0' }, h('h3', {}, T('undoCount') + ': ' + (typeof cnt === 'number' ? cnt : 0)), h('button', { class: 'sec', onclick: async () => { if (await confirmBox(T('undoAll') + '?', [], T('undoAll'))) { const r = await call('opt:undoAll'); toast(r && r.ok ? 'OK' : T('failed') + ' (' + ((r && r.failed) || 0) + ')', r && r.ok ? undefined : 9000); go('restore'); } } }, T('undoAll'))),
    h('h3', {}, T('rpList')), rp);
  async function load() {
    const l = await call('restore:list');
    const arr = Array.isArray(l) ? l : l && !l.error ? [l] : [];
    rp.replaceChildren(...(arr.length ? arr.map((r) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, r.Description), h('span', {}, String(r.Time || '').replace('T', ' '))))) : [h('p', { class: 'muted' }, T('none'))]));
  }
  load();
  const logs = await call('clean:log');
  m.append(h('h3', { style: 'margin-top:20px' }, T('lastCleans')), h('div', { class: 'list' }, (Array.isArray(logs) && logs.length ? logs.slice().reverse() : []).map((l) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, new Date(l.t).toLocaleString()), h('span', {}, (l.auto ? 'Auto  |  ' : '') + l.summary.deleted + ' ' + T('files') + ', ' + l.summary.skipped + ' ' + T('skipped'))), h('span', { class: 'sz' }, fmt(l.summary.freed))))));
  const on = await call('sched:status');
  m.append(h('h3', { style: 'margin-top:20px' }, T('schedTitle')), h('p', { class: 'sub' }, T('schedSub') + ' ' + tw('TempScheduledNote')), h('div', { class: 'row' },
    h('button', { onclick: async () => { const ok = await call('sched:set', true); toast(ok === true ? T('ok') : T('needsAdmin')); go('restore'); } }, T('schedOn')),
    h('button', { class: 'sec', onclick: async () => { await call('sched:set', false); go('restore'); } }, T('schedOff')),
    h('span', { class: on === true ? 'ok' : 'muted' }, on === true ? T('toggleOn') : T('toggleOff'))));
}

// ---------- Settings ----------
let selfRun = null, selfPaint = () => {};
async function settings(m) {
  const s = state.boot.settings;
  const set = async (patch) => {
    const next = await call('settings:set', patch);
    if (!next || next.error || !next.lang || !next.theme) { toast(T('failed')); if (state.page === 'settings') renderPage(); return; }
    state.boot.settings = next; applyLang(); renderNav(); renderPage();
  };
  m.append(h('h1', {}, T('setTitle')));
  const sel = (opts, cur, cb) => { const e = h('select', { onchange: (ev) => cb(ev.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t))); return e; };
  const stat = h('div', { class: 'muted update-state', role: 'status' });
  const prog = h('progress', { hidden: true, max: 100, 'aria-label': T('u_stDl') });
  const upd = h('div', {});
  const checkButton = h('button', { onclick: () => check(false) }, T('checkNow'));
  let rel = selfRun?.rel || null;
  function errorPanel(x) {
    if (x.error === 'checksum') { upd.replaceChildren(h('div', { class: 'fdc u-err' }, h('b', {}, T('u_failTitle')), h('p', { class: 'wr' }, T('u_checksum')), h('div', { class: 'row' }, h('button', { onclick: () => check(false) }, T('checkNow'))))); return; }
    const why = ({ cancelled: 'u_cancelled', blocked: 'u_blocked', download: 'u_dlFail', noFile: 'u_noFile', busy: 'jobBusy' })[x.error] || 'u_failGeneric';
    const again = ['noRelease', 'noFile', 'busy'].includes(x.error) ? () => check(false) : x.error === 'download' ? () => doInstall(selfRun?.mode || 'now') : () => doInstall('file');
    upd.replaceChildren(h('div', { class: 'fdc u-err' }, h('b', {}, T('u_failTitle')), h('p', { class: 'wr' }, T(why)),
      x.detail ? h('p', { class: 'muted measured-technical', dir: 'auto' }, x.detail) : null,
      x.error !== 'cancelled' && x.error !== 'download' ? h('p', { class: 'muted' }, T('u_fileSafe')) : null,
      h('div', { class: 'row' }, h('button', { onclick: again }, T('u_retry')), x.error !== 'cancelled' ? h('button', { class: 'sec', onclick: () => call('update:openDir') }, T('u_openFolder')) : null,
        rel?.page ? h('button', { class: 'sec', onclick: () => call('open:link', rel.page) }, T('u_browser')) : null)));
  }
  function finish(x) {
    if (x?.error || x?.ok !== true) { stat.textContent = ''; errorPanel(x?.error ? x : { error: 'unknown' }); return; }
    if (x.downloaded) { stat.textContent = T('u_downloaded'); upd.replaceChildren(h('div', { class: 'row' }, h('button', { onclick: () => doInstall('file') }, T('u_installNow')), h('button', { class: 'sec', onclick: () => call('update:openDir') }, T('u_openFolder')))); return; }
    if (x.onClose) { stat.textContent = T('u_onCloseSet'); upd.replaceChildren(h('div', { class: 'row' }, h('button', { class: 'sec', onclick: async () => { await call('update:cancelOnClose'); selfRun = { cancelledClose: true }; selfPaint(); } }, T('u_cancelOnClose')))); return; }
    stat.textContent = T('uInstallerStarted'); upd.replaceChildren();
  }
  selfPaint = () => {
    if (!stat.isConnected || !selfRun) return;
    const { busy, stage, transfer, result, cancelledClose } = selfRun;
    checkButton.disabled = busy === true;
    prog.hidden = true;
    if (cancelledClose) { stat.textContent = T('u_onCloseOff'); upd.replaceChildren(); return; }
    if (!busy) { finish(result); return; }
    const key = { start: 'uPreparing', download: 'uDownloading', retry: 'uRetrying', cache: 'uCheckingCache', verify: 'uVerifying', verified: 'uVerified', verifyLaunch: 'uVerifying', launch: 'uStartingInstaller' }[stage.s] || 'uPreparing';
    let message = T(key);
    if (stage.of && stage.n) message += ' · ' + T('u_attempt').replace('{n}', stage.n).replace('{of}', stage.of);
    let measured = null;
    if (stage.s === 'download') {
      const known = transfer?.total > 0 && transfer.got <= transfer.total;
      if (known) {
        const pct = Math.floor(100 * transfer.got / transfer.total);
        measured = h('bdi', { dir: 'ltr' }, pct + '% · ' + fmt(transfer.got) + ' / ' + fmt(transfer.total));
        prog.value = pct; prog.hidden = false;
      } else if (transfer) { message += ' · ' + T('uTotalUnknown'); measured = h('bdi', { dir: 'ltr' }, fmt(transfer.got)); }
      else message += ' · ' + T('uWaitingForBytes');
    }
    stat.replaceChildren(message, measured ? ' · ' : null, measured);
    upd.replaceChildren();
  };
  async function doInstall(mode) {
    if (selfRun?.busy) return;
    const job = selfRun = { busy: true, rel, mode, stage: { s: 'start' }, transfer: null };
    selfPaint();
    const o1 = window.api.on('update:progress', (p) => { if (job.stage.s !== 'download') return; job.transfer = p; selfPaint(); });
    const o2 = window.api.on('update:stage', (e) => { job.stage = e; job.transfer = null; selfPaint(); });
    try { job.result = mode === 'file' ? await call('update:installFile') : await call('update:install', mode, rel?.tag); }
    catch (_) { job.result = { error: 'unknown' }; }
    finally { o1(); o2(); job.busy = false; selfPaint(); }
  }
  async function check(auto) {
    if (selfRun?.busy || checkButton.disabled) return;
    selfRun = null; rel = null;
    checkButton.disabled = true;
    stat.textContent = T('uChecking'); upd.replaceChildren(); prog.hidden = true;
    let r;
    try { r = await call(auto ? 'update:auto' : 'update:check'); }
    catch (_) { r = { error: T('failed') }; }
    finally { checkButton.disabled = false; }
    if (!stat.isConnected) return;
    if (r?.skip) { stat.textContent = ''; return; }
    if (!r || r.error) { stat.textContent = T('updateFail') + (r?.error ? ': ' + r.error : ''); return; }
    if (!r.newer) { stat.textContent = T('upToDate') + ' (' + r.current + ')'; return; }
    rel = r.latest;
    if (r.checksumRequired) { stat.textContent = ''; errorPanel({ error: 'checksum' }); return; }
    stat.textContent = T('newVersion') + ': ' + r.latest.tag + (r.latest.prerelease ? ' (pre-release)' : '') + (r.skipped ? '  |  ' + T('u_wasSkipped') : '');
    const st = state.boot.settings;
    upd.replaceChildren(h('pre', { style: 'white-space:pre-wrap;font:12px inherit;color:var(--mu)' }, (r.latest.notes || '').slice(0, 800)),
      h('div', { class: 'row' }, h('button', { onclick: () => doInstall(st.updDownloadOnly || st.updOnClose ? 'auto' : 'now') }, st.updDownloadOnly ? T('u_dlOnlyBtn') : st.updOnClose ? T('u_dlCloseBtn') : T('installUpdate')),
        h('button', { class: 'sec', onclick: async () => { await call('update:skip', r.latest.tag); await set({ updSkip: r.latest.tag }); } }, T('u_skip'))));
  }
  const adv = h('div', { class: 'u-adv', hidden: !state.updAdv },
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!s.updDownloadOnly, onchange: (e) => set({ updDownloadOnly: e.target.checked, updOnClose: e.target.checked ? false : s.updOnClose }) }), T('u_optDlOnly')),
    h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!s.updOnClose, onchange: (e) => set({ updOnClose: e.target.checked, updDownloadOnly: e.target.checked ? false : s.updDownloadOnly }) }), T('u_optOnClose')),
    h('div', { class: 'row' }, h('span', {}, T('u_freq')), sel([['start', T('u_fStart')], ['daily', T('u_fDaily')], ['weekly', T('u_fWeekly')]], s.updFreq || 'start', (v) => set({ updFreq: v }))),
    s.updSkip ? h('div', { class: 'row' }, h('span', {}, T('u_skipped') + ': ' + s.updSkip), h('button', { class: 'sec', onclick: () => set({ updSkip: '' }) }, T('u_unskip'))) : null,
    h('p', { class: 'muted', style: 'font-size:12px' }, T('u_autoRetry')),
    h('div', { class: 'row' }, h('button', { class: 'sec', onclick: () => call('open:link', 'https://github.com/Bplus-Software/Bplus-windows-tweaks/releases') }, T('u_ghPage')), h('button', { class: 'sec', onclick: () => call('update:openDir') }, T('u_openFolder'))));
  m.append(
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('div', { class: 'row' }, h('span', {}, T('language')), sel([['auto', T('auto')], ['en', 'English'], ['ar', 'العربية']], s.lang, (v) => set({ lang: v })), h('span', {}, T('theme')), sel([['dark', T('dark')], ['light', T('light')]], s.theme, (v) => set({ theme: v })))),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('updates') + '  |  ' + T('version') + ' ' + state.boot.version),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.autoCheck, onchange: (e) => set({ autoCheck: e.target.checked }) }), T('autoCheck')),
      h('div', { class: 'row' }, h('span', {}, T('u_channel')), sel([['stable', T('u_stable')], ['pre', T('u_pre')]], s.includePre ? 'pre' : 'stable', (v) => set({ includePre: v === 'pre' }))),
      h('div', { class: 'row', style: 'margin-top:10px' }, checkButton, h('button', { class: 'sec', id: 'advBtn', onclick: (ev) => { state.updAdv = !state.updAdv; adv.hidden = !state.updAdv; ev.target.textContent = (state.updAdv ? '\u25BE ' : '\u25B8 ') + T('u_advanced'); } }, (state.updAdv ? '\u25BE ' : '\u25B8 ') + T('u_advanced'))), stat, prog, upd, adv),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('trayTitle')),
      (() => { const st = h('input', { type: 'checkbox', checked: !!s.trayStart, disabled: !s.tray });
        const kp = h('input', { type: 'checkbox', checked: !!s.tray, onchange: async (e) => { const r = await call('tray:set', { tray: e.target.checked }); if (r && r.ok) { Object.assign(state.boot.settings, r.settings); st.disabled = !r.settings.tray; st.checked = !!r.settings.trayStart; } else { e.target.checked = !e.target.checked; toast(T('failed')); } } });
        st.onchange = async (e) => { const r = await call('tray:set', { trayStart: e.target.checked }); if (r && r.ok) Object.assign(state.boot.settings, r.settings); else { e.target.checked = !e.target.checked; toast(T('failed')); } };
        return h('div', {}, h('label', { class: 'row' }, kp, T('trayKeep')), h('label', { class: 'row' }, st, T('trayStart'))); })(),
      h('p', { class: 'muted', style: 'font-size:12px' }, T('trayNote'))),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('pioSetTitle')), pioSettings()),
    bootSettings(s),
    h('div', { class: 'card' }, h('h3', {}, T('about')), h('p', {}, 'B+ Windows Tweaks ' + state.boot.version + '  |  Bplus Software'), h('p', { class: 'muted' }, T('developedBy') + ' Basem Helmy (أبو عمر)  |  basem.sadoun@gmail.com'), h('p', { class: 'muted' }, T('fatherPrayer')),
      h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'sec', onclick: () => call('open:link', 'mailto:basem.sadoun@gmail.com') }, T('contactMail')), h('button', { class: 'sec', onclick: () => call('open:link', 'https://www.facebook.com/share/1Dc1WUNHUF/') }, T('facebookPage')), h('button', { class: 'sec', onclick: () => call('open:link', 'https://youtube.com/@basem.sadoun') }, T('youtubeCh'))),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'sec', onclick: () => call('open:link', 'https://github.com/Bplus-Software') }, T('githubPage')), h('button', { class: 'sec', onclick: () => call('open:logs') }, T('openLogs')))));
  selfPaint();
}

function bootSettings(s) {
  let generation = 0;
  const status = h('p', { class: 'muted', role: 'status' });
  const traceLine = h('p', { class: 'muted', hidden: true });
  const preview = h('button', { class: 'sec', onclick: async () => { if (await call('boot:preview') !== true) toast(T('failed')); } }, T('bootPreview'));
  const repair = h('button', { class: 'sec', hidden: true, onclick: () => setBoot(true) }, T('bootRepair'));
  const enabled = h('input', { type: 'checkbox', checked: !!s.bootPopup, disabled: !state.boot.isWin, onchange: (e) => setBoot(e.target.checked) });
  const keys = { registered: 'bootStatusRegistered', disabled: 'bootStatusDisabled', missing: 'bootStatusMissing', mismatch: 'bootStatusMismatch', unknown: 'bootStatusUnknown' };
  const traceKeys = { started:'bootTraceStarted', shownNoReading:'bootTraceNoReading', shownWithReading:'bootTraceShown', alreadyShown:'bootTraceDuplicate', windowFailed:'bootTraceFailed' };
  const paint = (result, trace) => {
    status.textContent = T(!state.boot.isWin ? 'bootStatusNotWindows' : !s.bootPopup ? 'bootStatusOff' : keys[result] || 'bootStatusUnknown');
    repair.hidden = !s.bootPopup || !['missing','mismatch'].includes(result);
    traceLine.hidden = !state.boot.isWin || !s.bootPopup;
    if (!traceLine.hidden) {
      const at = Number(trace?.at), key = traceKeys[trace?.phase];
      traceLine.textContent = key && Number.isFinite(at) && at > 0
        ? T(key) + ' (' + new Date(at).toLocaleString(state.lang) + ')' : T('bootTraceMissing');
    }
  };
  async function setBoot(on) {
    const current = ++generation;
    enabled.disabled = repair.disabled = true;
    let result;
    try { result = await call('boot:set', on); } catch (_) { result = { ok: false, status: 'unknown' }; }
    if (current !== generation) return;
    if (result && result.ok) { s.bootPopup = on; state.boot.settings.bootPopup = on; }
    else toast(T('failed'));
    enabled.checked = !!s.bootPopup; enabled.disabled = repair.disabled = false;
    paint(result?.status, result?.trace);
  }
  if (state.boot.isWin && s.bootPopup) {
    status.textContent = T('bootStatusChecking');
    const current = ++generation;
    call('boot:status').then((r) => { if (current === generation) paint(r?.status, r?.trace); }).catch(() => { if (current === generation) paint('unknown'); });
  } else paint(null);
  return h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('bootTitle')),
    h('label', { class: 'row' }, enabled, T('bootOpt')),
    h('p', { class: 'muted' }, T('bootNote')), status, traceLine, h('div', { class: 'row' }, preview, repair));
}

$('#navSettings').addEventListener('click', e => { e.preventDefault(); go('settings'); });
window.api.on('nav', (p) => { if (pages.includes(p)) go(p); });
window.api.on('ram:auto', (r) => { const res = $('#ramRes'); if (res) res.textContent = T('ramDone') + ': ' + fmt(r.freed) + ' (' + r.count + ' ' + T('ramProcs') + '), ' + new Date().toLocaleTimeString(); });
(async function init() {
  state.boot = await call('app:boot');
  applyLang(); renderNav(); renderPage();
  call('sys:info').then((s) => { if (s && !s.error) { state.sys = s; renderNav(); } });
  if (state.boot.settings.autoCheck) call('update:auto').then((r) => { if (r && r.newer && !r.skip) { const b = h('div', { class: 'banner' }, T('newVersion') + ': ' + r.latest.tag, h('button', { onclick: () => go('settings') }, T('updates'))); $('#main').prepend(b); } });
})();

// Calm half-circle meter: thin arc, no glow, colour follows the score.
function gauge(score, col) {
  const NS = 'http://www.w3.org/2000/svg', R = 70, C = Math.PI * R, v = Math.max(0, Math.min(100, score)) / 100;
  const el = (n, at) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const svg = el('svg', { viewBox: '0 0 180 105', width: '180', height: '105', style: 'display:block;margin:4px auto 0' });
  const path = 'M 20 90 A 70 70 0 0 1 160 90';
  svg.append(el('path', { d: path, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.15', 'stroke-width': '10', 'stroke-linecap': 'round' }));
  const colr = col === 'ok' ? 'var(--ok,#3ecf8e)' : col === 'wr' ? 'var(--wr,#e5a93c)' : 'var(--bd,#ef5b5b)';
  svg.append(el('path', { d: path, fill: 'none', stroke: colr, 'stroke-width': '10', 'stroke-linecap': 'round', 'stroke-dasharray': (C * v) + ' ' + C }));
  const t = el('text', { x: '90', y: '86', 'text-anchor': 'middle', 'font-size': '34', 'font-weight': '700', fill: colr }); t.textContent = String(score); svg.append(t);
  const w = h('div', {}); w.append(svg); return w;
}
