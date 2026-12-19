'use strict';
// Pages added in 0.2.0: registry, duplicates, services, tasks, game mode, software updates, context menu, disk health, network, disk map.
// Shows what a long task is doing right now: title, current step text, progress bar (or moving bar when unknown), elapsed time.
let jobActive = false, jobHideTimer;
async function runJob(title, fn, finalView) {
  const report = (pr) => { if (pr.text) txt.textContent = M(pr.text) + (pr.pct != null ? '  ' + Math.round(pr.pct * 100) + '%' : ''); if (pr.pct != null) { bar.classList.remove('ind'); bar.firstChild.style.width = Math.round(pr.pct * 100) + '%'; } };
  if (jobActive) { toast(T('jobBusy')); return null; }
  jobActive = true; clearTimeout(jobHideTimer);
  const el = $('#job'); const t0 = Date.now();
  const txt = h('div', { class: 'jt' }, T('jobStarting')); const bar = h('div', { class: 'bar ind' }, h('i')); const tm = h('span', { class: 'muted' }, '0:00');
  el.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', {}, title), tm), txt, bar); el.hidden = false;
  const iv = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); tm.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  const off = window.api.on('job:progress', report);
  let r;
  try { r = await fn(report); }
  catch (_) { r = { error: T('failed') }; }
  finally { clearInterval(iv); off(); jobActive = false; }
  const fail = !r || r === false || r.error || r.ok === false;
  const final = finalView?.(r);
  const label = typeof final === 'object' && final ? final.label : final;
  el.replaceChildren(h('div', { class: 'row' }, h('b', { class: final?.tone || (fail ? 'wr' : 'ok') }, (label ?? ((fail ? T('failed') + ': ' : '\u2713 ') + title)) + '  (' + tm.textContent + ')')));
  jobHideTimer = setTimeout(() => { if (!jobActive) el.hidden = true; }, 6000);
  return r;
}
const refreshBtn = (fn) => h('button', { class: 'sec', onclick: fn }, T('refresh'));
const loading = () => h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing'));
const tagEl = (t) => h('span', { class: 'tag ' + (t === 'careful' ? 'review' : t === 'protected' ? 'admin' : t) }, T('tag_' + t));
const item = (title, sub, ...rest) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, title), h('span', {}, sub || '')), ...rest);
const head = (m, k) => m.append(h('h1', {}, T('nav_' + k)), h('p', { class: 'sub' }, T('sub_' + k)));
const errBox = (r) => (r && r.error ? h('p', { class: 'bd' }, r.error) : null);

// ---------- Duplicates ----------
async function duplicatesPage(m) {
  head(m, 'duplicates');
  m.append(h('div', { class: 'banner' }, T('dupHow')));
  const box = h('div', {});
  // Options: where to look, and how carefully. Defaults = common folders + quick.
  const opt = { where: 'common', path: null, mode: 'quick' };
  const drives = (await call('dup:drives')) || [];
  const folderLbl = h('span', { class: 'muted', style: 'font-size:12px', dir: 'auto' });
  const resetResults = () => box.replaceChildren(h('button', { onclick: go2 }, T('findDupes')));
  async function chooseFolder() {
    whereSel.disabled = folderBtn.disabled = true; box.inert = true;
    let pth;
    try { pth = await call('dup:pickFolder'); } finally { whereSel.disabled = folderBtn.disabled = false; box.inert = false; }
    if (typeof pth !== 'string') { whereSel.value = opt.where === 'drive' ? 'drive:' + opt.path : opt.where; return; }
    opt.where = 'folder'; opt.path = pth; folderLbl.textContent = pth; folderBtn.hidden = false;
    resetResults();
  }
  const folderBtn = h('button', { class: 'sec', hidden: true, onclick: chooseFolder }, T('dupChangeFolder'));
  const whereSel = h('select', { 'aria-label': T('dupWhere'), onchange: async (e) => {
    const v = e.target.value;
    if (v === 'folder') { await chooseFolder(); return; }
    opt.where = v.startsWith('drive:') ? 'drive' : 'common'; opt.path = opt.where === 'drive' ? v.slice(6) : null;
    folderLbl.textContent = ''; folderBtn.hidden = true;
    resetResults();
  } }, h('option', { value: 'common' }, T('dupWhereCommon')), ...(Array.isArray(drives) ? drives : []).map((d) => h('option', { value: 'drive:' + d }, T('dupWhereDrive') + ' ' + d)), h('option', { value: 'folder' }, T('dupWhereFolder')));
  const modeSel = h('select', { 'aria-label': T('dupMode'), onchange: (e) => { opt.mode = e.target.value; box.replaceChildren(h('button', { onclick: go2 }, T('findDupes'))); modeNote.textContent = T(opt.mode === 'deep' ? 'dupDeepNote' : 'dupQuickNote'); } }, h('option', { value: 'quick' }, T('dupQuick')), h('option', { value: 'deep' }, T('dupDeep')));
  const modeNote = h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' }, T('dupQuickNote'));
  m.append(h('div', { class: 'card', style: 'margin-bottom:14px' }, h('div', { class: 'row' }, h('span', { class: 'muted' }, T('dupWhere')), whereSel, folderBtn, folderLbl), h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, T('dupMode')), modeSel), modeNote), box);
  async function go2() {
    box.replaceChildren(loading());
    whereSel.disabled = modeSel.disabled = folderBtn.disabled = true;
    let r;
    try { r = await runJob(T('findDupes'), () => call('dup:scan', { ...opt })); }
    finally { whereSel.disabled = modeSel.disabled = folderBtn.disabled = false; }
    if (!r) { box.replaceChildren(h('button', { onclick: go2 }, T('findDupes'))); return; }
    if (!Array.isArray(r.groups)) {
      box.replaceChildren(h('p', { class: 'bd', role: 'status' }, r.error === 'dupUnavailable' ? T('dupUnavailable') : (r.error || T('failed'))), h('button', { onclick: go2 }, T('findDupes'))); return;
    }
    const coverage = r.info ? h('p', { class: ['partial','unavailable'].includes(r.info.status) ? 'wr' : 'muted', role: 'status' }, twScanState(r.info), ' · ', twScanCounts(r.info)) : null;
    if (!r.groups.length) { box.replaceChildren(coverage || h('p', { class: 'muted' }, T('dupNone')), h('button', { class: 'sec', onclick: go2 }, T('scan'))); return; }
    const del = Object.create(null); // No file is selected for removal by default.
    const all = r.groups.flatMap((g) => g.files);
    const lab = h('b', {});
    const btn = h('button', { onclick: async () => {
      const paths = all.filter((f) => del[f.path]).map((f) => f.path);
      if (!(await confirmBox(T('dupConfirm') + ' (' + paths.length + ')', [T('trashNote')], T('toBin')))) return;
      const x = await runJob(T('dupMove'), () => call('dup:delete', paths));
      if (x) toast(x.error || (T('cleanedDone') + ': ' + fmt(x.freed) + ', ' + x.deleted + ' ' + T('files') + (x.skipped ? ', ' + x.skipped + ' ' + T('skipped') : '') + (x.unverified ? ' | ' + T('dupNotVerified').replace('{n}',x.unverified) : '')), 10000);
      go2();
    } }, T('dupMove'));
    const upd = () => { const sel = all.filter((f) => del[f.path]); lab.textContent = T('selected') + ': ' + sel.length + '  |  ' + fmt(sel.reduce((a, f) => a + f.size, 0)); btn.disabled = !sel.length; };
    box.replaceChildren(coverage,
      h('p', { class: 'muted' }, r.total + ' ' + T('dupGroups') + (r.total > r.groups.length ? ' (' + T('dupShown') + ' ' + r.groups.length + ')' : '')),
      ...r.groups.map((g) => h('div', { class: 'card', style: 'margin-bottom:10px' }, h('h3', {}, g.files.length + ' ' + T('dupCopies') + '  |  ' + fmt(g.files[0].size) + ' ' + T('dupEach')),
        ...g.files.map((f) => h('label', { class: 'item', style: 'margin:4px 0' }, h('input', { type: 'checkbox', checked: !!del[f.path], onchange: (e) => {
          del[f.path] = e.target.checked;
          if (g.files.every((x) => del[x.path])) { del[f.path] = false; e.target.checked = false; toast(T('dupKeepOne')); }
          upd();
        } }), h('div', { class: 't' }, h('b', {}, f.path.split(/[\\/]/).pop()), h('span', {}, f.path + '  |  ' + new Date(f.mtime).toLocaleDateString())))))),
      h('p', { class: 'muted', style: 'font-size:12px' }, T('dupQuickVerify')), h('div', { class: 'row' }, btn, lab, h('button', { class: 'sec', onclick: go2 }, T('scan'))));
    upd();
  }
  box.replaceChildren(h('button', { onclick: go2 }, T('findDupes')));
}

