'use strict';
// Small window opened by the right-click entries (force delete, secure wipe). Steps: look, confirm (with the programs holding the item), progress, result.
// The window stays open until the user presses Close.
const q = new URLSearchParams(location.search);
const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
const T = (k) => (I18N[lang][k] != null ? I18N[lang][k] : (I18N.en[k] != null ? I18N.en[k] : k));
document.documentElement.lang = lang; document.documentElement.dir = I18N[lang].dir || (lang === 'ar' ? 'rtl' : 'ltr');
// DOM replaceChildren()/append() turn a null into the text "null" (this showed as "nullnull" in 0.3.5): drop empty values first.
for (const fn of ['replaceChildren', 'append']) { const o = Element.prototype[fn]; Element.prototype[fn] = function (...k) { return o.apply(this, k.flat().filter((x) => x != null && x !== false)); }; }
if (q.get('theme') === 'light') document.body.classList.add('light');
const bridge = window.api;
const H = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === 'onclick') e.onclick = v; else if (v != null && v !== false) e.setAttribute(k, v); } for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };
const fmtSize = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const $title = document.getElementById('fdTitle'), $body = document.getElementById('fdBody'), $btns = document.getElementById('fdBtns');
const S = { mode: ['wipe', 'scan'].includes(q.get('mode')) ? q.get('mode') : 'force', items: [], phase: 'look', passes: 1, cur: null };
const closeWin = () => bridge.invoke('fdw:close');
const mk = (path) => ({ path, info: null, media: null, msg: null, ok: false, pct: 0, stage: '', cnt: null, closed: false });

async function look(it) {
  it.info = await bridge.invoke('fdw:inspect', it.path);
  if (S.mode === 'wipe' && it.info && it.info.ok) it.media = await bridge.invoke('fdw:media', it.path);
}
async function lookAll(list) { await Promise.all(list.map(look)); if (S.phase === 'look') S.phase = 'confirm'; draw(); }
const valid = () => S.items.filter((i) => i.info && i.info.ok && !i.ok);
const needsPerm = (i) => !!(i.info && ((i.info.lockers && i.info.lockers.length) || !i.info.fixed));

function pathCard(it, extra) { return H('div', { class: 'fdc' }, H('bdi', { class: 'fp' }, it.path), ...extra); }
function confirmView() {
  const one = S.items.length === 1;
  $title.textContent = T(S.mode === 'wipe' ? (one ? 'fdw_wOne' : 'fdw_wMany') : (one ? 'fdw_qOne' : 'fdw_qMany'));
  const cards = S.items.map((it) => {
    const i = it.info; const k = [];
    if (!i.ok) k.push(H('p', { class: 'bd' }, T('fd_' + i.reason)));
    else {
      k.push(H('p', { class: 'muted' }, i.isDir ? T('fdFolder').replace('{n}', i.files) + (i.more ? '+' : '') : T('fdFile') + (i.size != null ? ' (\u2066' + fmtSize(i.size) + '\u2069)' : '')));
      if (S.mode === 'force') {
        if (i.lockers && i.lockers.length) {
          k.push(H('p', { class: 'wr' }, T('fdLocked')));
          for (const l of i.lockers) k.push(H('div', { class: 'lk' }, H('div', { class: 'n' }, H('b', {}, l.name || l.proc || '?'), H('span', {}, (l.proc ? l.proc + '.exe  ' : '') + 'PID ' + l.pid)),
            l.system ? H('span', { class: 'muted' }, T('fdw_system')) : H('button', { class: 'sec', onclick: async () => { await bridge.invoke('fdw:closeProc', l.pid); await look(it); draw(); } }, T('fdw_closeProc'))));
          if (i.lockers.some((l) => !l.system)) k.push(H('p', { class: 'muted' }, T('fdw_closeWarn')));
          if (i.lockers.some((l) => l.system)) k.push(H('p', { class: 'muted' }, T('fdw_sysNote')));
        } else k.push(H('p', { class: 'muted' }, i.fixed ? T('fdFlowTrash') : T('fdNotFixed')));
      } else {
        k.push(H('div', { class: 'row' }, H('span', { class: 'muted' }, T('fdDiskType') + ': '), H('b', {}, it.media === 'SSD' ? 'SSD' : it.media === 'HDD' ? 'HDD' : T('fdUnknown'))));
        if (it.media !== 'HDD') k.push(H('div', { class: 'banner' }, T(it.media === 'SSD' ? 'fdSsdWarn' : 'fdUnkWarn')));
      }
    }
    if (it.msg) k.push(H('p', { class: it.ok ? 'ok' : 'wr' }, it.msg));
    return pathCard(it, k);
  });
  const extra = [];
  if (S.mode === 'wipe') extra.push(H('div', { class: 'row', style: 'margin-bottom:10px' }, H('span', { class: 'muted' }, T('fdPasses')), [1, 3].map((n) => H('button', { class: S.passes === n ? '' : 'sec', onclick: () => { S.passes = n; draw(); } }, String(n)))), H('p', { class: 'muted', style: 'font-size:12px' }, T('fdWipeCant')));
  $body.replaceChildren(...cards, ...extra);
  const v = valid(); const perm = S.mode === 'wipe' || v.some(needsPerm);
  const go = H('button', { class: perm ? 'danger' : '', disabled: v.length ? null : 'disabled', onclick: run }, S.mode === 'wipe' ? T('fdWipeBtn') : v.some(needsPerm) ? T('fdKillDelete') : T('fdw_delete'));
  $btns.replaceChildren(go, H('button', { class: 'sec', onclick: closeWin }, T('fdw_cancel')));
}

