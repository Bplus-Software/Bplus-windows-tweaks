'use strict';
// Pages added in 0.2.0: registry, duplicates, services, tasks, game mode, software updates, context menu, disk health, network, disk map.
// Shows what a long task is doing right now: title, current step text, progress bar (or moving bar when unknown), elapsed time.
let jobActive = false;
async function runJob(title, fn) {
  const report = (pr) => { if (pr.text) txt.textContent = pr.text + (pr.pct != null ? '  ' + Math.round(pr.pct * 100) + '%' : ''); if (pr.pct != null) { bar.classList.remove('ind'); bar.firstChild.style.width = Math.round(pr.pct * 100) + '%'; } };
  if (jobActive) { toast(T('jobBusy')); return null; }
  jobActive = true;
  const el = $('#job'); const t0 = Date.now();
  const txt = h('div', { class: 'jt' }, T('jobStarting')); const bar = h('div', { class: 'bar ind' }, h('i')); const tm = h('span', { class: 'muted' }, '0:00');
  el.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', {}, title), tm), txt, bar); el.hidden = false;
  const iv = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); tm.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  const off = window.api.on('job:progress', report);
  let r;
  try { r = await fn(report); } finally { clearInterval(iv); off(); jobActive = false; }
  el.replaceChildren(h('div', { class: 'row' }, h('b', { class: 'ok' }, '\u2713 ' + title + '  (' + tm.textContent + ')')));
  setTimeout(() => { if (!jobActive) el.hidden = true; }, 6000);
  return r;
}
const refreshBtn = (fn) => h('button', { class: 'sec', onclick: fn }, T('refresh'));
const loading = () => h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing'));
const tagEl = (t) => h('span', { class: 'tag ' + (t === 'careful' ? 'review' : t === 'protected' ? 'admin' : t) }, T('tag_' + t));
const item = (title, sub, ...rest) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, title), h('span', {}, sub || '')), ...rest);
const head = (m, k) => m.append(h('h1', {}, T('nav_' + k)), h('p', { class: 'sub' }, T('sub_' + k)));
const errBox = (r) => (r && r.error ? h('p', { class: 'bd' }, r.error) : null);