// ---------- Services ----------
async function servicesPage(m) {
  head(m, 'services');
  const out = h('div', {}, loading()); m.append(out);
  let l = await call('svc:list');
  if (!Array.isArray(l)) { out.replaceChildren(errBox(l) || h('p', { class: 'muted' }, T('none'))); return; }
  const q = h('input', { type: 'text', placeholder: T('search') }); let showProt = false;
  const chk = h('label', { class: 'row' }, h('input', { type: 'checkbox', onchange: (e) => { showProt = e.target.checked; draw(); } }), T('showProtected'));
  m.insertBefore(h('div', { class: 'row' }, q, chk, refreshBtn(async () => { out.replaceChildren(loading()); l = await call('svc:list', true); draw(); })), out);
  const running = (s) => s.state === 'Running' || s.mode === 'auto';
  // The result stays on the page (a toast vanishes): it shows what Windows really reported, and an Undo button right after turning a service off.
  const status = h('div', {}); m.insertBefore(status, out);
  function showResult(s, r, wasOff) {
    if (!r) { status.replaceChildren(); return; }
    const badKeys = new Set(['svcStop', 'svcStart', 'svcAuto', 'svcOff', 'svcRollbackType']);
    const bad = (r.steps || []).filter(x => !x.ok).map(x => h('span', { class: 'wr', style: 'white-space:normal' }, '\u2717 ' + T((badKeys.has(x.k) ? 'pb_b_' : 'pb_s_') + x.k).replace('{n}', x.p?.n || s.name), x.detail ? h('bdi', {}, ' (' + x.detail + ')') : null));
    const undo = () => h('button', { class: 'sec', onclick: async () => { const u = await call('svc:set', s.name, 'manual'); if (u?.type) { s.mode = u.type === 'demand' ? 'manual' : u.type; s.state = u.state || s.state; } showResult(s, u, true); draw(); } }, T('sv_undo'));
    const type = (mode) => ['auto','demand','delayed-auto','disabled'].includes(mode) ? T('pb_type_' + mode) : mode;
    const runtime = (state) => ['Running','Stopped','Paused','StartPending','StopPending'].includes(state) ? T('svc_runtime_' + state) : state || T('pb_unknown');
    const stateLine = T('sv_state').replace('{t}', type(r.type)).replace('{s}', runtime(r.state));
    const rows = [];
    if (r.ok) {
      rows.push(h('b', { class: 'ok' }, '\u2713 ' + T(wasOff ? 'sv_okOn' : 'sv_okOff').replace('{n}', s.display)));
      if (r.type) rows.push(h('span', { class: 'muted' }, stateLine));
      const acts = [];
      if (!wasOff && r.canUndo) acts.push(undo());
      acts.push(h('button', { class: 'sec', onclick: () => status.replaceChildren() }, T('sv_close')));
      rows.push(h('div', { class: 'row' }, ...acts));
    } else {
      rows.push(h('b', { class: 'wr' }, '\u2717 ' + T('sv_failTitle') + ': ' + s.display));
      if (!bad.length && r.error) rows.push(h('span', { class: 'wr' }, h('bdi', {}, r.error)));
      rows.push(...bad);
      if (r.type) rows.push(h('span', { class: 'muted' }, stateLine));
      if (r.canUndo === undefined && !r.error) rows.push(h('span', { class: 'muted' }, T('needsAdmin')));
      rows.push(h('div', { class: 'row' }, r.canUndo ? undo() : null, h('button', { class: 'sec', onclick: () => status.replaceChildren() }, T('sv_close'))));
    }
    status.replaceChildren(h('div', { class: 'card service-outcome', style: 'margin:8px 0;display:grid;gap:6px', role: 'status' }, ...rows));
  }
  async function turnOff(s) {
    const r = await call('svc:set', s.name, 'disabled');
    if (r && r.ok) { s.mode = 'disabled'; s.state = r.state || 'Stopped'; return true; }
    return false;
  }
  function row(s) {
    const off = s.mode === 'disabled';
    const act = s.tag === 'protected' ? h('span', { class: 'muted' }, T('locked')) : h('button', { class: off ? 'sec' : '', onclick: async () => {
      if (!off) {
        const warn = s.name === 'Spooler' ? T('sv_warnSpooler') : s.tag === 'careful' ? T('sv_warnEssential').replace('{n}', s.display) : '';
        if (!(await confirmBox(T('svcConfirm') + ' ' + s.display + '?', [s.reason ? T('sv_' + s.name) : '', warn].filter(Boolean), T('disable')))) return;
      }
      const r = await call('svc:set', s.name, off ? 'manual' : 'disabled');
      if (r && r.type) { s.mode = r.type === 'demand' ? 'manual' : r.type === 'delayed-auto' ? 'auto' : r.type; s.state = r.state || s.state; }
      showResult(s, r, off); draw();
    } }, off ? T('enable') : T('disable'));
    return h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, s.display), h('span', { style: 'white-space:normal' }, s.reason ? T('sv_' + s.name) : s.name + '  |  ' + s.mode + '  |  ' + s.state), h('span', {}, s.name + '  |  ' + s.mode + '  |  ' + s.state)), tagEl(s.tag), act);
  }
  function draw() {
    const match = (s) => (s.display + s.name).toLowerCase().includes(q.value.toLowerCase());
    const sug = l.filter((s) => s.tag === 'safe' && s.mode !== 'disabled' && match(s));
    const maybe = l.filter((s) => s.tag === 'careful' && running(s) && s.mode !== 'disabled' && match(s));
    const rest = l.filter((s) => match(s) && !sug.includes(s) && !maybe.includes(s) && (showProt || s.tag !== 'protected'));
    const sec = (title, sub, list, extra) => list.length ? [h('h3', { style: 'margin:16px 0 2px' }, title + ' (' + list.length + ')'), h('p', { class: 'muted', style: 'margin:0 0 6px' }, sub), extra || null, h('div', { class: 'list' }, list.map(row))].filter(Boolean) : [];
    const all = h('button', { onclick: async () => {
      if (!(await confirmBox(T('svcAllConfirm') + ' (' + sug.length + ')', sug.map((s) => s.display), T('svcDisableAll')))) return;
      const r = await runJob(T('svcDisableAll'), async (rep) => { let n = 0; const todo = sug.slice(); for (const s of todo) { rep({ text: s.display, pct: n / todo.length }); if (await turnOff(s)) n++; } return n; });
      if (r != null) toast(T('svcAllDone') + ': ' + r + '. ' + T('undoHint'), 8000); draw();
    } }, T('svcDisableAll'));
    out.replaceChildren(...sec(T('svcSuggested'), T('svcSuggestedSub'), sug, h('div', { class: 'row' }, all)), ...sec(T('svcMaybe'), T('svcMaybeSub'), maybe), ...sec(T('svcOthers'), '', rest));
    if (!sug.length && !maybe.length && !rest.length) out.replaceChildren(h('p', { class: 'muted' }, T('none')));
  }
  q.addEventListener('input', draw); draw();
}

