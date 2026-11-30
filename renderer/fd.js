'use strict';
// Small window opened by the right-click entries (force delete, secure wipe). Steps: look, confirm (with the programs holding the item), progress, result.
// The window stays open until the user presses Close.
const q = new URLSearchParams(location.search);
const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
const T = (k) => (I18N[lang][k] != null ? I18N[lang][k] : (I18N.en[k] != null ? I18N.en[k] : k));
document.documentElement.lang = lang; document.documentElement.dir = I18N[lang].dir || (lang === 'ar' ? 'rtl' : 'ltr');
if (q.get('theme') === 'light') document.body.classList.add('light');
const bridge = window.api;
const H = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === 'onclick') e.onclick = v; else if (v != null && v !== false) e.setAttribute(k, v); } for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };
const fmtSize = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const $title = document.getElementById('fdTitle'), $body = document.getElementById('fdBody'), $btns = document.getElementById('fdBtns');
const S = { mode: q.get('mode') === 'wipe' ? 'wipe' : 'force', items: [], phase: 'look', passes: 1, cur: null };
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

bridge.on('fdw:add', (list) => { const add = (list || []).filter((x) => !S.items.find((i) => i.path === x.path)).map((x) => mk(x.path)); if (!add.length || S.phase === 'run' || S.phase === 'result') return; S.items.push(...add); lookAll(add); if (S.phase === 'confirm') { S.phase = 'look'; draw(); } });
(async () => {
  draw();
  const init = await bridge.invoke('fdw:init'); S.mode = init.mode === 'wipe' ? 'wipe' : 'force';
  S.items = (init.items || []).map(mk); await lookAll(S.items);
})();
