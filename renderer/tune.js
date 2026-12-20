'use strict';
const tw = (k) => T('tw' + k);
const twNum = (x) => new Intl.NumberFormat(state.lang).format(x);
const twPath = (p) => h('bdi', { dir: 'ltr', class: 'tw-path' }, p);
const twSize = (bytes) => twPath(fmt(bytes));
const twBadge = (text, tone = '') => h('span', { class: 'tw-badge ' + tone }, text);
const twButton = (text, fn, cls = 'sec') => h('button', { class: cls, onclick: fn }, text);
const twScanState = (info) => info ? tw(({ found: 'ScanFound', empty: 'ScanEmpty', partial: 'Partial', unavailable: 'ScanUnavailable', absent: 'ScanMissingLocation', action: 'ScanActionOnly' })[info.status] || 'ScanUnavailable') : '';
const twScanCounts = (info) => !info || info.status === 'action' ? '' : [['ScanChecked', info.checked], ['ScanFolders', info.dirs], ['ScanExcluded', info.excluded], ['ScanProtected', info.protected], ['ScanAbsent', info.absent], ['ScanReadErrors', info.errors]].filter(([, n], i) => i < 2 || n).map(([key, n]) => tw(key) + ': ' + twNum(n || 0)).join(' · ');
const twRow = (title, content, ...end) => h('div', { class: 'tw-item' }, h('div', { class: 'tw-info' }, h('b', {}, title), h('div', { class: 'muted' }, content)), ...end);
const twCallout = (title, text, warn = false) => h('div', { class: 'tw-callout' + (warn ? ' warn' : '') }, h('b', {}, title), h('span', {}, text));
const twMetrics = (rows) => h('div', { class: 'tw-metrics' }, rows.map(([title, value]) => h('div', {}, h('span', {}, title), h('strong', {}, value))));
const twHead = (m, group, title, sub) => m.append(h('header', { class: 'tw-head' }, h('div', { class: 'tw-kicker' }, group), h('h1', {}, title), h('p', { class: 'sub' }, sub)));
function twTabs(items, change, sel) {
  return h('div', { class: 'tw-tabs', role: 'group' }, items.map(([id, label]) => h('button', { class: id === sel ? 'on' : 'sec', 'aria-pressed': String(id === sel), onclick: () => change(id) }, label)));
}
const twError = (r) => h('p', { class: 'bd', role: 'alert' }, T(r?.error || 'failed'));
const twBar = (label, detail, ...buttons) => h('div', { class: 'tw-bar' }, h('div', {}, h('b', {}, label), h('div', { class: 'muted' }, detail)), h('div', { class: 'row' }, ...buttons));

async function diskHealthReview(m) {
  twHead(m, T('grp_diskG'), tw('DriveTitle'), tw('DriveIntro'));
  const out = h('div', { class: 'tw-stack', 'aria-live': 'polite' });
  const refresh = twButton(tw('DriveRefresh'), () => load(true));
  m.append(h('div', { class: 'row tw-between' }, h('b', {}, tw('DrivePhysical')), refresh), out);
  async function load(force) {
    refresh.disabled = true; out.replaceChildren(loading());
    const r = await call('health:list', force); refresh.disabled = false;
    if (!Array.isArray(r?.drives)) { out.replaceChildren(twError(r)); return; }
    const value = (v, unit) => v == null ? tw('NA') : ['°C','%'].includes(unit) ? twPath(twNum(v) + ' ' + unit) : twNum(v) + (unit ? ' ' + unit : '');
    const labels = { good: tw('DriveGood'), warning: tw('DriveWarn'), bad: tw('DriveBad'), unknown: tw('NA') };
    const worried = r.drives.filter((d) => ['warning', 'bad'].includes(d.health));
    out.replaceChildren(worried.length ? twCallout(tw('DriveBackup'), tw('DriveBackupNote'), true) : null,
      r.drives.length ? r.drives.map((d) => h('section', { class: 'card tw-panel' },
        h('div', { class: 'row tw-between' }, h('div', { class: 'row' }, h('b', {}, d.name || tw('NA')), h('span', { class: 'muted' }, [d.type, d.bus, d.size == null ? '' : fmt(d.size)].filter(Boolean).join(' · '))), twBadge(labels[d.health] || tw('NA'), d.health)),
        twMetrics([[T('hTemp'), value(d.temp, '°C')], [T('hHours'), value(d.hours, tw('Hours'))], [T('hWear'), value(d.wear, '%')]]),
        h('details', {}, h('summary', {}, tw('Details')), h('div', {}, tw('DriveReadErrors') + ': ' + value(d.readErr, ''), ' · ', tw('DriveWriteErrors') + ': ' + value(d.writeErr, ''))))) : h('p', { class: 'muted' }, T('healthNone')),
      h('p', { class: 'muted' }, tw('DriveNA')));
  }
  await load(false);
}