function progressView() {
  $title.textContent = T(S.mode === 'wipe' ? 'fdw_wiping' : 'fdw_deleting');
  const cards = S.items.filter((i) => i.info && i.info.ok).map((it) => {
    const k = [];
    if (it.ok || it.msg) k.push(H('p', { class: it.ok ? 'ok' : 'wr' }, (it.ok ? '\u2713 ' : '') + it.msg));
    else if (it === S.cur) {
      const ind = it.how === 'trash' && !it.pct;
      k.push(H('div', { class: 'bar' + (ind ? ' ind' : '') }, H('i', { style: 'width:' + Math.round((it.pct || 0) * 100) + '%' })));
      if (it.cnt) k.push(H('div', { class: 'muted' }, T('fdw_nOfN').replace('{a}', it.cnt[0]).replace('{b}', it.cnt[1])));
      if (it.stages) for (const [name, st] of it.stages) k.push(H('div', { class: 'st' }, H('span', { class: 'muted' }, T(name)), H('span', { class: st === 'done' ? 'ok' : 'muted' }, st === 'done' ? '\u2713' : T('fdw_running'))));
    } else k.push(H('p', { class: 'muted' }, T('fdw_waiting')));
    return pathCard(it, k);
  });
  $body.replaceChildren(...cards);
  const running = S.items.some((i) => i === S.cur);
  $btns.replaceChildren(running && S.phase === 'run' && S.mode ? H('button', { class: 'sec', onclick: () => bridge.invoke('fdw:stop') }, T('fdw_stop')) : H('button', { onclick: closeWin }, T('fdw_closeWin')));
}

function resultView() {
  $title.textContent = T('fdw_done');
  $body.replaceChildren(...S.items.filter((i) => i.info && i.info.ok).map((it) => pathCard(it, [H('p', { class: it.ok ? 'ok' : 'wr' }, (it.ok ? '\u2713 ' : '') + (it.msg || ''))])), ...S.items.filter((i) => !(i.info && i.info.ok)).map((it) => pathCard(it, [H('p', { class: 'bd' }, T('fd_' + ((it.info && it.info.reason) || 'protBad')))])));
  $btns.replaceChildren(H('button', { onclick: closeWin }, T('fdw_closeWin')));
}

// The window is as tall as its content (no empty space), up to a limit; longer lists scroll.
let lastFit = 0;
function fit() {
  $body.style.flex = 'none'; // measure the real content height, then give the flex back
  const want = Math.ceil($btns.getBoundingClientRect().bottom + 14);
  $body.style.flex = '';
  if (S.phase === 'run' && want < lastFit) return; // no jumping while it works
  if (Math.abs(want - lastFit) > 2) { lastFit = want; bridge.invoke('fdw:fit', want); }
}
function draw0() {
  if (S.phase === 'look') { $title.textContent = T('fdw_look'); $body.replaceChildren(H('p', { class: 'muted' }, H('span', { class: 'spin' }), ' ', T('analyzing'))); $btns.replaceChildren(H('button', { class: 'sec', onclick: closeWin }, T('fdw_cancel'))); }
  else if (S.phase === 'confirm') confirmView();
  else if (S.phase === 'run') progressView();
  else resultView();
}

function draw() { draw0(); fit(); }
const _pv = progressView; progressView = function () { _pv(); fit(); };

