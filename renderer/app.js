'use strict';
const $ = (s) => document.querySelector(s);
const state = { page: 'dashboard', lang: 'en', boot: null, sys: null, scan: null, sel: {}, opt: null, preset: 'custom', optSel: {} };
const T = (k) => (I18N[state.lang][k] != null ? I18N[state.lang][k] : (I18N.en[k] != null ? I18N.en[k] : k));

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
function confirmBox(text, extra = [], okLabel) {
  return new Promise((res) => {
    $('#modalBody').replaceChildren(h('p', {}, text), ...extra.map((x) => h('p', { class: 'muted' }, x)));
    $('#modalBtns').replaceChildren(h('button', { class: 'sec', onclick: () => { $('#modal').hidden = true; res(false); } }, T('cancel')), h('button', { onclick: () => { $('#modal').hidden = true; res(true); } }, okLabel || T('yes')));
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
const MSG = [[/^Needs administrator$/, 'needsAdmin'], [/^Bad drive letter$/, 'mBadLetter'], [/^Could not free memory$/, 'mRamFail'], [/^Could not read the drive status.*$/, 'mReadFail'], [/^Already running$/, 'mRunning'], [/^Scheduled for the next restart$/, 'badScheduled'], [/^DNS cache flushed$/, 'mDns'], [/^Windows finished \(exit 0\)$/, 'mWinOk'], [/^Windows reported an error \(exit (\d+)\)$/, 'mWinErr'], [/^Creating a restore point\.\.\.$/, 'mRestorePt'], [/^Scanning folders: (\d+) files$/, 'mScan'], [/^1\/3 Flushing DNS cache$/, 'mNet1'], [/^2\/3 Resetting Winsock$/, 'mNet2'], [/^3\/3 Resetting TCP\/IP$/, 'mNet3'], [/^Signature check failed$/, 'pioSigFail'], [/^Cancelled or needs administrator$/, 'pioCancel'], [/^Installation did not complete$/, 'pioIncomplete'], [/^Uninstaller not found$/, 'pioNoUn'], [/^Checksum mismatch, file removed$/, 'pioHash'], [/^Download failed: .*$/, 'pioDl'], [/^Done$/, 'mDone'], [/^Measuring fragmentation\.\.\.$/, 'mMeasure'], [/^Starting\.\.\.?.*$/, 'jobStarting']];
function M(s) { if (typeof s !== 'string') return s; for (const [re, k] of MSG) { const m = s.match(re); if (m) return T(k).replace('{n}', m[1] || ''); } return s; }
function tmsg(r) { if (r && typeof r === 'object') { if (Array.isArray(r)) r.forEach(tmsg); else if (typeof r.msg === 'string') r.msg = M(r.msg); } return r; }
const call = (ch, ...a) => window.api.invoke(ch, ...a).then(tmsg);
const groups = [['overview', ['dashboard']], ['cleanG', ['clean', 'registry', 'duplicates', 'disk', 'diskmap', 'privacy']], ['speedG', ['optimize', 'startup', 'services', 'tasks', 'game']], ['toolsG', ['apps', 'swupdate', 'ctx', 'network', 'device', 'msapps']], ['diskG', ['diskopt', 'badsectors', 'health']], ['safetyG', ['guard', 'forcedel', 'restore', 'settings']]];
const pages = groups.flatMap((g) => g[1]);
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
  $('#navLinks').replaceChildren(...groups.flatMap(([g, ps]) => {
    const open = state.open[g] === true;
    return [h('div', { class: 'grp', onclick: () => { state.open[g] = !open; renderNav(); } }, h('span', {}, T('grp_' + g)), h('i', {}, open ? '\u25BE' : '\u25B8')),
      ...(open ? ps.map((p) => h('a', { class: p === state.page ? 'on' : '', onclick: () => go(p) }, navName(p))) : [])];
  }));
  const tag = $('#adminTag');
  if (state.sys) tag.replaceChildren(...(state.sys.admin ? [h('span', { class: 'ok' }, '● ' + T('admin'))] : [h('span', {}, T('notAdmin')), h('button', { onclick: () => call('sys:relaunchAdmin') }, T('restartAdmin'))]));
}
function go(p) { state.page = p; renderNav(); renderPage(); }
function renderPage() {
  const m = $('#main'); m.replaceChildren();
  if (!state.boot.isWin) m.append(h('div', { class: 'banner' }, T('notWindows')));
  ({ dashboard, clean: cleanPage, optimize, startup, apps, disk, privacy, restore, settings, registry: registryPage, duplicates: duplicatesPage, services: servicesPage, tasks: tasksPage, game: gamePage, swupdate: swupdatePage, ctx: ctxPage, health: healthPage, network: networkPage, diskmap: diskmapPage, device: devicePage, badsectors: badSectorsPage, msapps: msAppsPage, diskopt: diskOptPage, guard: guardPage, forcedel: forcedelPage }[state.page])(m);
}

// ---------- Dashboard ----------
async function dashboard(m) {
  m.append(h('h1', {}, T('dashboard')));
  const box = h('div', {}); m.append(box);
  const row = h('div', { class: 'row' }, h('button', { id: 'anBtn', onclick: runScore }, T('analyze')));
  async function runScore() {
    $('#anBtn').disabled = true; $('#anBtn').textContent = T('analyzing');
    const r = await call('score');
    state.sys = r.sys; renderNav();
    if (r.error) { toast(r.error); return; }
    state.scan = r.items; state.dash = r; draw();
    $('#anBtn') && ($('#anBtn').disabled = false, $('#anBtn').textContent = T('analyze'));
  }
  async function freeRam() {
    const b = $('#ramBtn'); b.disabled = true; b.textContent = T('analyzing');
    const r = await call('ram:free');
    const res = $('#ramRes'); if (res) res.textContent = r && r.ok ? T('ramDone') + ': ' + fmt(r.freed) + ' (' + r.count + ' ' + T('ramProcs') + '). ' + T('freeRamNote') : (r && r.msg) || T('needsAdmin');
    b.disabled = false; b.textContent = T('freeRam');
    const s = await call('sys:info'); if (s && s.mem && state.dash) { state.dash.sys = s; state.sys = s; }
  }
  function draw() {
    const r = state.dash;
    const col = r.score >= 85 ? 'ok' : r.score >= 60 ? 'wr' : 'bd';
    const du = r.sys.disk.total ? (1 - r.sys.disk.free / r.sys.disk.total) : 0, mu = r.sys.mem.used / r.sys.mem.total;
    const safe = r.items.filter((i) => i.safety === 'safe').reduce((a, i) => a + i.size, 0), rev = r.items.filter((i) => i.safety === 'review').reduce((a, i) => a + i.size, 0);
    const bar = (v) => h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.round(v * 100) + '%' }));
    const kv = (k, v, id, extra) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', Object.assign({}, id ? { id } : {}, extra || {}), v));
    const dm = h('div', { class: 'dgrid' },
      h('div', { class: 'card hc' }, h('h3', {}, T('healthScore')), gauge(r.score, col), h('div', { class: 'muted c', style: 'font-size:12px' }, T('outOf100'))),
      h('div', { class: 'card' }, h('h3', {}, T('diskC')), h('div', { class: 'muted' }, fmt(r.sys.disk.total - r.sys.disk.free) + ' ' + T('of') + ' ' + fmt(r.sys.disk.total)), bar(du),
        h('div', { class: 'kvs' }, kv(T('freeSp'), fmt(r.sys.disk.free)), kv(T('dType'), '...', 'dvType'), kv(T('dHealth'), '...', 'dvHealth'), kv(T('dRW'), '...', 'dvRW', { style: 'direction:ltr' }))),
      h('div', { class: 'card' }, h('h3', {}, T('memory')), h('div', { class: 'muted' }, fmt(r.sys.mem.used) + ' ' + T('of') + ' ' + fmt(r.sys.mem.total)), bar(mu),
        h('div', { class: 'kvs' },
          h('div', { class: 'kv' }, h('button', { class: 'sec', id: 'ramBtn', onclick: freeRam }, T('freeRam')),
            h('span', { class: 'muted', style: 'font-size:12px;margin-inline-start:auto;white-space:nowrap' }, T('ramEvery')), h('select', { onchange: async (e) => { state.boot.settings = await call('settings:set', { ramAuto: +e.target.value }); } }, [0, 5, 10, 30, 60].map((v) => h('option', { value: v, selected: (state.boot.settings.ramAuto || 0) === v }, v ? v + ' ' + T('minShort') : T('toggleOff'))))),
          h('div', { class: 'muted', id: 'ramRes', style: 'font-size:12px' }, T('freeRamNote')))),
      h('div', { class: 'card span2' }, h('h3', {}, T('recs')), h('div', { id: 'recs' })),
    h('div', { class: 'card' }, h('h3', {}, T('startupApps')), h('div', { class: 'big sm' }, r.startupEnabled), h('div', { class: 'muted', style: 'font-size:12px' }, T('enabled'))),
      h('div', { class: 'card span3', id: 'tempCard' },
        h('div', { class: 'tophead' }, h('div', {}, h('h3', {}, T('cpuTemp')), h('div', { class: 'muted', style: 'font-size:12px', id: 'tempLive' }, '')),
          h('div', { class: 'tval' }, h('div', { class: 'big sm', id: 'tempVal' }, '...'), h('div', { class: 'muted', style: 'font-size:12px', id: 'tempNote' }, ''))),
        h('div', { id: 'tempChart', class: 'tchart' }), h('div', { class: 'tstats', id: 'tempStats' })),
      h('div', { class: 'card span2' }, h('h3', {}, T('whyScore')),
        r.factors.length ? r.factors.map((f) => h('div', { class: 'factor' }, h('span', {}, T('f_' + f.key) + ' (' + f.detail + ')'), h('b', { class: 'bd' }, '-' + f.points))) : h('div', { class: 'ok' }, T('nothingWrong')),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'sec', onclick: () => go('optimize') }, T('goOptimize')))),
      h('div', { class: 'card' }, h('h3', {}, T('scanSummary')),
        h('div', { class: 'factor' }, h('span', { class: 'ok' }, '\u25cf ' + T('safeRemove')), h('b', {}, fmt(safe))),
        h('div', { class: 'factor' }, h('span', { class: 'wr' }, '\u25cf ' + T('reviewFirst')), h('b', {}, fmt(rev))),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { onclick: () => go('clean') }, T('goClean')))));
    box.replaceChildren(dm);
  }
  m.append(row);
  if (state.dash) draw(); else runScore();
  async function showDrive() {
    const d = await call('sys:drive'); const g = (i) => $('#' + i); if (!g('dvType')) return;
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
    const junk = state.dash.items.filter((i) => i.safety === 'safe').reduce((s, i) => s + i.size, 0);
    if (junk > 500 * 1048576) R.push(['rJunk', fmt(junk), 'clean', 'goClean']);
    if (state.dash.startupEnabled > 8) R.push(['rStartup', state.dash.startupEnabled, 'startup', 'rGoStartup']);
    const mem = state.dash.sys.mem; if (mem.used / mem.total > 0.8) R.push(['rRam', Math.round(100 * mem.used / mem.total) + '%', 'dashboard', 'freeRam']);
    const dk = state.dash.sys.disk; if (dk.total && dk.free / dk.total < 0.15) R.push(['rDisk', fmt(dk.free), 'diskmap', 'rGoDisk']);
    if (state.driveHealth && !/healthy/i.test(state.driveHealth)) R.push(['rHealth', state.driveHealth, 'badsectors', 'rGoHealth']);
    if (state.swCount > 0) R.push(['rUpd', state.swCount, 'swupdate', 'rGoUpd']);
    el.replaceChildren(...(R.length ? R.slice(0, 4).map(([k, v, pg, bt]) => h('div', { class: 'rec' }, h('span', {}, T(k).replace('{v}', v)), h('button', { class: 'sec', style: 'padding:5px 14px;font-size:12px;flex:none', onclick: () => (pg === 'dashboard' ? freeRam() : go(pg)) }, T(bt)))) : [h('div', { class: 'ok' }, T('rNone'))]));
  }
  drawRecs();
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
  { const v0 = $('#tempVal'); if (v0) { v0.textContent = T('tempReading'); v0.style.fontSize = '22px'; } }
  setTimeout(startTemp, 0);
}