async function spaceReview(m) {
  twHead(m, T('grp_cleanG'), tw('MapTitle'), tw('MapIntro'));
  let mode = 'map', data = null, roots = [], selected = null, stack = [], busy = false;
  const out = h('div', { class: 'tw-stack' }), toolsRow = h('div', { class: 'row tw-between' });
  const rootSelect = h('select', { 'aria-label': tw('MapDrive'), onchange: (e) => { if (e.target.value) open(e.target.value, 'root'); } });
  const pick = twButton(tw('MapFolder'), async () => { const p = await call('map:pick'); if (typeof p === 'string') open(p, 'root'); });
  const back = twButton(T('back'), () => open(stack[stack.length - 2], 'up'));
  const reread = twButton(T('refresh'), () => { if (stack.length) open(stack.at(-1), 'refresh'); });
  function toolbar() {
    rootSelect.disabled = busy || roots.length === 0; pick.disabled = busy; back.disabled = busy || stack.length < 2; reread.disabled = busy || !stack.length;
    toolsRow.replaceChildren(h('div', { class: 'row' }, rootSelect, pick, stack.length > 1 ? back : null, stack.length ? reread : null), twTabs([['map', tw('MapView')], ['list', tw('MapList')], ['compare', rm('Space')]], (s) => { if(s===mode)return; mode = s; toolbar(); if (!busy) draw(); }, mode));
  }
  async function open(p, how) {
    if (!p || busy) return;
    busy = true; toolbar(); out.replaceChildren(loading());
    const r = await call('map:scan', p); busy = false;
    if (!r || r.error || !Array.isArray(r.items)) { data = null; out.replaceChildren(twError(r)); toolbar(); return; }
    data = r;
    if (how === 'root') stack = [r.dir]; else if (how === 'up') stack.pop(); else if (how === 'down') stack.push(r.dir);
    selected = r.items.find((x) => x.size > 0) || null;
    rootSelect.value = roots.some((x) => x.root === stack[0]) ? stack[0] : '';
    toolbar(); draw();
  }
  function draw() {
    if (mode === 'compare') { void rmSpacePane(out, data?.dir); return; }
    if (!data) { out.replaceChildren(rmStatus(rm('SpacePick'))); return; }
    const bar = h('div', {});
    const details = () => {
      if (!selected) { bar.replaceChildren(); return; }
      bar.replaceChildren(twBar(selected.name + ' · ' + fmt(selected.size), twPath(selected.path), twButton(tw('MapExplorer'), async () => { if (await call('map:reveal', selected.path) !== true) toast(tw('MapReadFailed')); }), twButton(tw('MapOpen'), () => open(selected.path, 'down'), '')));
    };
    const paint = h('div', { class: 'tw-map', role: 'group', 'aria-label': tw('MapView') });
    for (const [i, t] of (data.tiles || []).entries()) {
      const x = t.item, label = x.group ? tw(x.group === 'files' ? 'MapDirect' : 'MapOther') : x.name;
      const attrs = { class: 'tw-tile shade' + i % 6 + (t.w < 8 || t.h < 11 ? ' tiny' : ''), style: `inset-inline-start:${t.x}%;top:${t.y}%;width:${t.w}%;height:${t.h}%`, title: label + ' · ' + fmt(x.size), 'aria-label': label + ' · ' + fmt(x.size) };
      if (x.path) Object.assign(attrs, { onclick: (e) => { selected = x; paint.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); details(); }, 'aria-pressed': String(selected?.path === x.path) });
      paint.append(h(x.path ? 'button' : 'div', attrs, h('b', {}, label), h('span', {}, twSize(x.size))));
    }
    const list = h('div', { class: 'tw-items' }, data.items.map((x) => twRow(x.name, x.partial ? tw('MapPartialItem') : twPath(x.path), h('b', {}, twSize(x.size)), twButton(T('open'), () => open(x.path, 'down')))));
    out.replaceChildren(h('section', { class: 'card row tw-between' }, twPath(data.dir), h('b', {}, tw('MapMeasured') + ': ', twSize(data.total))),
      data.total > 0 && mode === 'map' ? paint : (data.items.length && mode === 'list' ? list : h('p', { class: 'muted' }, tw('MapNone'))),
      h('p', { class: 'muted' }, tw('MapDirect') + ': ', twSize(data.filesHere), data.other ? [' · ', tw('MapOther') + ': ', twSize(data.other)] : null),
      data.partial ? twCallout(tw('MapPartial'), tw('MapPartialNote'), true) : null,
      bar);
    details();
  }
  m.append(toolsRow, out); toolbar();
  const r = await call('map:volumes'); roots = r?.items || [];
  rootSelect.replaceChildren(h('option', { value: '' }, tw('MapDrive')), roots.map((x) => h('option', { value: x.root }, x.root + (x.name ? '  ' + x.name : '')))); toolbar();
  if (roots.length) { const primary = roots.find((v) => /^c:/i.test(v.root)) || roots[0]; await open(primary.root, 'root'); }
  else out.replaceChildren(r?.error ? twError(r) : h('p', { class: 'muted' }, tw('MapChoose')));
}