// ---------- Registry ----------
const regState = { items: null, sel: {} };
async function registryPage(m) {
  head(m, 'registry');
  m.append(h('div', { class: 'banner' }, T('regHonest')));
  const box = h('div', {});
  const bk = h('div', {});
  m.append(box, h('h3', { style: 'margin-top:22px' }, T('regBackups')), bk);
  async function scan() {
    box.replaceChildren(loading());
    const r = await call('reg:scan');
    if (!r || !Array.isArray(r.items)) { box.replaceChildren(errBox(r) || h('p', { class: 'muted' }, T('none'))); return; }
    regState.items = r.items; regState.stats = r.stats; regState.sel = {}; for (const i of r.items) regState.sel[i.id] = false; draw();
  }
  function draw() {
    const its = regState.items;
    const cats = ['run_broken', 'uninstall_orphan', 'shared_dlls', 'app_paths', 'muicache', 'installer_folders', 'open_with'];
    const stats = h('div', { class: 'card', style: 'margin:12px 0' }, h('h3', {}, T('regChecked')), ...cats.map((c) => { const s = (regState.stats || {})[c] || { checked: 0, found: 0 }; return h('div', { class: 'factor' }, h('span', { class: 'muted' }, T('rc_' + c)), h('b', { class: s.failed ? 'wr' : s.found ? 'wr' : 'ok' }, s.failed ? T('regCheckFail') : T('regChecked1') + ' ' + s.checked + '  |  ' + T('regFound1') + ' ' + s.found)); }));
    if (!its.length) { box.replaceChildren(h('p', { class: 'ok' }, T('regNone')), stats, h('button', { class: 'sec', onclick: scan }, T('scan'))); return; }
    const cnt = h('b', {});
    const btn = h('button', { onclick: async () => {
      const ids = its.filter((i) => regState.sel[i.id]).map((i) => i.id);
      if (!(await confirmBox(T('regConfirm') + ' (' + ids.length + ')', [T('regBackupNote')]))) return;
      const r = await runJob(T('regClean'), () => call('reg:clean', ids));
      if (!r) return;
      toast(r.error || (T('regDone') + ': ' + r.done + (r.failed ? ', ' + r.failed + ' ' + T('failed') : '') + (r.restorePoint ? '' : ' | ' + T('rpFail'))), 10000);
      scan(); loadBk();
    } }, T('regClean'));
    const upd = () => { const n = its.filter((i) => regState.sel[i.id]).length; cnt.textContent = T('selected') + ': ' + n; btn.disabled = !n; };
    box.replaceChildren(...[stats, ...cats.map((c) => {
      const g = its.filter((i) => i.cat === c); if (!g.length) return null;
      const all = h('input', { type: 'checkbox', onchange: (e) => { g.forEach((i) => (regState.sel[i.id] = e.target.checked)); draw(); } });
      return h('div', {}, h('div', { class: 'row', style: 'margin-top:12px' }, all, h('b', {}, T('rc_' + c) + ' (' + g.length + ')'), h('span', { class: 'tag ' + g[0].safety }, T(g[0].safety))),
        h('div', { class: 'muted', style: 'margin:2px 0 6px' }, T('rc_' + c + '_w')),
        h('div', { class: 'list' }, g.slice(0, 200).map((i) => h('div', { class: 'item' }, h('input', { type: 'checkbox', checked: !!regState.sel[i.id], onchange: (e) => { regState.sel[i.id] = e.target.checked; upd(); } }), h('div', { class: 't' }, h('b', {}, i.name), h('span', {}, i.detail))))));
    }), h('div', { class: 'row' }, btn, cnt, h('button', { class: 'sec', onclick: scan }, T('scan')))].filter(Boolean));
    upd();
  }
  async function loadBk() {
    const l = await call('reg:backups');
    bk.replaceChildren(...(Array.isArray(l) && l.length ? l.map((b) => item(new Date(b.ts).toLocaleString(), b.count + ' ' + T('regEntries'), h('button', { class: 'sec', onclick: async () => { if (!(await confirmBox(T('regRestoreQ')))) return; const r = await call('reg:restore', b.id); toast(r && r.ok ? T('regRestored') : T('failed')); } }, T('regRestore')))) : [h('p', { class: 'muted' }, T('none'))]));
  }
  m.append(h('p', { class: 'ok', style: 'font-size:13px' }, T('regNever')));
  if (regState.items) draw(); else box.replaceChildren(h('button', { onclick: scan }, T('scan')));
  loadBk();
}