// ---------- Scheduled tasks ----------
async function tasksPage(m) {
  head(m, 'tasks');
  const out = h('div', { class: 'list' }, loading()); m.append(h('div', { class: 'row' }, refreshBtn(async () => { out.replaceChildren(loading()); await call('task:list', true); go('tasks'); })), out);
  const l = await call('task:list');
  if (!Array.isArray(l)) { out.replaceChildren(errBox(l) || h('p', { class: 'muted' }, T('none'))); return; }
  function draw() {
    out.replaceChildren(...(l.length ? l.map((t) => item(t.name, t.path, tagEl(t.tag), h('button', { onclick: async () => {
      if (!(await confirmBox(T('taskConfirm') + ' ' + t.name + '?', [], T('disable')))) return;
      const r = await call('task:disable', t.path, t.name);
      if (r && r.ok) { l.splice(l.indexOf(t), 1); draw(); toast(T('undoHint')); } else toast(T('needsAdmin'));
    } }, T('disable')))) : [h('p', { class: 'muted' }, T('none'))]));
  }
  draw();
}

// ---------- Game mode ----------
async function gamePage(m) {
  head(m, 'game');
  m.append(h('p', { class: 'muted' }, T('gameSave')));
  const out = h('div', { class: 'list' }, loading()); m.append(out);
  let r, power = false, working = false;
  const selected = new Set();
  async function load() { r = await call('game:apps'); draw(); }
  const meters = (text, n, total) => T(text).replace('{n}', n).replace('{total}', total);
  function results() {
    const x = r?.last;
    if (!x) return null;
    const start = x.phase === 'start';
    const summary = start ? meters('gameCloseCount', x.closed, x.asked) : meters('gameLaunchCount', x.launched, x.asked);
    const powerText = x.powerStatus !== 'notRequested' ? T('gamePower_' + x.powerStatus) : '';
    return h('div', { class: 'card game-outcome', role: 'status' }, h('h3', {}, T('gameResult')), h('b', { class: x.ok ? 'ok' : 'wr' }, summary),
      ...x.items.map(a => h('div', { class: 'game-step' }, h('bdi', {}, a.name), h('span', { class: ['closed','launched'].includes(a.state) ? 'ok' : 'wr' }, T('gameApp_' + a.state)))),
      powerText ? h('span', { class: ['notRead','backupFailed','notApplied','unverified','restoreUnverified'].includes(x.powerStatus) ? 'wr' : 'muted' }, powerText) : null);
  }
  function draw() {
    if (!r || r.error) { out.replaceChildren(h('p', { class: 'wr' }, T('gameReadFailed'))); return; }
    if (r.active) {
      const stopping = r.last?.phase === 'stop';
      out.replaceChildren(h('div', { class: 'card' }, h('h3', {}, T(stopping ? 'gameIncompleteStop' : 'gameOn')),
        h('p', { class: 'muted' }, T('gameKeepOpen')),
        h('button', { disabled: working || r.busy, onclick: async () => {
          if (working || r.busy) return;
          working = true; draw();
          try { await runJob(T('gameStop'), () => call('game:stop'), x => x?.phase === 'stop' && !x.ok ? T('gameIncompleteStop') : null); } finally { working = false; await load(); }
        } }, T(stopping ? 'gameRetryStop' : 'gameStop'))), results()); return;
    }
    const startBtn = h('button', { disabled: working || r.busy || (!selected.size && !power), onclick: async () => {
      if (working || r.busy || (!selected.size && !power)) return;
      const ids = [...selected], changePower = power;
      working = true; draw();
      let confirmed = false;
      try {
        if (!(await confirmBox(T(ids.length ? 'gameConfirm' : 'gameConfirmPower'), [T('gameSave'), changePower ? T('gamePower') : null].filter(Boolean), T('gameStart')))) return;
        confirmed = true;
        await runJob(T('gameStart'), () => call('game:start', ids, changePower), x => x?.phase === 'start' && !x.ok && (x.closed > 0 || ['applied','unverified'].includes(x.powerStatus)) ? T('gamePartialStart') : null);
        selected.clear(); power = false;
      } finally { working = false; if (confirmed) await load(); else draw(); }
    } }, T('gameStart'));
    const update = () => { startBtn.disabled = working || r.busy || (!selected.size && !power); };
    out.replaceChildren(results(), r.readFailed ? h('p', { class: 'wr' }, T('gameReadFailed')) : !r.apps.length ? h('p', { class: 'muted' }, T('gameEmpty')) : null,
      ...r.apps.map(a => item(a.title, a.name + '  |  ' + a.mb + ' MB', h('input', { type: 'checkbox', 'aria-label': a.title, disabled: working || r.busy, checked: selected.has(a.id), onchange: e => { if (e.target.checked) selected.add(a.id); else selected.delete(a.id); update(); } }))),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', disabled: working || r.busy, checked: power, onchange: e => { power = e.target.checked; update(); } }), T('gamePower')),
      h('div', { class: 'row' }, startBtn, refreshBtn(async () => { selected.clear(); await load(); })));
  }
  await load();
}