async function run() {
  await bridge.invoke('fdw:started');
  S.phase = 'run';
  const off = bridge.on('fdw:progress', (p) => {
    const it = S.cur; if (!it) return;
    if (p.pct != null) it.pct = p.pct;
    if (p.of != null && p.stage === 'delete') it.cnt = [p.done != null ? p.done : p.files, p.of];
    if (p.files != null && p.of != null) it.cnt = [p.files, p.of];
    if (p.stage === 'close') it.stages = [['fdw_stClose', p.done >= p.of ? 'done' : 'run'], ['fdw_stDelete', 'wait']];
    if (p.stage === 'delete' && it.stages) it.stages = [['fdw_stClose', 'done'], ['fdw_stDelete', p.pct >= 1 ? 'done' : 'run']];
    progressView();
  });
  const todo = valid(); const perm = todo.map(needsPerm); let again = false;
  for (const [n, it] of todo.entries()) {
    S.cur = it; it.pct = 0; it.cnt = null; it.msg = null; it.stages = null; it.how = null;
    let r;
    if (S.mode === 'wipe') { it.stages = [['fdw_stDelete', 'run']]; progressView(); r = await bridge.invoke('fdw:wipe', it.path, S.passes); }
    else if (perm[n]) { it.stages = (it.info.lockers || []).length ? [['fdw_stClose', 'run'], ['fdw_stDelete', 'wait']] : [['fdw_stDelete', 'run']]; progressView(); r = await bridge.invoke('fdw:kill', it.path); }
    else { it.how = 'trash'; it.stages = [['fdw_stTrash', 'run']]; progressView(); r = await bridge.invoke('fdw:trash', it.path); }
    if (r && r.ok) { it.ok = true; it.msg = S.mode === 'wipe' ? T('fdWiped').replace('{n}', r.files) : r.how === 'reboot' ? T('fdReboot') : r.how === 'trash' ? T('fdTrashed') : T('fdDeleted'); }
    else if (r && r.reason === 'locked') { it.msg = T('fd_locked'); again = true; }
    else if (r && r.reason === 'stopped') it.msg = S.mode === 'wipe' ? T('fdWipeStopped') : T('fd_stopped');
    else if (r && r.reason === 'partial') it.msg = T('fd_partial').replace('{n}', r.failedCount || (r.failed || []).length);
    else it.msg = T('fd_' + ((r && r.reason) || 'stuck'));
    S.cur = null; progressView();
    if (r && r.reason === 'stopped') break;
  }
  off(); S.cur = null;
  if (again) { for (const it of S.items) if (!it.ok && it.msg === T('fd_locked')) await look(it); S.phase = 'confirm'; draw(); return; }
  S.phase = 'result'; draw();
}