async function startupReview(m, commonStartup) {
  twHead(m, T('grp_speedG'), T('startupTitle'), tw('StartIntro'));
  let mode = 'common', filter = 'all', inv = null, busy = false;
  const tabs = h('div', { class: 'row tw-between' }), content = h('div', { class: 'tw-stack' });
  const common = h('div', {});
  const refresh = twButton(T('refresh'), () => advanced(true));
  function tabsDraw() { tabs.replaceChildren(twTabs([['common', tw('StartCommon')], ['history', rm('BootHistory')], ['advanced', tw('Advanced')]], switchTab, mode), mode === 'advanced' ? refresh : null); refresh.disabled = busy; }
  async function switchTab(x) {
    if (x === mode) return;
    mode = x; tabsDraw();
    if (mode === 'common') content.replaceChildren(common); else if (mode === 'history') { const pane = h('section', {}); content.replaceChildren(pane); await rmBootPane(pane); } else await advanced(false);
  }
  function draw() {
    if (mode !== 'advanced') return;
    const title = h('b', {}, tw('StartFilter'));
    const controls = h('div', { class: 'row' }, title, twTabs([['all', tw('All')], ['tasks', tw('StartTasks')], ['services', tw('StartServices')]], (f) => { filter = f; draw(); }, filter));
    const phases = inv?.phases || {};
    const v = (n) => Number.isFinite(n) ? twNum(n) + ' ' + tw('Seconds') : tw('NA');
    const items = [];
    if (filter !== 'services') for (const x of inv?.tasks || []) items.push(twRow(x.name, h('span', {}, tw('StartTask') + ' · ' + (x.boot && x.logon ? tw('StartBoth') : x.boot ? tw('StartBoot') : x.logon ? tw('StartLogon') : tw('StartTriggersOff')), ' · ', twPath(x.id)), twBadge(x.enabled ? tw('StartEnabled') : tw('StartDisabled'), x.enabled ? 'good' : '')));
    if (filter !== 'tasks') for (const x of inv?.services || []) items.push(twRow(x.name, h('span', {}, (x.delayed ? tw('StartDelayed') : tw('StartAuto')), ' · ', twPath(x.id)), twBadge(x.running ? tw('StartRunning') : tw('StartStopped'), x.running ? 'good' : '')));
    content.replaceChildren(twCallout(tw('StartReadonly'), tw('StartReadonlyNote')),
      h('section', { class: 'card tw-panel' }, h('b', {}, tw('StartLast')), twMetrics([[tw('StartTotal'), v(phases.secs)], [tw('StartMain'), v(phases.mainSecs)], [tw('StartPost'), v(phases.postSecs)]]), h('p', { class: 'muted' }, tw('StartNoImpact'))), controls,
      inv?.error ? twError(inv) : null, inv?.taskError || inv?.serviceError ? twCallout(tw('Partial'), [inv.taskError ? tw('StartTaskFail') : '', inv.serviceError ? tw('StartServiceFail') : ''].filter(Boolean).join(' '), true) : null,
      items.length ? h('div', { class: 'tw-items' }, items) : (!inv?.error ? h('p', { class: 'muted' }, T('none')) : null));
  }
  async function advanced(force) {
    if (busy) { content.replaceChildren(loading()); return; }
    if (inv && !force) { draw(); return; }
    busy = true; tabsDraw(); content.replaceChildren(loading()); inv = await call('startup:inventory'); busy = false; tabsDraw(); draw();
  }
  m.append(tabs, content); tabsDraw(); content.replaceChildren(common); await commonStartup(common, true);
}