// ---------- Software updates ----------
let swRun = null, swPaint = () => {}, swReload = () => {};
async function swupdatePage(m) {
  head(m, 'swupdate');
  const status = h('div', { class: 'card measured-task', role: 'status', hidden: true });
  const phase = h('p', {}), meter = h('progress', { hidden: true, max: 100, 'aria-label': T('swProgress') });
  const detail = h('p', { class: 'muted measured-technical' });
  status.append(h('b', {}), phase, meter, detail);
  const out = h('div', { class: 'list' });
  let items = [], loadingList = false;
  const refresh = h('button', { class: 'sec', onclick: load }, T('swRefreshList'));
  m.append(status, h('div', { class: 'row' }, refresh), out);
  const outcomes = { done: 'swFinished', restart: 'swRestart', restartRetry: 'swRestartRetry', restarting: 'swRestarting', noUpdate: 'swNotApplicable', missing: 'swNoWinget', timeout: 'swTimeout', busy: 'jobBusy' };
  swPaint = () => {
    if (!status.isConnected) return;
    refresh.disabled = !!swRun?.busy || loadingList;
    for (const b of out.querySelectorAll('button')) b.disabled = !!swRun?.busy || (swRun?.needsRefresh && b.dataset.packageId === swRun.id);
    status.hidden = !swRun;
    if (!swRun) return;
    status.firstChild.textContent = swRun.name;
    const { busy, progress: p, result: r } = swRun;
    if (!busy) {
      phase.className = r?.ok ? 'ok' : 'wr';
      phase.textContent = T(outcomes[r?.status] || 'swFailed');
      meter.hidden = true;
      detail.replaceChildren(h('bdi', { dir: 'auto' }, [r?.msg || r?.error, r?.code].filter(Boolean).join(' · ')));
      detail.hidden = !detail.textContent;
      return;
    }
    phase.className = '';
    const pct = p.pct ?? p.estimate;
    const known = Number.isFinite(pct);
    const phases = { starting: 'swStarting', preparing: 'swPreparing', download: 'swDownloading', verify: 'swVerifying', install: 'swInstalling' };
    const measure = [known ? (p.pct == null ? '≈ ' : '') + pct + '%' : '', p.amount].filter(Boolean).join(' · ');
    phase.replaceChildren(T(phases[p.phase] || 'swStarting'), ' · ', measure ? h('bdi', { dir: 'ltr' }, measure) : T('swPercentUnavailable'));
    meter.hidden = !known;
    if (known) meter.value = pct;
    detail.replaceChildren(p.text ? h('bdi', { dir: 'auto' }, p.text) : null); detail.hidden = !p.text;
  };
  async function install(u) {
    if (swRun?.busy || !(await confirmBox(T('swConfirm') + ' ' + u.name + ' ' + u.version + ' > ' + u.available + '?', [], T('swUpdate'))) || swRun?.busy) return;
    const step = swRun = { id: u.id, name: u.name, busy: true, progress: { phase: 'starting' } };
    swPaint();
    const off = window.api.on('sw:progress', (next) => {
      step.progress = next.phase !== step.progress.phase || next.pct != null || next.amount ? next : { ...step.progress, ...next };
      swPaint();
    });
    try { step.result = await call('sw:upgrade', u.id); }
    catch (_) { step.result = { status: 'failed' }; }
    finally { off(); step.busy = false; }
    step.needsRefresh = step.result?.status === 'timeout';
    if (step.result?.ok || ['restart', 'restarting', 'noUpdate'].includes(step.result?.status)) {
      // Reopening or refreshing reads WinGet again; the outcome remains visible even when its row is gone.
      items = items.filter((a) => a.id !== u.id);
      if (out.isConnected) draw();
    }
    if (!out.isConnected && !step.needsRefresh) void swReload();
    swPaint();
  }
  function draw() {
    out.replaceChildren(...(items.length ? items.map((u) => item(u.name, u.id + '  |  ' + u.version + '  >  ' + u.available, h('button', { 'data-package-id': u.id, onclick: () => install(u) }, T('swUpdate')))) : [h('p', { class: 'muted' }, T('swNone'))]));
    swPaint();
  }
  async function load() {
    if (loadingList) return;
    loadingList = true; swPaint(); out.replaceChildren(loading());
    let r;
    try { r = await call('sw:list'); }
    catch (_) { r = null; }
    loadingList = false;
    if (!out.isConnected) return;
    if (r?.missing) out.replaceChildren(h('p', { class: 'wr', role: 'status' }, T('swNoWinget')));
    else if (!Array.isArray(r?.items)) out.replaceChildren(h('p', { class: 'wr', role: 'status' }, T('swListFailed')), r?.detail || r?.code ? h('p', { class: 'muted measured-technical', dir: 'auto' }, [r.detail, r.code].filter(Boolean).join(' · ')) : null);
    else { items = r.items; if (swRun) swRun.needsRefresh = false; draw(); }
    swPaint();
  }
  swReload = () => { if (out.isConnected) return load(); };
  swPaint();
  if (swRun?.busy) {
    // Avoid another WinGet lookup while the installer is holding the source/application.
    out.replaceChildren(h('p', { class: 'muted' }, T('swRefreshAfter')));
  } else await load();
}

// ---------- Context menu ----------
async function ctxPage(m) {
  head(m, 'ctx');
  const out = h('div', { class: 'list' }, loading()); m.append(h('div', { class: 'row' }, refreshBtn(async () => { out.replaceChildren(loading()); await call('ctx:list', true); go('ctx'); })), out);
  const l = await call('ctx:list');
  if (!Array.isArray(l)) { out.replaceChildren(errBox(l) || h('p', { class: 'muted' }, T('none'))); return; }
  m.append(h('p', { class: 'muted' }, T('ctxNote')));
  out.replaceChildren(...(l.length ? l.map((c) => { const cb = h('input', { type: 'checkbox', checked: !c.blocked, onchange: async (e) => {
    const r = await call('ctx:set', c.clsid, !e.target.checked); if (!r || !r.ok) { toast(T('needsAdmin')); e.target.checked = !e.target.checked; } else toast(T('ctxRestart'));
  } }); return item(c.name, c.where, h('label', { class: 'sw' }, cb, h('s'))); }) : [h('p', { class: 'muted' }, T('none'))]));
}