// ---------- Clean / Privacy (shared list) ----------
function cleanList(groups, container, state2) {
  const items = () => state2.items || []; // read live: the list is filled after the scan, not when the page opens
  const sel = state2.sel;
  const sum = () => items().filter((i) => sel[i.id]).reduce((a, i) => a + i.size, 0);
  const label = h('b', {});
  const upd = () => { label.textContent = T('selected') + ': ' + fmt(sum()); btn.disabled = !items().some((i) => sel[i.id]); };
  const btn = h('button', { onclick: async () => {
    const ids = items().filter((i) => sel[i.id]).map((i) => i.id);
    const notes = [];
    if (ids.some((id) => items().find((i) => i.id === id).safety === 'review' && id !== 'recycle')) notes.push(T('trashNote'));
    if (ids.includes('recycle')) notes.push(T('recycleNote'));
    if (!(await confirmBox(T('confirmClean') + ' (' + fmt(sum()) + ')', notes))) return;
    btn.disabled = true; btn.textContent = T('analyzing');
    const r = await call('clean:run', ids);
    if (r.error) toast(r.error); else toast(T('cleanedDone') + ': ' + T('freed') + ' ' + fmt(r.freed) + ', ' + r.deleted + ' ' + T('files') + ', ' + r.skipped + ' ' + T('skipped'), 9000);
    state2.items = null; await rescan();
  } }, T('cleanSelected'));
  async function rescan() {
    container.replaceChildren(h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing')));
    const r = await call('clean:scan', groups);
    if (r.error) { container.replaceChildren(h('p', { class: 'bd' }, r.error)); return; }
    btn.textContent = T('cleanSelected'); state2.items = r; for (const i of r) if (sel[i.id] == null) sel[i.id] = i.safety === 'safe' && i.size + i.count > 0;
    draw();
  }
  function draw() {
    const its = state2.items;
    container.replaceChildren(
      h('div', { class: 'list' }, its.map((i) => {
        const cb = h('input', { type: 'checkbox', checked: !!sel[i.id], onchange: (e) => { sel[i.id] = e.target.checked; upd(); } });
        const sample = i.sample && i.sample.length ? h('details', {}, h('summary', {}, T('previewList') + ' (' + i.sample.length + (i.count > i.sample.length ? '+' : '') + ')'), i.sample.map((f) => h('div', {}, f.path + '  (' + fmt(f.size) + ')'))) : null;
        return h('div', { class: 'item' }, cb,
          h('div', { class: 't' }, h('b', {}, T('c_' + i.id)), h('span', {}, T('c_' + i.id + '_w')), sample),
          i.admin && !(state.sys && state.sys.admin) ? h('span', { class: 'tag admin' }, T('needsAdmin')) : null,
          h('span', { class: 'tag ' + i.safety }, T(i.safety)),
          h('span', { class: 'sz' }, i.id === 'recycle' || i.size ? fmt(i.size) : (i.count ? i.count + '' : '0 B')));
      })),
      h('div', { class: 'row' }, btn, label));
    upd();
  }
  if (state2.items) draw(); else rescan();
  return rescan;
}
const cleanState = { sel: {}, items: null }, privState = { sel: {}, items: null };
function cleanPage(m) {
  m.append(h('h1', {}, T('cleanTitle')), h('p', { class: 'sub' }, T('cleanSub')));
  const c = h('div', {}); m.append(c);
  const re = cleanList(['clean'], c, cleanState);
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
    if (!(await confirmBox(T('shredConfirm'), picked))) return;
    const r = await runJob(T('shredTitle'), () => call('shred:run', picked)); if (!r) return; toast(T('shredded') + ': ' + r.n); picked = []; out.replaceChildren(); go2.disabled = true;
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
          if (!(await confirmBox(T('applySel') + ' (' + ids.length + ')?'))) return;
          const r = await call('opt:apply', ids);
          const bad = (r || []).filter((x) => !x.ok).length; toast(bad ? bad + ' ' + T('mFailedN') : T('ok'));
          state.optSel = {}; state.dash = null; go('optimize');
        } }, T('applySel')),
        h('button', { class: 'sec', onclick: async () => { const r = await call('opt:undoLast'); toast(r.none ? T('none') : 'OK'); state.dash = null; go('optimize'); } }, T('undoLast'))),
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
async function startup(m) {
  m.append(h('h1', {}, T('startupTitle')), h('p', { class: 'sub' }, T('startupSub')));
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
          if (!(await confirmBox(T('sugConfirm') + ' (' + ids.length + ')', sg.filter((e) => pick[e.id]).map((e) => e.name)))) return;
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
async function apps(m) {
  m.append(h('h1', {}, T('appsTitle')), h('p', { class: 'sub' }, T('appsSub')));
  let l = await call('apps:list');
  if (!Array.isArray(l)) l = [];
  const key = (a) => a.name + '|' + a.version;
  const pending = new Set(); // programs whose uninstaller was started, waiting for them to leave the list
  const q = h('input', { type: 'text', placeholder: T('search') });
  let sortBy = 'size';
  const sortSel = h('select', { onchange: (e) => { sortBy = e.target.value; draw(); } }, [['size', T('sortSize')], ['name', T('sortName')], ['date', T('sortDate')]].map(([v, t]) => h('option', { value: v }, t)));
  const out = h('div', { class: 'list' });
  let busy = false, alive = true, timer = null;
  async function reload(silent) {
    if (busy) return; busy = true;
    try {
      const n = await call('apps:list');
      if (!alive || !Array.isArray(n)) return;
      const keys = new Set(n.map(key));
      const gone = [...pending].filter((k) => !keys.has(k));
      gone.forEach((k) => pending.delete(k));
      l = n; draw();
      if (gone.length && !silent) toast(T('uninstalled'));
    } finally { busy = false; }
  }
  function poll() {
    clearInterval(timer);
    let n = 0;
    timer = setInterval(async () => {
      if (!alive || !document.body.contains(out) || !pending.size || ++n > 150) { clearInterval(timer); pending.clear(); if (alive) draw(); return; }
      await reload();
    }, 4000);
  }
  function draw() {
    const f = l.filter((a) => a.name.toLowerCase().includes(q.value.toLowerCase())).sort((x, y) => sortBy === 'name' ? x.name.localeCompare(y.name) : sortBy === 'date' ? String(y.installDate || '').localeCompare(String(x.installDate || '')) : (y.sizeKB || 0) - (x.sizeKB || 0));
    out.replaceChildren(...f.map((a) => {
      const wait = pending.has(key(a));
      return h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, a.name), h('span', {}, [a.publisher, a.version, a.installDate].filter(Boolean).join('  |  '))),
        h('span', { class: 'sz' }, a.sizeKB ? fmt(a.sizeKB * 1024) : ''),
        wait ? h('span', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('uninstalling'))
          : h('button', { class: 'sec', onclick: async () => { if (await confirmBox(T('confirmUninstall') + ' ' + a.name + '?')) { await call('apps:uninstall', a.id); state.dash = null; pending.add(key(a)); draw(); poll(); } } }, T('uninstall')));
    }));
    if (!f.length) out.replaceChildren(h('p', { class: 'muted' }, T('none')));
  }
  window.addEventListener('focus', () => { if (alive && document.body.contains(out)) reload(true); });
  new MutationObserver((_, ob) => { if (!document.body.contains(out)) { alive = false; clearInterval(timer); ob.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
  q.addEventListener('input', draw);
  m.append(h('div', { class: 'row' }, q, sortSel, h('button', { class: 'sec', onclick: () => reload(true) }, T('refresh'))), out); draw();
}

// ---------- Big files ----------
async function disk(m) {
  m.append(h('h1', {}, T('diskTitle')), h('p', { class: 'sub' }, T('diskSub')));
  const min = h('input', { type: 'number', value: 100, min: 10, max: 5000, style: 'width:100px' });
  const out = h('div', { class: 'list' });
  async function go2() {
    out.replaceChildren(h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing')));
    const l = await call('disk:big', +min.value);
    if (l.error) { out.replaceChildren(h('p', { class: 'bd' }, l.error)); return; }
    const kinds = { videos: /\.(mp4|mkv|avi|mov|wmv|webm|ts)$/i, archives: /\.(iso|zip|rar|7z|tar|gz|img|vhdx?)$/i };
    const shown = l.filter((f) => !bigKind || (bigKind === 'other' ? !kinds.videos.test(f.path) && !kinds.archives.test(f.path) : kinds[bigKind].test(f.path)));
    const tot = h('p', { class: 'muted' }, shown.length + ' ' + T('files') + '  |  ' + fmt(shown.reduce((x, f) => x + f.size, 0)));
    out.replaceChildren(tot, ...(shown.length ? shown.map((f) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, f.path.split(/[\\/]/).pop()), h('span', {}, f.path)), h('span', { class: 'sz' }, fmt(f.size)),
      h('button', { class: 'sec', onclick: () => call('disk:reveal', f.path) }, T('showFolder')),
      h('button', { class: 'danger', onclick: async (e) => { if (await confirmBox(T('toBin') + '?', [f.path])) { const ok = await call('disk:trash', f.path); if (ok === true) e.target.closest('.item').remove(); else toast(T('failed')); } } }, T('toBin')))) : [h('p', { class: 'muted' }, T('none'))]));
  }
  let bigKind = '';
  const kindSel = h('select', { onchange: (e) => { bigKind = e.target.value; go2(); } }, [['', T('kindAll')], ['videos', T('kindVideos')], ['archives', T('kindArchives')], ['other', T('kindOther')]].map(([v, t]) => h('option', { value: v }, t)));
  m.append(h('div', { class: 'row' }, h('span', { class: 'muted' }, T('minSize')), min, kindSel, h('button', { onclick: go2 }, T('scan'))), out);
}