// ---------- Duplicates ----------
async function duplicatesPage(m) {
  head(m, 'duplicates');
  m.append(h('div', { class: 'banner' }, T('dupHow')));
  const box = h('div', {}); m.append(box);
  async function go2() {
    box.replaceChildren(loading());
    const r = await call('dup:scan');
    if (!r || !Array.isArray(r.groups)) { box.replaceChildren(errBox(r) || h('p', { class: 'muted' }, T('none'))); return; }
    if (!r.groups.length) { box.replaceChildren(h('p', { class: 'ok' }, T('dupNone')), h('button', { class: 'sec', onclick: go2 }, T('scan'))); return; }
    const del = {}; // path -> true when ticked for the Recycle Bin
    for (const g of r.groups) { const newest = g.files.reduce((a, f) => (f.mtime > a.mtime ? f : a), g.files[0]); for (const f of g.files) del[f.path] = f !== newest; }
    const all = r.groups.flatMap((g) => g.files);
    const lab = h('b', {});
    const btn = h('button', { onclick: async () => {
      const paths = all.filter((f) => del[f.path]).map((f) => f.path);
      if (!(await confirmBox(T('dupConfirm') + ' (' + paths.length + ')', [T('trashNote')]))) return;
      const x = await runJob(T('dupMove'), () => call('dup:delete', paths));
      if (x) toast(x.error || (T('cleanedDone') + ': ' + fmt(x.freed) + ', ' + x.deleted + ' ' + T('files') + (x.skipped ? ', ' + x.skipped + ' ' + T('skipped') : '')), 9000);
      go2();
    } }, T('dupMove'));
    const upd = () => { const sel = all.filter((f) => del[f.path]); lab.textContent = T('selected') + ': ' + sel.length + '  |  ' + fmt(sel.reduce((a, f) => a + f.size, 0)); btn.disabled = !sel.length; };
    box.replaceChildren(
      h('p', { class: 'muted' }, r.total + ' ' + T('dupGroups') + (r.total > r.groups.length ? ' (' + T('dupShown') + ' ' + r.groups.length + ')' : '')),
      ...r.groups.map((g) => h('div', { class: 'card', style: 'margin-bottom:10px' }, h('h3', {}, g.files.length + ' ' + T('dupCopies') + '  |  ' + fmt(g.files[0].size) + ' ' + T('dupEach')),
        ...g.files.map((f) => h('label', { class: 'item', style: 'margin:4px 0' }, h('input', { type: 'checkbox', checked: !!del[f.path], onchange: (e) => {
          del[f.path] = e.target.checked;
          if (g.files.every((x) => del[x.path])) { del[f.path] = false; e.target.checked = false; toast(T('dupKeepOne')); }
          upd();
        } }), h('div', { class: 't' }, h('b', {}, f.path.split(/[\\/]/).pop()), h('span', {}, f.path + '  |  ' + new Date(f.mtime).toLocaleDateString())))))),
      h('div', { class: 'row' }, btn, lab, h('button', { class: 'sec', onclick: go2 }, T('scan'))));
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
  async function turnOff(s) {
    const r = await call('svc:set', s.name, 'disabled');
    if (r && r.ok) { s.mode = 'disabled'; s.state = 'Stopped'; return true; }
    return false;
  }
  function row(s) {
    const off = s.mode === 'disabled';
    const act = s.tag === 'protected' ? h('span', { class: 'muted' }, T('locked')) : h('button', { class: off ? 'sec' : '', onclick: async () => {
      if (!off && !(await confirmBox(T('svcConfirm') + ' ' + s.display + '?', [s.reason ? T('sv_' + s.name) : '', s.tag === 'careful' ? T('svcCareful') : ''].filter(Boolean)))) return;
      const r = await call('svc:set', s.name, off ? 'manual' : 'disabled');
      if (r && r.ok) { s.mode = off ? 'manual' : 'disabled'; if (!off) s.state = 'Stopped'; draw(); toast(T('undoHint')); } else toast(T('needsAdmin'));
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
      if (!(await confirmBox(T('svcAllConfirm') + ' (' + sug.length + ')', sug.map((s) => s.display)))) return;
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
      if (!(await confirmBox(T('taskConfirm') + ' ' + t.name + '?'))) return;
      const r = await call('task:disable', t.path, t.name);
      if (r && r.ok) { l.splice(l.indexOf(t), 1); draw(); toast(T('undoHint')); } else toast(T('needsAdmin'));
    } }, T('disable')))) : [h('p', { class: 'muted' }, T('none'))]));
  }
  draw();
}