bridge.on('fdw:add', (list) => { if (S.mode === 'scan') return; const add = (list || []).filter((x) => !S.items.find((i) => i.path === x.path)).map((x) => mk(x.path)); if (!add.length || S.phase === 'run' || S.phase === 'result') return; S.items.push(...add); lookAll(add); if (S.phase === 'confirm') { S.phase = 'look'; draw(); } });
// ---- "Scan for viruses" mode: our own local checks. It never deletes; the user may quarantine what is listed (restorable from the Quick virus scan page). ----
const vsReason = (f) => { let t = T('vs_r_' + f.id + (f.p && f.p.k ? '_' + f.p.k : '')); for (const [k, v] of Object.entries(f.p || {})) t = t.replace('{' + k + '}', String(v)); return t; };
const vsName = (p) => String(p).split(/[\\/]/).pop();
const VS = { sel: new Set(), res: null, done: null };
function vsProgress(st, paths) {
  $title.textContent = T('vs_title');
  $body.replaceChildren(...paths.map((p) => pathCard({ path: p }, [])), H('div', { class: 'fdc' }, H('div', { class: 'bar' + (st.total ? '' : ' ind') }, H('i', { style: 'width:' + (st.total ? Math.round(100 * st.done / st.total) : 0) + '%' })),
    H('div', { class: 'muted' }, st.total ? T('vs_nOfN').replace('{a}', st.done).replace('{b}', st.total) : T('vs_preparing')), H('p', { class: 'muted', style: 'font-size:12px' }, T('vs_local'))));
  $btns.replaceChildren(H('button', { class: 'sec', onclick: () => bridge.invoke('fdw:stop') }, T('fdw_stop')));
  fit();
}
function vsResult() {
  const r = VS.res; const found = r.found;
  $title.textContent = found.length ? T('vs_foundN').replace('{n}', found.length) : T('vs_none');
  const lim = [H('p', { style: 'margin:0 0 6px' }, T('vs_checked').replace('{n}', r.checked)), H('p', { class: 'muted', style: 'margin:0 0 6px' }, T('vs_ranLine') + ' ' + r.ran.map((k) => T('vs_chk_' + k)).join(lang === 'ar' ? '\u060C ' : ', ')),
    r.notRun.length ? H('p', { class: 'wr', style: 'margin:0 0 6px' }, T('vs_notRun') + ' ' + r.notRun.map((k) => T('vs_chk_' + k)).join(lang === 'ar' ? '\u060C ' : ', ')) : null,
    H('p', { class: 'muted', style: 'margin:0 0 6px' }, T('vs_noDb')),
    r.more ? H('p', { class: 'wr', style: 'margin:0 0 6px' }, T('vs_more')) : null, r.unreadable ? H('p', { class: 'muted', style: 'margin:0 0 6px' }, T('vs_unreadable').replace('{n}', r.unreadable)) : null,
    H('p', { class: 'muted', style: 'margin:0' }, found.length ? T('vs_notVerdict') : T('vs_noneNote'))];
  const items = found.map((f) => H('div', { class: 'fdc' },
    H('div', { class: 'row', style: 'justify-content:space-between;align-items:center' }, H('label', { class: 'row', style: 'gap:8px;margin:0' }, H('input', { type: 'checkbox', checked: VS.sel.has(f.path) ? 'checked' : null, onchange: (e) => { if (e.target.checked) VS.sel.add(f.path); else VS.sel.delete(f.path); } }), H('b', {}, vsName(f.path))), H('span', { class: 'vtag v-' + f.level }, T('vs_lv_' + f.level))),
    H('bdi', { class: 'fp', style: 'font-weight:400;font-size:12px;color:var(--mu)' }, f.path),
    ...f.flags.map((x) => H('div', { class: 'muted', style: 'font-size:12.5px' }, '\u2022 ' + vsReason(x))),
    H('div', { class: 'row', style: 'margin-top:6px' }, H('button', { class: 'sec', style: 'padding:4px 12px;font-size:12px', onclick: () => bridge.invoke('fdw:reveal', f.path) }, T('vs_reveal')))));
  const msgs = VS.done ? [H('p', { class: VS.done.bad ? 'wr' : 'ok' }, VS.done.text)] : [];
  $body.replaceChildren(...(found.length ? [H('p', { class: 'muted', style: 'margin:0 0 8px' }, T('vs_intro'))] : []), ...items, ...msgs, H('div', { class: 'fdc' }, ...lim.filter(Boolean)));
  $btns.replaceChildren(...(found.length ? [H('button', { onclick: vsQuarantine }, T('vs_quar'))] : []), H('button', { class: found.length ? 'sec' : '', onclick: closeWin }, T('fdw_closeWin')));
  fit();
}
async function vsQuarantine() {
  const paths = [...VS.sel]; if (!paths.length) { VS.done = { text: T('vs_pickFirst'), bad: true }; return vsResult(); }
  const out = await bridge.invoke('fdw:quarantine', paths); const ok = (out || []).filter((x) => x.ok).map((x) => x.path), bad = (out || []).length - ok.length;
  VS.res.found = VS.res.found.filter((f) => !ok.includes(f.path)); ok.forEach((p) => VS.sel.delete(p));
  VS.done = { text: T('vs_quarDone').replace('{n}', ok.length) + (bad ? ' ' + T('vs_quarBad').replace('{n}', bad) : ''), bad: !!bad }; vsResult();
}
async function scanMode() {
  S.phase = 'run'; const paths0 = (await bridge.invoke('fdw:init')).items || []; vsProgress({ done: 0, total: 0 }, paths0);
  await new Promise((r) => setTimeout(r, 900)); // right-click on several items starts several launches: let them join this window first
  const init = await bridge.invoke('fdw:init'); const paths = init.items || paths0; const st = { done: 0, total: 0 };
  const off = bridge.on('fdw:progress', (p) => { if (p.total) { st.done = p.done; st.total = p.total; } vsProgress(st, paths); });
  vsProgress(st, paths);
  const r = await bridge.invoke('fdw:scan'); off();
  if (!r || !r.ok) { $title.textContent = T(r && r.reason === 'stopped' ? 'vs_stopped' : 'vs_failed'); $body.replaceChildren(...paths.map((p) => pathCard({ path: p }, []))); $btns.replaceChildren(H('button', { onclick: closeWin }, T('fdw_closeWin'))); fit(); return; }
  VS.res = r; for (const f of r.found) if (f.level === 'strong') VS.sel.add(f.path);
  S.phase = 'result'; vsResult();
}

(async () => {
  draw();
  const init = await bridge.invoke('fdw:init');
  if (init.mode === 'scan') { S.mode = 'scan'; return scanMode(); }
  S.mode = init.mode === 'wipe' ? 'wipe' : 'force';
  S.items = (init.items || []).map(mk); await lookAll(S.items);
})();