function registryReview(m) {
  twHead(m, T('grp_cleanG'), tw('RegTitle'), tw('RegIntro'));
  const out = h('div', { class: 'tw-stack' }), toolsRow = h('div', { class: 'row tw-between' });
  let screen = 'results', record = null, picked = new Set(), results = null, page = 0, busy = false, tabTicket = 0;
  const refresh = twButton(T('scan'), scan), rowSize = 20;
  function toolsBar() {
    toolsRow.replaceChildren(twTabs([['results', tw('RegResults')], ['backups', tw('RegBackups')]], (s) => { if (!busy) { screen = s; render(); } }, screen), screen === 'results' ? refresh : null);
    refresh.disabled = busy;
  }
  async function scan() {
    if (busy) return;
    busy = true; results = null; record = null; toolsBar(); out.replaceChildren(loading());
    record = await call('reg:scan'); page = 0; picked = new Set(); busy = false; render();
  }
  function statusTitle(status) { const known = ['removed','changed','backupFailed','unverified','identity','unavailable','protected','present','restored']; return tw(known.includes(status) ? 'Reg_' + status : 'Reg_unverified'); }
  function render() {
    const id = ++tabTicket;
    toolsBar();
    if (screen === 'backups') {
      out.replaceChildren(loading());
      call('reg:backups').then((b) => {
        if (id !== tabTicket || screen !== 'backups') return;
        if (!Array.isArray(b?.items)) { out.replaceChildren(twError(b)); return; }
        out.replaceChildren(twCallout(tw('RegBackups'), tw('RegBackupRestore')),
          b.items.length ? h('div', { class: 'tw-items' }, b.items.map((x) => twRow(x.name, h('span', {}, twPath(x.key), ' · ', new Date(x.ts).toLocaleString(state.lang)), twButton(T('regRestore'), async () => {
            if (busy || !(await confirmBox(tw('RegRestoreOne'), [x.key + ' · ' + x.name], T('confirmRestoreBackup')))) return;
            busy = true; toolsBar(); const r = await call('reg:restore', x.id); busy = false;
            toast(r?.error ? T(r.error) : statusTitle(r?.status)); render();
          })))) : h('p', { class: 'muted' }, T('none')),
          b.legacy ? twCallout(tw('RegOld'), tw('RegOldNote')) : null,
          b.legacy ? h('div', { class: 'row' }, twButton(tw('RegOldOpen'), async () => { if (await call('reg:legacyFolder') !== true) toast(T('failed')); })) : null);
      });
      return;
    }
    const note = twCallout(tw('RegGate'), tw('RegGateNote'));
    if (!Array.isArray(record?.items)) {
      out.replaceChildren(note, results ? outcome() : null, record?.error ? twError(record) : h('p', { class: 'muted' }, tw('RegStart'))); return;
    }
    const entries = record.items;
    const size = Math.max(1, Math.ceil(entries.length / rowSize));
    const view = h('div', { class: 'tw-items' }), button = twButton(tw('RegReview'), async () => {
      const sel = entries.filter((x) => picked.has(x.id) && x.eligible);
      if (busy || !sel.length || sel.length > 25) return;
      const lines = sel.map((x) => x.key + ' · ' + x.name + ' · ' + x.detail);
      if (!(await confirmBox(tw('RegRemovePrompt'), lines, T('confirmRegistryFix'), true))) return;
      busy = true; toolsBar(); out.replaceChildren(loading());
      const r = await call('reg:clean', { token: record.token, ids: sel.map((x) => x.id) });
      busy = false; results = r || { error: 'failed' }; record = null; picked.clear(); render();
    }, '');
    const count = h('b', {});
    function update() { count.textContent = picked.size ? twNum(picked.size) + ' ' + tw('SelectedCount') : tw('RegNoChoice'); button.disabled = !picked.size; }
    for (const x of entries.slice(page * rowSize, page * rowSize + rowSize)) {
      const cb = x.eligible ? h('input', { type: 'checkbox', checked: picked.has(x.id), 'aria-label': x.name, onchange: (e) => { if (e.target.checked && picked.size >= 25) { e.target.checked = false; toast(tw('RegLimit')); return; } if (e.target.checked) picked.add(x.id); else picked.delete(x.id); update(); } }) : null;
      const row = twRow(x.name, h('span', {}, T('rc_' + x.cat), ' · ', twPath(x.detail), h('details', {}, h('summary', {}, tw('RegKey')), h('div', {}, twPath(x.key)))), twBadge(x.eligible ? tw('RegManual') : tw('RegReadOnly')));
      if (cb) row.prepend(cb);
      view.append(row);
    }
    const bar = twBar('', tw('RegSelectNote'), button); bar.firstElementChild.firstElementChild.replaceWith(count); update();
    const prev = twButton(tw('Prev'), () => { page--; render(); }), next = twButton(tw('Next'), () => { page++; render(); }); prev.disabled = page <= 0; next.disabled = page + 1 >= size;
    const coverage = record.categories && h('details', { class: 'card tw-panel', ...(document.querySelector('#registry-coverage')?.open ? { open: true } : {}), id: 'registry-coverage' },
      h('summary', {}, tw('ScanCoverage')), h('p', { class: 'muted' }, tw('RegScope')),
      Object.entries(record.categories).map(([cat, x]) => twRow(T('rc_' + cat),
        [['ScanChecked', x.checked], ['RegEligible', x.eligible], ['RegReadOnly', x.readOnly], ['ScanSources', x.sourcesRead], ['ScanAbsent', x.absent], ['ScanExcluded', x.excluded]].map(([k, v]) => tw(k) + ': ' + twNum(v)).join(' · '),
        x.failed ? twBadge(tw('ScanReadError')) : null)));
    out.replaceChildren(note, record.partial ? twCallout(tw('Partial'), record.capped ? tw('RegPartial') + ' ' + tw('ScanCapped') : tw('RegPartial'), true) : null, coverage,
      h('div', { class: 'row tw-between' }, h('b', {}, tw('RegAll')), twBadge(tw('RegNoAuto'))),
      entries.length ? view : h('p', { class: 'muted' }, tw(record.partial ? 'ScanMissingResults' : 'RegNoResults')),
      size > 1 ? h('div', { class: 'row' }, prev, h('span', { class: 'muted' }, twNum(page + 1) + ' / ' + twNum(size)), next) : null, bar);
  }
  function outcome() {
    return results.error ? twError(results) : h('section', { class: 'card tw-panel' }, h('b', {}, tw('RegOutcome')), (results.results || []).map((x) => twRow(x.name, statusTitle(x.status), x.backup ? twBadge(tw('RegBackupSaved'), 'good') : null)));
  }
  m.append(toolsRow, out); render();
}