// ---------- Network ----------
async function networkPage(m) {
  head(m, 'network');
  const info = h('div', {}); m.append(info);
  async function load() { const l = await call('net:info'); info.replaceChildren(...(Array.isArray(l) && l.length ? l.map((a) => item(a.name, 'DNS: ' + (a.dns.join(', ') || 'auto'))) : [h('p', { class: 'muted' }, T('none'))])); }
  load();
  netDiagSection(m, load);
  m.append(h('h3', { style: 'margin-top:18px' }, 'DNS'), h('div', { class: 'row' }, ['auto', 'cloudflare', 'google', 'quad9'].map((p) => h('button', { class: p === 'auto' ? 'sec' : '', onclick: async () => {
    if (!(await confirmBox(T('dnsConfirm') + ' ' + T('dns_' + p) + '?', [], T('confirmChangeDns')))) return;
    const r = await call('net:dns', p); toast(r && r.ok ? T('undoHint') : T('needsAdmin')); load();
  } }, T('dns_' + p)))),
  h('h3', { style: 'margin-top:18px' }, T('netResetTitle')), h('p', { class: 'muted' }, T('netResetNote')),
  h('button', { class: 'danger', onclick: async () => { if (!(await confirmBox(T('netResetConfirm'), [], T('netResetTitle')))) return; const r = await runJob(T('netResetTitle'), () => call('net:reset')); if (r) toast(r && r.ok ? T('netResetDone') : T('needsAdmin'), 9000); } }, T('netResetTitle')));
}

// ---------- Wipe free space (section on the Privacy page) ----------
let unsubscribeWipe;
function wipeSection(m) {
  unsubscribeWipe?.();
  let current = null, handling = false, hint = '';
  const st = h('span', { class: 'wipe-status', role: 'status', 'aria-live': 'polite' });
  function render(next) {
    if (next && Number.isSafeInteger(next.sequence) && next.sequence >= (current?.sequence ?? -1)) current = next;
    const phase = current?.phase || 'idle';
    const result = current?.outcome;
    const keys = { completed: 'wipeCompleted', cancelled: 'wipeCancelled', interrupted: 'wipeInterrupted', failed: 'wipeFailed', stopFailed: 'wipeStopFailed' };
    b.disabled = !current || handling || phase === 'starting' || phase === 'stopping';
    b.textContent = T(phase === 'idle' ? 'wipeStart' : 'wipeStop');
    st.className = 'wipe-status ' + (['failed','stopFailed','interrupted'].includes(result) || hint ? 'wr' : result === 'completed' ? 'ok' : 'muted');
    st.textContent = hint || (phase === 'starting' ? T('wipePreparing') : phase === 'stopping' ? T('wipeCancelling') : result && keys[result] ? T(keys[result]) : phase === 'running' ? T('wipeRunning') : '');
  }
  const b = h('button', { class: 'sec', disabled: true, onclick: async () => {
    if (handling || !current || !['idle','running'].includes(current.phase)) return;
    handling = true; hint = ''; render();
    try {
      if (current.phase === 'running') {
        const x = await call('wipe:stop', current.id);
        if (!x?.state) hint = T('wipeStatusUnavailable');
        render(x?.state);
      } else {
        if (!(await confirmBox(T('wipeConfirm'), [], T('wipeTitle'), true))) return;
        const x = await call('wipe:start', 'C');
        if (!x?.state || x.reason === 'unavailable') hint = T('wipeStatusUnavailable');
        render(x?.state);
      }
    } catch (_) { hint = T('wipeStatusUnavailable'); }
    finally { handling = false; render(); }
  } }, T('wipeStart'));
  unsubscribeWipe = window.api.on('wipe:state', state => { if (b.isConnected) { hint = ''; render(state); } });
  m.append(h('h1', { style: 'margin-top:26px;font-size:18px' }, T('wipeTitle')), h('p', { class: 'sub' }, T('wipeSub')), h('div', { class: 'row' }, b, st));
  call('wipe:running').then(state => { if (!state || !Number.isSafeInteger(state.sequence)) hint = T('wipeStatusUnavailable'); render(state); })
    .catch(() => { hint = T('wipeStatusUnavailable'); render(); });
}