// ---------- Game mode ----------
async function gamePage(m) {
  head(m, 'game');
  m.append(h('p', { class: 'muted' }, T('gameNoRam')));
  const out = h('div', { class: 'list' }, loading()); m.append(out);
  const r = await call('game:apps');
  if (!r || r.error) { out.replaceChildren(errBox(r)); return; }
  const sel = {}; let power = true;
  function draw() {
    if (r.active) { out.replaceChildren(h('div', { class: 'card' }, h('h3', {}, T('gameOn')), h('button', { onclick: async () => { const x = await call('game:stop'); toast(T('gameRestored') + ': ' + (x.reopened || 0)); go('game'); } }, T('gameStop')))); return; }
    out.replaceChildren(...[...r.apps.map((a) => item(a.title, a.name + '  |  ' + a.mb + ' MB', h('input', { type: 'checkbox', checked: !!sel[a.id], onchange: (e) => (sel[a.id] = e.target.checked) }))),
      r.apps.length ? null : h('p', { class: 'muted' }, T('none')),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => (power = e.target.checked) }), T('gamePower')),
      h('div', { class: 'row' }, h('button', { onclick: async () => {
        const ids = r.apps.filter((a) => sel[a.id]).map((a) => a.id);
        if (!(await confirmBox(T('gameConfirm') + ' (' + ids.length + ')', [T('gameSave')]))) return;
        const x = await runJob(T('gameStart'), () => call('game:start', ids, power)); if (!x) return; toast(x.error || (T('gameStarted') + ': ' + x.closed + '/' + x.asked), 8000); go('game');
      } }, T('gameStart')))].filter(Boolean));
  }
  draw();
}