function tempReviewPage(m, advancedClean) {
  twHead(m, T('grp_cleanG'), tw('TempTitle'), tw('TempIntro'));
  let screen = 'temp', busy = false, last = null, results = {}, checked = {}, detail = null, offset = 0;
  const body = h('div', { class: 'tw-stack' }), tabs = h('div', { class: 'row tw-between' });
  const advanced = h('div', {});
  const re = twButton(T('scan'), () => scan('user'));
  const cleanBtn = twButton(tw('TempReview'), commit, '');
  const scopes = [['user', tw('TempUser'), '%TEMP%', tw('TempAgeUser')], ['windows', tw('TempWin'), '%SystemRoot%\\Temp', tw('TempAgeWin')]];
  function drawTabs() {
    tabs.replaceChildren(twTabs([['temp', tw('TempTitle')], ['advanced', tw('Advanced')]], (s) => {
      if (busy || screen === s) return;
      screen = s; drawTabs(); if (s === 'advanced') { body.replaceChildren(advanced); if (!advanced.hasChildNodes()) advancedClean(advanced); }
      else draw();
    }, screen), screen === 'temp' ? re : null);
    re.disabled = busy;
  }
  async function scan(scope) {
    if (busy) return;
    busy = true; detail = null; delete results[scope]; checked[scope] = false; drawTabs(); body.replaceChildren(loading());
    results[scope] = await call('temp:scan', scope);
    if (scope === 'user') checked.user = !!results.user?.count;
    busy = false; drawTabs(); draw();
  }
  async function files(scope, from) {
    if (busy) return;
    const r = await call('temp:details', scope, results[scope]?.token, from);
    detail = { scope, r }; offset = from; draw();
  }
  const sum = (prop, scopes2 = scopes) => scopes2.reduce((n, [x]) => n + (results[x]?.[prop] || 0), 0);
  async function commit() {
    if (busy) return;
    const choose = scopes.filter(([s]) => checked[s] && results[s]?.count);
    if (!choose.length) return;
    const notes = choose.map(([s, label, p]) => label + ' · ' + p + ' · ' + twNum(results[s].count) + ' · ' + fmt(results[s].bytes));
    if (!(await confirmBox(tw('TempConfirm'), [...notes, tw('TempPermanent')], T('cleanSelected'), true))) return;
    busy = true; body.replaceChildren(loading()); drawTabs();
    last = await call('temp:clean', choose.map(([scope]) => ({ scope, token: results[scope].token })));
    for (const [s] of choose) { delete results[s]; checked[s] = false; }
    busy = false; detail = null; drawTabs(); draw();
  }
  function outcome() {
    if (!last) return null;
    if (last.error) return twError(last);
    if (!last.result) return twError({ error: 'failed' });
    const x = last.result;
    return h('section', { class: 'card tw-panel', 'aria-live': 'polite' }, h('b', {}, tw('TempOutcome')),
      twMetrics([[tw('TempDeleted'), twNum(x.deleted)], [tw('TempDeletedBytes'), twSize(x.bytes)], [T('skipped'), twNum(x.changed + x.locked + x.missing + x.unreadable + x.protectedCount)]]),
      h('p', { class: 'muted' }, [['Changed', x.changed], ['Locked', x.locked], ['Missing', x.missing], ['Unread', x.unreadable], ['Protected', x.protectedCount]].filter(([, v]) => v).map(([k, v]) => tw('Temp' + k) + ': ' + twNum(v)).join(' · ') || tw('TempNoSkipped')));
  }
  function draw() {
    if (screen !== 'temp') return;
    const rows = scopes.map(([scope, title, p, age]) => {
      const x = results[scope];
      const change = h('input', { type: 'checkbox', 'aria-label': title, checked: !!checked[scope], disabled: !x?.count || busy, onchange: (e) => { checked[scope] = e.target.checked; draw(); } });
      const why = h('span', {}, twPath(x?.root || p), ' · ', age, scope === 'windows' ? ' · ' + tw('TempOptIn') : '', typeof x?.checked === 'number' ? h('div', {}, tw('ScanChecked') + ': ' + twNum(x.checked) + ' · ' + (x.partial ? tw('Partial') : x.count ? tw('ScanFound') : tw('ScanEmpty'))) : null);
      const row = twRow(title, why, h('b', {}, x?.error ? T(x.error) : x ? twSize(x.bytes) : tw('TempNotScanned')), x?.count ? twButton(tw('TempFiles'), () => files(scope, 0)) : twButton(T('scan'), () => scan(scope)));
      row.prepend(change); return row;
    });
    const choose = scopes.filter(([s]) => checked[s] && results[s]?.count), selected = sum('bytes', choose);
    const skipped = sum('recent') + sum('unreadable') + sum('protectedCount');
    const d = detail?.r;
    const prev = twButton(tw('Prev'), () => files(detail.scope, offset - 35)), next = twButton(tw('Next'), () => files(detail.scope, offset + 35));
    prev.disabled = offset < 35; next.disabled = !d?.count || offset + 35 >= d.count;
    cleanBtn.disabled = choose.length === 0 || busy;
    body.replaceChildren(outcome(), twMetrics([[tw('TempEligible'), twSize(sum('bytes'))], [tw('TempEligibleCount'), twNum(sum('count'))], [tw('TempExcluded'), twNum(skipped)]]),
      h('div', { class: 'tw-items' }, rows),
      d ? h('section', { class: 'card tw-panel' }, h('div', { class: 'row tw-between' }, h('b', {}, tw('TempFiles')), twButton(T('cancel'), () => { detail = null; draw(); })), d.error ? twError(d) : h('div', { class: 'tw-items' }, d.items.map((x) => twRow(twPath(x.file), new Date(x.modified).toLocaleString(state.lang), h('b', {}, twSize(x.bytes))))), d?.count > 35 ? h('div', { class: 'row' }, prev, h('span', { class: 'muted' }, twNum(offset + 1) + ' / ' + twNum(d.count)), next) : null) : null,
      Object.values(results).some((x) => x?.partial) ? twCallout(tw('Partial'), tw('TempPartial'), true) : null,
      skipped ? h('p', { class: 'muted' }, tw('TempChanged') + ': ' + twNum(sum('recent')) + ' · ' + tw('TempUnread') + ': ' + twNum(sum('unreadable')) + ' · ' + tw('TempProtected') + ': ' + twNum(sum('protectedCount'))) : null,
      twCallout(tw('TempPersonal'), tw('TempPersonalNote')), twBar([tw('SelectedCount') + ': ', twSize(selected)], tw('TempEstimate'), cleanBtn));
  }
  m.append(tabs, body); drawTabs(); draw(); scan('user');
}