// ---------- Device details ----------
async function devicePage(m) {
  head(m, 'device');
  const out = h('div', {}, loading()); m.append(out);
  const d = await call('dev:info');
  if (!d || d.error) { out.replaceChildren(errBox(d) || h('p', { class: 'muted' }, T('none'))); return; }
  const GB = 1073741824, na = T('devNA');
  const v = (x) => (x == null || x === '' ? na : String(x));
  const dt = (s) => { const x = String(s || ''); const m1 = x.match(/Date\((\d+)\)/); if (m1) return new Date(+m1[1]).toLocaleDateString(); const t = Date.parse(x); return isNaN(t) ? v(x) : new Date(t).toLocaleDateString(); };
  const memType = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5' };
  const S = [];
  const sec = (title, rows) => S.push([title, rows.filter((r) => r)]);
  const sys = d.sys || {}, os = d.os || {}, bd = d.board || {}, bi = d.bios || {};
  sec(T('devSys'), [[T('devMaker'), v(sys.Manufacturer)], [T('devModel'), v(sys.Model)], [T('devBoard'), v(bd.Manufacturer) + ' ' + v(bd.Product)], ['BIOS', v(bi.SMBIOSBIOSVersion) + ' (' + dt(bi.ReleaseDate) + ')']]);
  sec(T('devOS'), [['Windows', v(os.Caption)], [T('version'), v(os.Version) + ' (build ' + v(os.BuildNumber) + ')'], [T('devArch'), v(os.OSArchitecture)], [T('devInstall'), dt(os.InstallDate)]]);
  sec(T('devCPU'), d.cpu.flatMap((c) => [[T('devName'), v(c.Name).trim()], [T('devCores'), v(c.NumberOfCores) + ' / ' + v(c.NumberOfLogicalProcessors)], [T('devClock'), c.MaxClockSpeed ? (c.MaxClockSpeed / 1000).toFixed(2) + ' GHz' : na]]));
  const total = d.ram.reduce((a, r) => a + (+r.Capacity || 0), 0);
  sec(T('devRAM') + (total ? ' (' + (total / GB).toFixed(0) + ' GB)' : ''), d.ram.map((r) => [(r.DeviceLocator || r.BankLabel || '#'), ((+r.Capacity || 0) / GB).toFixed(0) + ' GB  |  ' + (memType[r.SMBIOSMemoryType] || '') + '  ' + (r.ConfiguredClockSpeed || r.Speed || '?') + ' MHz  |  ' + v((r.Manufacturer || '').trim()) + '  ' + v((r.PartNumber || '').trim())]));
  sec(T('devGPU'), d.gpu.flatMap((g) => [[T('devName'), v(g.Name)], [T('devDriver'), v(g.DriverVersion)], [T('devScreen'), g.CurrentHorizontalResolution ? g.CurrentHorizontalResolution + 'x' + g.CurrentVerticalResolution + ' @ ' + g.CurrentRefreshRate + ' Hz' : na]]));
  sec(T('devDisks'), d.disks.map((x) => [v(x.FriendlyName), ((+x.Size || 0) / GB).toFixed(0) + ' GB  |  ' + v(x.MediaType) + '  |  ' + v(x.BusType) + '  |  ' + v(x.HealthStatus)]).concat(d.vols.map((x) => [x.DeviceID + ' ' + (x.VolumeName || ''), fmt(+x.Size || 0) + '  (' + T('free') + ' ' + fmt(+x.FreeSpace || 0) + ')  |  ' + v(x.FileSystem)])));
  sec(T('devNet'), d.net.map((n) => [v(n.Name), v(n.InterfaceDescription) + '  |  ' + v(n.MacAddress) + '  |  ' + v(n.LinkSpeed)]).concat(d.ip.map((i) => ['IP ' + i.InterfaceAlias, v(i.IPAddress)])));
  const text = S.map(([t, rows]) => t + '\n' + rows.map(([a, b]) => '  ' + a + ': ' + b).join('\n')).join('\n\n');
  out.replaceChildren(
    h('div', { class: 'row', style: 'margin-bottom:12px' }, h('button', { class: 'sec', onclick: async () => { try { await navigator.clipboard.writeText(text); toast(T('devCopied')); } catch (e) { toast('Failed'); } } }, T('devCopy')),
      h('button', { class: 'sec', onclick: async () => { const ok = await call('dev:save', text); if (ok === true) toast(T('devSaved')); } }, T('devSave'))),
    ...S.filter(([, rows]) => rows.length).map(([t, rows]) => h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h3', {}, t), ...rows.map(([a, b]) => h('div', { class: 'factor' }, h('span', { class: 'muted' }, a), h('b', { dir: 'auto', style: 'font-weight:500;text-align:end' }, b))))),
    h('p', { class: 'muted', style: 'font-size:12px' }, T('devNote')));
}


// ---------- Bad sectors ----------
async function badSectorsPage(m) {
  head(m, 'badsectors');
  m.append(h('div', { class: 'banner' }, T('badHonest')));
  const drives = (await call('bad:drives')) || [];
  if (!Array.isArray(drives) || !drives.length) { m.append(h('p', { class: 'muted' }, T('none'))); return; }
  let cur = drives[0], locked = false;
  const sel = h('select', { onchange: (e) => { if (locked) { e.target.value = cur.letter; return; } cur = drives.find((d) => d.letter === e.target.value) || cur; res.replaceChildren(); } }, drives.map((d) => h('option', { value: d.letter }, d.letter + ' ' + d.label + '  (' + fmt(d.size) + ')')));
  const res = h('div', {});
  const lock = (on) => { locked = on; sel.disabled = check.disabled = surf.disabled = on; };
  const check = h('button', { onclick: async () => {
    if (locked) return;
    const drive = cur;
    lock(true); res.replaceChildren(loading());
    try {
      let r;
      await runJob(T('badCheck'), async () => {
        r = await call('bad:health', drive.letter);
        return r?.ok && r.status !== 'good' ? { ...r, ok: false } : r;
      }, x => x?.status === 'warning' ? T('badWarnTitle') : x?.status === 'unknown' ? T('badUnverified') : null);
      if (!r || !r.ok) { res.replaceChildren(h('p', { class: 'bd' }, (r && r.msg) || T('needsAdmin'))); return; }
      const row = (a, b) => h('div', { class: 'factor' }, h('span', { class: 'muted' }, a), h('b', { dir: 'auto', style: 'font-weight:500' }, b == null || b === '' ? T('devNA') : String(b)));
      res.replaceChildren(h('div', { class: 'card surface-outcome', style: 'margin-bottom:12px' }, h('h3', {}, h('bdi', {}, drive.letter), ' ', r.model || '', ' ', h('span', { class: r.status === 'warning' ? 'bd' : r.status === 'good' ? 'ok' : 'wr' }, T(r.status === 'warning' ? 'badWarnTitle' : r.status === 'good' ? 'hGood' : 'badUnverified'))),
        row(T('hStatus'), [r.health, r.op].filter(Boolean).join(' / ')), row(T('hType'), r.media), row(T('hErr'), (r.readErr == null ? T('devNA') : r.readErr) + ' / ' + (r.writeErr == null ? T('devNA') : r.writeErr)),
        row(T('badFS'), r.scan === 'clean' ? T('badFSClean') : r.scan ? r.scan : (r.scanNote || T('devNA'))),
        r.status === 'warning' ? h('p', { class: 'bd' }, T('badBackup')) : h('p', { class: 'muted', style: 'font-size:12px' }, T(r.status === 'good' ? 'badNoSMART' : 'badUnverifiedHelp'))));
    } finally { lock(false); }
  } }, T('badCheck'));
  const surfaceOutcome = (r) => r?.ok !== true || r.error ? { label: T('badScanFailed'), tone: 'wr' } : r.scheduled === true
    ? { label: T('badScheduled'), tone: 'muted' } : { label: T('badScanComplete'), tone: r.badKB != null && Number(String(r.badKB).replace(/[^0-9]/g, '')) > 0 ? 'wr' : 'ok' };
  const surf = h('button', { class: 'danger', onclick: async () => {
    if (locked) return;
    const drive = cur;
    lock(true);
    try {
      const notes = [T('badSurf1'), T('badSurf2'), drive.system ? T('badSurfSys') : T('badSurfOther'), T('badBackup')];
      if (!(await confirmBox(T('badSurfTitle') + ' ' + drive.letter + '?', notes, T(drive.system ? 'confirmScheduleDisk' : 'confirmStartDisk')))) return;
      const r = await runJob(T('badSurfTitle') + ' ' + drive.letter, () => call('bad:surface', drive.letter), x => {
        const { label, tone } = surfaceOutcome(x);
        return { label: '\u2066' + drive.letter + '\u2069 · ' + label, tone };
      });
      if (!r) return;
      const { label, tone } = surfaceOutcome(r);
      const detail = r.ok !== true || r.error ? r.msg || r.error : r.scheduled ? '' : r.badKB != null ? r.badKB + ' KB · ' + T('badInBad') : T('badScanNoCount');
      res.replaceChildren(h('div', { class: 'card surface-outcome', role: 'status' }, h('bdi', {}, drive.letter), h('p', { class: tone }, label), detail && detail !== label ? h('p', { class: 'muted' }, detail) : null));
    } finally { lock(false); }
  } }, T('badSurf'));
  m.append(h('div', { class: 'row' }, sel, check), res, h('h3', { style: 'margin-top:22px' }, T('badSurfHead')), h('p', { class: 'muted' }, T('badSurfSub')), h('div', { class: 'row' }, surf));
}


// ---------- Drive optimize ----------
async function diskOptPage(m) {
  head(m, 'diskopt');
  m.append(h('div', { class: 'banner' }, T('optHonest')));
  const out = h('div', { class: 'list' }, loading()); m.append(out);
  const l = await call('drv:list');
  if (!Array.isArray(l) || !l.length) { out.replaceChildren(errBox(l) || h('p', { class: 'muted' }, T('none'))); return; }
  out.replaceChildren(...l.map((d) => {
    const info = h('span', { class: 'muted', style: 'font-size:12px' }, d.media === 'SSD' ? T('optSSD') : d.media === 'HDD' ? T('optHDD') : T('optUnknown'));
    const fr = h('span', { class: 'muted', style: 'font-size:12px' });
    const anBtn = d.media === 'SSD' ? null : h('button', { class: 'sec', onclick: async () => { anBtn.disabled = true; fr.textContent = '...'; const r = await call('drv:frag', d.letter); anBtn.disabled = false; fr.textContent = r && r.ok ? T('optFrag') + ': ' + r.pct + '%' : (r && r.msg === 'Needs administrator' ? T('needsAdmin') : T('devNA')); } }, T('optAnalyze'));
    const res = h('div', { class: 'optres' });
    const show = (r) => {
      if (!r) return;
      const row = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', { style: 'direction:ltr' }, v));
      const note = r.media === 'SSD' ? T('optResSSD') : r.secs < 30 ? T('optResFast') : null;
      res.replaceChildren(h('div', { class: 'card', style: 'margin-top:8px' },
        h('b', { class: r.ok ? 'ok' : 'bd' }, (r.ok ? '\u2713 ' : '\u2717 ') + (r.msg || '')),
        row(T('dType'), r.media), row(T('optOp'), (r.ops || []).map((o) => o.cmd).join('  +  ')), row(T('optTime'), r.secs + ' s'),
        r.media !== 'SSD' ? row(T('optFragBA'), (r.before == null ? '?' : r.before + '%') + '  >  ' + (r.after == null ? '?' : r.after + '%')) : null,
        ...(r.ops || []).map((o) => row('exit', String(o.exit))),
        r.needsAdmin ? h('div', { class: 'wr' }, T('needsAdmin')) : null,
        note ? h('div', { class: 'muted', style: 'font-size:12px' }, note) : null,
        h('details', {}, h('summary', {}, T('optOutput')), h('pre', { style: 'white-space:pre-wrap;direction:ltr;font-size:11px;margin:6px 0 0' }, (r.ops || []).map((o) => o.tail.join('\n')).join('\n---\n')))));
    };
    const run = async (mode) => {
      const msg = mode === 'full' ? [T('optFullNote')] : [d.media === 'SSD' ? T('optSSDnote') : d.media === 'HDD' ? T('optHDDnote') : T('optUnknownNote')];
      if (!(await confirmBox(T(mode === 'full' ? 'optFullConfirm' : 'optConfirm') + ' ' + d.letter + '?', msg, T(mode === 'full' ? 'optFull' : d.media === 'SSD' ? 'confirmRunTrim' : d.media === 'HDD' ? 'confirmDefrag' : 'optRun')))) return;
      btn.disabled = true; if (fullBtn) fullBtn.disabled = true;
      const r = await runJob(T('a_trim') + ' ' + d.letter, () => call('drv:opt', d.letter, mode));
      btn.disabled = false; if (fullBtn) fullBtn.disabled = false; show(r);
    };
    const btn = h('button', { onclick: () => run('quick') }, T('optRun'));
    const fullBtn = d.media === 'HDD' ? h('button', { class: 'sec', onclick: () => run('full') }, T('optFull')) : null;
    return h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, d.letter + ' ' + d.label + '  |  ' + (d.media || '?')), h('span', {}, fmt(d.size) + '  (' + T('free') + ' ' + fmt(d.free) + ')'), info, fr, res), anBtn, btn, fullBtn);
  }));
}