// ---------- Software updates ----------
async function swupdatePage(m) {
  head(m, 'swupdate');
  const out = h('div', { class: 'list' }, loading()); m.append(out);
  const r = await call('sw:list');
  if (!r || r.error) { out.replaceChildren(errBox(r)); return; }
  if (r.missing) { out.replaceChildren(h('p', { class: 'wr' }, T('swNoWinget'))); return; }
  if (!r.items.length) { out.replaceChildren(h('p', { class: 'ok' }, T('swNone'))); return; }
  out.replaceChildren(...r.items.map((u) => { const b = h('button', { onclick: async () => {
    if (!(await confirmBox(T('swConfirm') + ' ' + u.name + ' ' + u.version + ' > ' + u.available + '?'))) return;
    b.disabled = true; const x = await runJob(T('swUpdate') + ' ' + u.name, () => call('sw:upgrade', u.id)); if (!x) { b.disabled = false; return; }
    toast(x.ok ? T('swDone') : (T('failed') + ': ' + (x.msg || '')), 9000); if (x.ok) b.closest('.item').remove(); else { b.disabled = false; b.textContent = T('swUpdate'); }
  } }, T('swUpdate')); return item(u.name, u.id + '  |  ' + u.version + '  >  ' + u.available, b); }));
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

// ---------- Disk health ----------
async function healthPage(m) {
  head(m, 'health');
  const out = h('div', {}, loading()); m.append(h('div', { class: 'row' }, refreshBtn(async () => { out.replaceChildren(loading()); await call('health:list', true); go('health'); })), out);
  const l = await call('health:list');
  if (!Array.isArray(l) || !l.length) { out.replaceChildren(errBox(l) || h('p', { class: 'muted' }, T('healthNone'))); return; }
  out.replaceChildren(...l.map((d) => {
    const ok = d.Health === 'Healthy';
    const rows = [[T('hType'), (d.Type || '?') + ' / ' + (d.Bus || '')], [T('hSize'), fmt(d.Size || 0)], [T('hStatus'), d.Health + ' / ' + d.Op]];
    if (d.Temp != null) rows.push([T('hTemp'), d.Temp + ' C']);
    if (d.Wear != null) rows.push([T('hWear'), d.Wear + '%']);
    if (d.Hours != null) rows.push([T('hHours'), d.Hours + '']);
    if (d.ReadErr != null) rows.push([T('hErr'), (d.ReadErr || 0) + ' / ' + (d.WriteErr || 0)]);
    return h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h3', {}, d.Name, '  ', h('span', { class: ok ? 'ok' : 'bd' }, ok ? T('hGood') : T('hBad'))), ...rows.map(([a, b]) => h('div', { class: 'factor' }, h('span', { class: 'muted' }, a), h('b', {}, b))));
  }), h('p', { class: 'muted' }, T('healthNote')));
}

// ---------- Network ----------
async function networkPage(m) {
  head(m, 'network');
  const info = h('div', {}); m.append(info);
  async function load() { const l = await call('net:info'); info.replaceChildren(...(Array.isArray(l) && l.length ? l.map((a) => item(a.name, 'DNS: ' + (a.dns.join(', ') || 'auto'))) : [h('p', { class: 'muted' }, T('none'))])); }
  load();
  m.append(h('h3', { style: 'margin-top:18px' }, 'DNS'), h('div', { class: 'row' }, ['auto', 'cloudflare', 'google', 'quad9'].map((p) => h('button', { class: p === 'auto' ? 'sec' : '', onclick: async () => {
    if (!(await confirmBox(T('dnsConfirm') + ' ' + T('dns_' + p) + '?'))) return;
    const r = await call('net:dns', p); toast(r && r.ok ? T('undoHint') : T('needsAdmin')); load();
  } }, T('dns_' + p)))),
  h('h3', { style: 'margin-top:18px' }, T('netResetTitle')), h('p', { class: 'muted' }, T('netResetNote')),
  h('button', { class: 'danger', onclick: async () => { if (!(await confirmBox(T('netResetConfirm')))) return; const r = await runJob(T('netResetTitle'), () => call('net:reset')); if (r) toast(r && r.ok ? T('netResetDone') : T('needsAdmin'), 9000); } }, T('netResetTitle')));
}

// ---------- Disk map ----------
async function diskmapPage(m) {
  head(m, 'diskmap');
  const out = h('div', {}); const path = h('b', {}); m.append(h('div', { class: 'row' }, path), out);
  async function scan(dir) {
    path.textContent = dir; out.replaceChildren(loading());
    const r = await call('map:scan', dir);
    if (!r || r.error) { out.replaceChildren(errBox(r)); return; }
    const max = Math.max(1, ...r.items.map((i) => i.size));
    const up = dir.replace(/[\\/]+$/, '').replace(/[^\\/]+$/, '');
    out.replaceChildren(...[
      dir.length > 3 ? h('div', { class: 'row' }, h('button', { class: 'sec', onclick: () => scan(up || dir.slice(0, 3)) }, T('back'))) : null,
      r.partial ? h('p', { class: 'wr' }, T('mapPartial')) : null,
      h('div', { class: 'list' }, r.items.map((i) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, i.name + (i.partial ? ' *' : '')), h('div', { class: 'bar', style: 'margin-top:4px' }, h('i', { style: 'width:' + Math.round(i.size / max * 100) + '%' }))),
        h('span', { class: 'sz' }, fmt(i.size)), h('button', { class: 'sec', onclick: () => scan(i.path) }, T('open')), h('button', { class: 'sec', onclick: () => call('map:reveal', i.path) }, T('showFolder'))))),
      h('p', { class: 'muted' }, T('mapFiles') + ': ' + fmt(r.filesHere))].filter(Boolean));
  }
  scan('C:\\');
}

// ---------- Wipe free space (section on the Privacy page) ----------
function wipeSection(m) {
  const st = h('span', { class: 'muted' }); let running = false;
  const b = h('button', { class: 'sec', onclick: async () => {
    if (running) { await call('wipe:stop'); running = false; b.textContent = T('wipeStart'); st.textContent = ''; return; }
    if (!(await confirmBox(T('wipeConfirm')))) return;
    if (await call('wipe:start', 'C')) { running = true; b.textContent = T('wipeStop'); st.textContent = T('wipeRunning'); }
  } }, T('wipeStart'));
  window.api.on('wipe:done', () => { running = false; b.textContent = T('wipeStart'); st.textContent = T('wipeDone'); });
  call('wipe:running').then((r) => { if (r === true) { running = true; b.textContent = T('wipeStop'); st.textContent = T('wipeRunning'); } });
  m.append(h('h1', { style: 'margin-top:26px;font-size:18px' }, T('wipeTitle')), h('p', { class: 'sub' }, T('wipeSub')), h('div', { class: 'row' }, b, st));
}