// ---------- Restore ----------
async function restore(m) {
  m.append(h('h1', {}, T('restoreTitle')), h('p', { class: 'sub' }, T('restoreSub')));
  const cnt = await call('opt:undoCount');
  const rp = h('div', { class: 'list' });
  m.append(h('div', { class: 'row' },
    h('button', { onclick: async (e) => { e.target.disabled = true; const r = await call('restore:create'); toast(r.ok ? T('rpDone') : T('rpFail') + (r.msg ? ': ' + r.msg : ''), 9000); e.target.disabled = false; load(); } }, T('createRP')),
    h('button', { class: 'sec', onclick: () => call('restore:open') }, T('openRP'))),
    h('div', { class: 'card', style: 'margin:14px 0' }, h('h3', {}, T('undoCount') + ': ' + (typeof cnt === 'number' ? cnt : 0)), h('button', { class: 'sec', onclick: async () => { if (await confirmBox(T('undoAll') + '?')) { await call('opt:undoAll'); toast('OK'); go('restore'); } } }, T('undoAll'))),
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
  m.append(h('h3', { style: 'margin-top:20px' }, T('schedTitle')), h('p', { class: 'sub' }, T('schedSub')), h('div', { class: 'row' },
    h('button', { onclick: async () => { const ok = await call('sched:set', true); toast(ok === true ? T('ok') : T('needsAdmin')); go('restore'); } }, T('schedOn')),
    h('button', { class: 'sec', onclick: async () => { await call('sched:set', false); go('restore'); } }, T('schedOff')),
    h('span', { class: on === true ? 'ok' : 'muted' }, on === true ? T('toggleOn') : T('toggleOff'))));
}

// ---------- Settings ----------
async function settings(m) {
  const s = state.boot.settings;
  const set = async (patch) => { state.boot.settings = await call('settings:set', patch); applyLang(); renderNav(); renderPage(); };
  m.append(h('h1', {}, T('setTitle')));
  const sel = (opts, cur, cb) => { const e = h('select', { onchange: (ev) => cb(ev.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t))); return e; };
  const stat = h('p', { class: 'muted' }); const prog = h('div', { class: 'bar', hidden: true }, h('i', { style: 'width:0' }));
  const upd = h('div', {});
  async function check() {
    stat.textContent = '...'; upd.replaceChildren();
    const r = await call('update:check');
    if (r.error) { stat.textContent = T('updateFail') + ': ' + r.error; return; }
    if (!r.newer) { stat.textContent = T('upToDate') + ' (' + r.current + ')'; return; }
    stat.textContent = T('newVersion') + ': ' + r.latest.tag + (r.latest.prerelease ? ' (pre-release)' : '');
    upd.replaceChildren(h('pre', { style: 'white-space:pre-wrap;font:12px inherit;color:var(--mu)' }, (r.latest.notes || '').slice(0, 800)), h('button', { onclick: async (e) => {
      e.target.disabled = true; prog.hidden = false;
      const off = window.api.on('update:progress', (p) => { prog.firstChild.style.width = Math.round(p * 100) + '%'; stat.textContent = T('downloading') + ' ' + Math.round(p * 100) + '%'; });
      const x = await call('update:install'); off(); if (x.error) { stat.textContent = T('updateFail') + ': ' + x.error; e.target.disabled = false; }
    } }, T('installUpdate')));
  }
  m.append(
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('div', { class: 'row' }, h('span', {}, T('language')), sel([['auto', T('auto')], ['en', 'English'], ['ar', 'العربية']], s.lang, (v) => set({ lang: v })), h('span', {}, T('theme')), sel([['dark', T('dark')], ['light', T('light')]], s.theme, (v) => set({ theme: v })))),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('updates') + '  |  ' + T('version') + ' ' + state.boot.version),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.autoCheck, onchange: (e) => set({ autoCheck: e.target.checked }) }), T('autoCheck')),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: s.includePre, onchange: (e) => set({ includePre: e.target.checked }) }), T('includePre')),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { onclick: check }, T('checkNow'))), stat, prog, upd),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('trayTitle')),
      (() => { const st = h('input', { type: 'checkbox', checked: !!s.trayStart, disabled: !s.tray });
        const kp = h('input', { type: 'checkbox', checked: !!s.tray, onchange: async (e) => { const r = await call('tray:set', { tray: e.target.checked }); if (r && r.ok) { Object.assign(state.boot.settings, r.settings); st.disabled = !r.settings.tray; st.checked = !!r.settings.trayStart; } else { e.target.checked = !e.target.checked; toast(T('failed')); } } });
        st.onchange = async (e) => { const r = await call('tray:set', { trayStart: e.target.checked }); if (r && r.ok) Object.assign(state.boot.settings, r.settings); else { e.target.checked = !e.target.checked; toast(T('failed')); } };
        return h('div', {}, h('label', { class: 'row' }, kp, T('trayKeep')), h('label', { class: 'row' }, st, T('trayStart'))); })(),
      h('p', { class: 'muted', style: 'font-size:12px' }, T('trayNote'))),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('pioSetTitle')), pioSettings()),
    h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, T('bootTitle')),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!s.bootPopup, onchange: async (e) => { const ok = await call('boot:set', e.target.checked); if (ok === true) state.boot.settings.bootPopup = e.target.checked; else { e.target.checked = !e.target.checked; toast(T('failed')); } } }), T('bootOpt')),
      h('p', { class: 'muted', style: 'font-size:12px' }, T('bootNote'))),
    h('div', { class: 'card' }, h('h3', {}, T('about')), h('p', {}, 'B+ Windows Tweaks ' + state.boot.version + '  |  Bplus Software'), h('p', { class: 'muted' }, T('developedBy') + ' Basem Helmy (أبو عمر)  |  basem.sadoun@gmail.com'), h('p', { class: 'muted' }, T('fatherPrayer')),
      h('h3', { style: 'margin:16px 0 8px;font-size:14px' }, T('myApps')),
      h('div', { class: 'apps-list' }, [['B+ Media Player', 'appMedia', ['win', 'and'], 'Bplus-media-player'], ['B+ Offline Share', 'appShare', ['and', 'win'], 'Bplus-Offline-Share'], ['B+ Windows Tweaks', 'appTweaks', ['win'], 'Bplus-windows-tweaks'], ['B+ CAD Tools', 'appCad', ['win'], 'Bplus-Cad-Tools'], ['B+ Downloader', 'appDl', ['and'], 'Bplus-Downloader']].map(([n, d, ps, repo]) =>
        h('div', { class: 'app-row clickable', role: 'link', tabindex: '0', onclick: () => call('open:link', 'https://github.com/Bplus-Software/' + repo) }, h('div', {}, h('b', {}, n), h('div', { class: 'muted', style: 'font-size:12px' }, T(d))), h('div', { class: 'chips' }, h('span', { class: 'go' }, T('openPage') + ' \u2197'), ps.map((p) => h('span', { class: 'chip' }, T('plat_' + p))))))),
      h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'sec', onclick: () => call('open:link', 'mailto:basem.sadoun@gmail.com') }, T('contactMail')), h('button', { class: 'sec', onclick: () => call('open:link', 'https://www.facebook.com/share/1Dc1WUNHUF/') }, T('facebookPage')), h('button', { class: 'sec', onclick: () => call('open:link', 'https://youtube.com/@basem.sadoun') }, T('youtubeCh'))),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'sec', onclick: () => call('open:link', 'https://github.com/Bplus-Software') }, T('githubPage')), h('button', { class: 'sec', onclick: () => call('open:logs') }, T('openLogs')))));
}

window.api.on('nav', (p) => { if (pages.includes(p)) go(p); });
window.api.on('ram:auto', (r) => { const res = $('#ramRes'); if (res) res.textContent = T('ramDone') + ': ' + fmt(r.freed) + ' (' + r.count + ' ' + T('ramProcs') + '), ' + new Date().toLocaleTimeString(); });
(async function init() {
  state.boot = await call('app:boot');
  applyLang(); renderNav(); renderPage();
  call('sys:info').then((s) => { if (s && !s.error) { state.sys = s; renderNav(); } });
  if (state.boot.settings.autoCheck) call('update:check').then((r) => { if (r && r.newer) { const b = h('div', { class: 'banner' }, T('newVersion') + ': ' + r.latest.tag, h('button', { onclick: () => go('settings') }, T('updates'))); $('#main').prepend(b); } });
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