// ---------- Edge and Microsoft apps ----------
async function msAppsPage(m) {
  head(m, 'msapps');
  m.append(h('div', { class: 'banner' }, T('msHonest')));
  const out = h('div', {}, loading()); m.append(out);
  const r = await call('ms:list');
  if (!r || r.error) { out.replaceChildren(errBox(r) || h('p', { class: 'muted' }, T('none'))); return; }
  const pickE = {}, pickA = {};
  r.edge.forEach((e) => { pickE[e.id] = e.harmful && !e.applied; });
  r.apps.forEach((a) => { pickA[a.id] = a.harmful; });
  const lab = (e) => h('label', { class: 'row', style: 'align-items:flex-start' }, h('input', { type: 'checkbox', checked: !!pickE[e.id], disabled: e.applied, onchange: (ev) => { pickE[e.id] = ev.target.checked; } }),
    h('span', {}, h('b', {}, T('ms_' + e.id)), e.applied ? h('span', { class: 'tag safe', style: 'margin-inline-start:8px' }, T('applied')) : null, h('div', { class: 'muted', style: 'font-size:12px' }, T('ms_' + e.id + '_w'))));
  const appRow = (a) => h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: !!pickA[a.id], onchange: (ev) => { pickA[a.id] = ev.target.checked; } }), a.name);
  const msg = h('p', { class: 'muted' });
  const goBtn = h('button', { onclick: async () => {
    const ids = r.edge.filter((e) => pickE[e.id] && !e.applied).map((e) => e.id), apps = r.apps.filter((a) => pickA[a.id]);
    if (!ids.length && !apps.length) return;
    const notes = [ids.length ? T('msConfirmEdge') : null, apps.length ? T('msConfirmApps') + ': ' + apps.map((a) => a.name).join(', ') : null, T('msNoUninstall')].filter(Boolean);
    if (!(await confirmBox(T('msApply') + '?', notes, T(ids.length && apps.length ? 'confirmMsBoth' : apps.length ? 'confirmMsRemove' : 'confirmMsSettings')))) return;
    goBtn.disabled = true; let bad = 0; msg.className = 'muted'; msg.textContent = '';
    if (ids.length) { const x = await runJob(T('msEdgeTitle'), () => call('ms:edge', ids)); bad += Array.isArray(x) && x.length === ids.length ? x.filter(y => !y.ok).length : ids.length; }
    if (apps.length) {
      const x = await runJob(T('msAppsTitle'), () => call('ms:remove', apps.map(a => a.id)));
      if (x?.error === 'msRpRequired') {
        msg.className = 'wr ms-gate';
        msg.textContent = T('msRpRequired') + (ids.length ? ' ' + T(bad ? 'msEdgeSomeFailed' : 'msEdgeAlreadyApplied') : '');
        msg.setAttribute('role', 'status'); goBtn.disabled = false; return;
      }
      bad += Array.isArray(x) && x.length === apps.length ? x.filter(y => !y.ok).length : apps.length;
    }
    msg.textContent = bad ? bad + ' ' + T('msFailed') : T('msDone');
    state.dash = null; setTimeout(() => go('msapps'), 1800);
  } }, T('msApply'));
  const harmfulApps = r.apps.filter((a) => a.harmful), otherApps = r.apps.filter((a) => !a.harmful);
  out.replaceChildren(
    h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h3', {}, T('msEdgeTitle')), ...r.edge.filter((e) => e.harmful).map(lab)),
    h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h3', {}, T('msAppsTitle')), harmfulApps.length ? h('div', {}, ...harmfulApps.map(appRow)) : h('p', { class: 'muted' }, T('msNoApps')), p0(T('msAppsNote'))),
    h('details', { style: 'margin-bottom:12px' }, h('summary', {}, T('msAdvanced')),
      h('div', { class: 'card', style: 'margin-top:8px' }, ...r.edge.filter((e) => !e.harmful).map(lab), ...otherApps.map(appRow))),
    h('div', { class: 'row' }, goBtn, h('button', { class: 'sec', onclick: async () => { const x = await call('opt:undoLast'); toast(x && x.none ? T('none') : x && x.ok ? T('msUndone') : T('failed'), x && x.ok ? undefined : 9000); setTimeout(() => go('msapps'), 800); } }, T('undoLast'))), msg);
  function p0(t) { return h('p', { class: 'muted', style: 'font-size:12px' }, t); }
}

// ---------- Internet speed test and problem finder (section on the Network page) ----------
function netDiagSection(m, reloadInfo) {
  const box = h('div', { class: 'card' }); const out = h('div', {});
  const LS = 'netHist'; const hist = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { return []; } };
  const f1 = (x, u) => (x == null ? '-' : '\u200E' + x + (u ? ' ' + u : ''));
  const stepKeys = ['adapter', 'ping', 'dns', 'speed'];
  let running = false;
  const verdict = (x) => {
    const L = x.l, v = x.v;
    const k = 'nd_' + x.k + '_' + (L === 'ok' ? 'ok' : L === 'wr' ? 'wr' : 'bd');
    let s = T(k); if (x.k === 'proxy' && L !== 'ok') s = T(x.proxy ? 'nd_proxy_px' : 'nd_proxy_vpn');
    return s.replace('{v}', v == null ? '-' : '\u200E' + v).replace('{b}', x.best == null ? '-' : '\u200E' + x.best);
  };
  function show(r) {
    if (!r || !r.ok) { out.replaceChildren(h('p', { class: r && r.error === 'stopped' ? 'muted' : 'bd' }, r && r.error === 'stopped' ? T('ndStopped') : r && r.error === 'Windows only' ? T('ndWinOnly') : T('ndFail'))); return; }
    const cell = (lab, val, unit) => h('div', { class: 'card', style: 'padding:10px;text-align:center' }, h('div', { class: 'muted', style: 'font-size:12px' }, lab), h('div', { class: 'big sm' }, f1(val, unit)));
    const sig = r.link === 'wifi' ? T('ndWifi') + ' ' + f1(r.wifi, '%') : T('ndEth');
    const rec = r.rec || {};
    out.replaceChildren(
      h('div', { class: 'dgrid' }, cell(T('ndDown'), r.down, 'Mbps'), cell(T('ndUp'), r.up, 'Mbps'), cell(T('ndPing'), r.ping, 'ms'), cell(T('ndJitter'), r.jitter, 'ms'), cell(T('ndLoss'), r.loss, '%'), cell(T('ndLink'), sig)),
      h('h3', { style: 'margin-top:14px' }, T('ndDiag')),
      h('div', { class: 'list' }, r.findings.map((x) => h('div', { class: 'item' }, h('span', { class: x.l }, x.l === 'ok' ? '\u2713' : x.l === 'wr' ? '!' : '\u2717'), h('div', { class: 't' }, h('span', {}, verdict(x)))))),
      h('p', { class: 'muted', style: 'font-size:12px' }, T('ndUsed').replace('{n}', r.mb)),
      h('h3', { style: 'margin-top:14px' }, T('ndFix')), h('p', { class: 'muted' }, T('ndFixNote')),
      h('div', { class: 'row' },
        h('button', { class: rec.flush ? '' : 'sec', onclick: async () => { const q = await call('net:flush'); toast(q && q.ok ? T('mDns') : T('ndFail')); } }, T('ndFlush')),
        h('button', { class: rec.cloudflare ? '' : 'sec', onclick: async () => { if (!(await confirmBox(T('dnsConfirm') + ' ' + T('dns_cloudflare') + '?', [], T('confirmChangeDns')))) return; const q = await call('net:dns', 'cloudflare'); toast(q && q.ok ? T('undoHint') : T('needsAdmin')); reloadInfo(); } }, T('ndCf')),
        h('button', { class: rec.reset ? 'danger' : 'sec', onclick: async () => { if (!(await confirmBox(T('netResetConfirm'), [], T('netResetTitle')))) return; const q = await runJob(T('netResetTitle'), () => call('net:reset')); if (q) toast(q && q.ok ? T('netResetDone') : T('needsAdmin'), 9000); } }, T('netResetTitle'))));
  }
  function drawHist() {
    const l = hist(); hbox.replaceChildren(...(l.length ? [h('h3', { style: 'margin-top:14px' }, T('ndLast')), h('div', { class: 'list' }, l.map((x) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, new Date(x.at).toLocaleString(document.documentElement.lang === 'ar' ? 'ar' : 'en')), h('span', { style: 'direction:ltr;unicode-bidi:isolate' }, '\u2193 ' + f1(x.down) + '   \u2191 ' + f1(x.up) + '   ping ' + f1(x.ping) + ' ms'))))), h('button', { class: 'sec', onclick: () => { localStorage.removeItem(LS); drawHist(); } }, T('ndClear'))] : []));
  }
  const hbox = h('div', {});
  const prog = h('div', {}); const bar = h('div', { class: 'bar' }, h('i', { style: 'width:0%' }));
  const go = h('button', { onclick: async () => {
    if (running) { await call('net:diagStop'); return; }
    running = true; go.textContent = T('ndStop'); go.className = 'sec'; out.replaceChildren();
    const lines = {}; prog.replaceChildren(...stepKeys.map((k) => (lines[k] = h('div', { class: 'factor' }, h('span', { class: 'muted' }, T('ndS_' + k)), h('span', { class: 'muted' }, '\u2014')))), bar);
    const off = window.api.on('net:progress', (p) => {
      if (p.pct != null) bar.firstChild.style.width = Math.round(p.pct * 100) + '%';
      const el = lines[p.step]; if (!el) return; const s = el.lastChild;
      if (p.state === 'done') { s.textContent = '\u2713'; s.className = 'ok'; } else { s.textContent = p.mbps != null ? '\u200E' + p.mbps + ' Mbps' : T('ndRunning'); s.className = 'muted'; }
    });
    const r = await call('net:diag'); off(); running = false; go.textContent = T('ndStart'); go.className = '';
    prog.replaceChildren(); show(r);
    if (r && r.ok) { const l = hist(); l.unshift({ at: r.at, down: r.down, up: r.up, ping: r.ping }); localStorage.setItem(LS, JSON.stringify(l.slice(0, 5))); drawHist(); }
  } }, T('ndStart'));
  box.append(h('h3', {}, T('ndTitle')), h('p', { class: 'muted' }, T('ndNote')), h('div', { class: 'row' }, go), prog, out, hbox);
  drawHist(); m.append(box);
}
