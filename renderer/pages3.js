'use strict';
// Pages added in 0.3.0: quick virus and autorun scan, force delete / secure wipe.

// ---------- Quick virus and autorun scan ----------
async function guardPage(m) {
  head(m, 'guard');
  const prog = h('div', {}), out = h('div', {}), qbox = h('div', {});
  let running = false; const sel = {};
  const catTag = (c) => h('span', { class: 'tag ' + (c === 'threat' ? 'admin' : 'review') }, T('g_cat_' + c));
  function show(r) {
    if (!r || !r.ok) { out.replaceChildren(h('p', { class: r && r.error === 'stopped' ? 'muted' : 'bd' }, r && r.error === 'stopped' ? T('gStopped') : r && r.error === 'Windows only' ? T('ndWinOnly') : T('gFail'))); return; }
    const n = r.notes || {}; const kids = [];
    kids.push(h('p', { class: n.defender === 'on' ? 'ok' : 'wr' }, T('g_def_' + (n.defender || 'off'))));
    if (!r.items.length) kids.push(h('p', { class: 'ok' }, '\u2713 ' + T('gNone')));
    else {
      r.items.forEach((i) => { sel[i.id] = !!i.pre; });
      const upd = () => { btn.textContent = T('gQuar') + ' (' + Object.values(sel).filter(Boolean).length + ')'; };
      const btn = h('button', { onclick: async () => {
        const ids = Object.keys(sel).filter((k) => sel[k]); if (!ids.length) return;
        if (!(await confirmBox(T('gQuarConfirm').replace('{n}', ids.length)))) return;
        const res = await call('guard:quarantine', ids); const okN = (res || []).filter((x) => x.ok).length, adm = (res || []).some((x) => x.reason === 'admin');
        toast(okN + ' / ' + ids.length + ' ' + T('gQuarDone') + (adm ? ' - ' + T('needsAdmin') : ''), 8000);
        (res || []).filter((x) => x.ok).forEach((x) => { const e = out.querySelector('[data-id="' + x.id + '"]'); if (e) e.remove(); }); loadQ();
      } }, T('gQuar'));
      kids.push(h('h3', { style: 'margin-top:10px' }, T('gResults')), h('div', { class: 'list' }, r.items.map((i) => h('div', { class: 'item', 'data-id': i.id },
        h('input', { type: 'checkbox', checked: !!i.pre, onchange: (e) => { sel[i.id] = e.target.checked; upd(); } }),
        h('div', { class: 't' }, h('b', {}, i.label || i.file), h('span', { style: 'direction:ltr;unicode-bidi:isolate;word-break:break-all' }, i.file || '')), catTag(i.cat)))), h('div', { class: 'row' }, btn), h('p', { class: 'muted', style: 'font-size:12px' }, T('gQuarNote')));
      upd();
    }
    kids.push(h('p', { class: 'muted', style: 'font-size:12px' }, T('gLimits')));
    out.replaceChildren(...kids);
  }
  async function loadQ() {
    const l = (await call('guard:qlist')) || [];
    qbox.replaceChildren(h('h3', { style: 'margin-top:18px' }, T('gQuarTitle')), ...(l.length ? [h('div', { class: 'list' }, l.map((e) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, e.label || e.file), h('span', { style: 'direction:ltr;unicode-bidi:isolate;word-break:break-all' }, e.file || '')),
      h('button', { class: 'sec', onclick: async () => { const r = await call('guard:restore', e.id); toast(r && r.ok ? T('gRestored') : T('gRestoreFail')); loadQ(); } }, T('gRestore')),
      h('button', { class: 'sec', onclick: async () => { if (!(await confirmBox(T('gDelConfirm')))) return; await call('guard:qdelete', e.id); loadQ(); } }, T('gDelete')))))] : [h('p', { class: 'muted' }, T('gQuarEmpty'))]));
  }
  const steps = ['defender', 'autorun'];
  const go = h('button', { onclick: async () => {
    if (running) { await call('guard:stop'); return; }
    running = true; go.textContent = T('ndStop'); go.className = 'sec'; out.replaceChildren();
    const bar = h('div', { class: 'bar' }, h('i', { style: 'width:0%' })); const lines = {};
    prog.replaceChildren(...steps.map((k) => (lines[k] = h('div', { class: 'factor' }, h('span', { class: 'muted' }, T('gS_' + k)), h('span', { class: 'muted' }, '\u2014')))), bar);
    const off = window.api.on('guard:progress', (p) => { if (p.pct != null) bar.firstChild.style.width = Math.round(p.pct * 100) + '%'; const el = lines[p.step]; if (!el) return; el.lastChild.textContent = p.state === 'done' ? '\u2713' : T('ndRunning'); el.lastChild.className = p.state === 'done' ? 'ok' : 'muted'; });
    const r = await call('guard:scan'); off(); running = false; go.textContent = T('gStart'); go.className = ''; prog.replaceChildren(); show(r);
  } }, T('gStart'));
  m.append(h('div', { class: 'card' }, h('h3', {}, T('gTitle')), h('p', { class: 'muted' }, T('gNote')), h('div', { class: 'row' }, go), prog, out), qbox);
  loadQ();
}

// ---------- Force delete and secure wipe (also opened from the right-click menu) ----------
async function forcedelPage(m) {
  head(m, 'forcedel');
  state.fd = state.fd || { items: [], mode: 'force' };
  const fd = state.fd;
  const pend = (await call('fd:pending')) || [];
  for (const p of pend) if (p && p.path && !fd.items.find((x) => x.path === p.path && x.mode === p.mode)) fd.items.push({ path: p.path, mode: p.mode, info: null, msg: null, passes: 1, media: null, busy: false, pct: null, done: false });
  const list = h('div', {});
  const ctxRow = h('div', { class: 'card' });
  async function drawCtx() {
    const on = (await call('fd:ctxGet')) === true;
    ctxRow.replaceChildren(h('h3', {}, T('fdCtxTitle')), h('p', { class: 'muted' }, T('fdCtxNote')),
      h('div', { class: 'row' }, h('span', { class: on ? 'ok' : 'muted' }, on ? '\u2713 ' + T('fdCtxOn') : T('fdCtxOff')),
        h('button', { class: 'sec', onclick: async () => { const r = await call('fd:ctxSet', !on); toast(r === true || on ? T('ok') : T('needsAdmin')); drawCtx(); } }, on ? T('fdCtxRemove') : T('fdCtxAdd'))));
  }
  const modeSel = h('div', { class: 'row' }, ['force', 'wipe'].map((k) => h('button', { class: fd.mode === k ? '' : 'sec', onclick: () => { fd.mode = k; go('forcedel'); } }, T('fdMode_' + k))),
    h('button', { class: 'sec', onclick: async () => addPaths(await call('fd:pick', 'file')) }, T('fdPickFile')), h('button', { class: 'sec', onclick: async () => addPaths(await call('fd:pick', 'dir')) }, T('fdPickDir')));
  function addPaths(ps) { for (const p of ps || []) if (!fd.items.find((x) => x.path === p && x.mode === fd.mode)) fd.items.push({ path: p, mode: fd.mode, info: null, msg: null, passes: 1, media: null, busy: false, pct: null, done: false }); draw(); }
  const why = (r) => T('fd_' + r);
  async function look(it) {
    it.info = await call('fd:inspect', it.path);
    if (it.mode === 'wipe' && it.info && it.info.ok) it.media = await call('fd:media', it.path);
    draw();
  }
  function card(it) {
    const i = it.info; const kids = [h('div', { class: 'row' }, h('b', { style: 'direction:ltr;unicode-bidi:isolate;word-break:break-all' }, it.path), h('span', { class: 'tag ' + (it.mode === 'wipe' ? 'admin' : 'review') }, T('fdMode_' + it.mode)))];
    if (!i) kids.push(h('p', { class: 'muted' }, h('span', { class: 'spin' }), ' ', T('analyzing')));
    else if (!i.ok) kids.push(h('p', { class: 'bd' }, why(i.reason)));
    else {
      kids.push(h('p', { class: 'muted' }, i.isDir ? T('fdFolder').replace('{n}', i.files) + (i.more ? '+' : '') : T('fdFile') + (i.size != null ? ' (' + fmt(i.size) + ')' : '')));
      if (it.mode === 'force') {
        if (i.lockers && i.lockers.length) kids.push(h('p', { class: 'wr' }, T('fdLocked')), h('div', { class: 'list' }, i.lockers.map((l) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, l.name || '?'), h('span', {}, 'PID ' + l.pid))))));
        else kids.push(h('p', { class: 'muted' }, i.fixed ? T('fdFlowTrash') : T('fdNotFixed')));
        const perm = (i.lockers && i.lockers.length) || !i.fixed;
        kids.push(h('div', { class: 'row' }, h('button', { class: perm ? 'danger' : '', disabled: it.busy, onclick: async () => {
          if (perm) { if (!(await confirmBox(T('fdPermConfirm'), (i.lockers || []).map((l) => l.name)))) return; }
          it.busy = true; draw();
          let r = perm ? await call('fd:kill', it.path) : await call('fd:trash', it.path);
          it.busy = false;
          if (r && r.ok) { it.done = true; it.msg = r.how === 'reboot' ? T('fdReboot') : r.how === 'trash' ? T('fdTrashed') : T('fdDeleted'); }
          else if (r && r.reason === 'locked') { it.msg = T('fd_locked'); await look(it); return; }
          else it.msg = why((r && r.reason) || 'stuck');
          draw();
        } }, perm ? T('fdKillDelete') : T('fdToTrash'))));
      } else {
        const ssd = it.media !== 'HDD';
        kids.push(h('p', { class: 'muted' }, T('fdWipeNote')), h('div', { class: 'row' }, h('span', { class: 'muted' }, T('fdDiskType') + ': '), h('b', {}, it.media === 'SSD' ? 'SSD' : it.media === 'HDD' ? 'HDD' : T('fdUnknown'))),
          ssd ? h('div', { class: 'banner' }, T(it.media === 'SSD' ? 'fdSsdWarn' : 'fdUnkWarn')) : null,
          h('div', { class: 'row' }, h('span', { class: 'muted' }, T('fdPasses')), [1, 3].map((n) => h('button', { class: it.passes === n ? '' : 'sec', disabled: it.busy, onclick: () => { it.passes = n; draw(); } }, String(n)))),
          h('p', { class: 'muted', style: 'font-size:12px' }, T('fdWipeCant')));
        if (it.busy) kids.push(h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.round((it.pct || 0) * 100) + '%' })), h('div', { class: 'row' }, h('button', { class: 'sec', onclick: () => call('fd:wipeStop') }, T('ndStop'))));
        else kids.push(h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
          if (!(await confirmBox(T('fdWipeConfirm')))) return;
          it.busy = true; it.pct = 0; draw();
          const off = window.api.on('fd:progress', (p) => { it.pct = p.pct; const b = list.querySelector('[data-p="' + it.path.replace(/"/g, '') + '"] .bar i'); if (b) b.style.width = Math.round(p.pct * 100) + '%'; });
          const r = await call('fd:wipe', it.path, it.passes); off(); it.busy = false;
          if (r && r.ok) { it.done = true; it.msg = T('fdWiped').replace('{n}', r.files); }
          else if (r && r.reason === 'stopped') it.msg = T('fdWipeStopped');
          else if (r && r.reason === 'partial') it.msg = T('fd_partial').replace('{n}', r.failedCount || (r.failed || []).length);
          else it.msg = why((r && r.reason) || 'stuck');
          draw();
        } }, T('fdWipeBtn'))));
      }
    }
    if (it.msg) kids.push(h('p', { class: it.done ? 'ok' : 'wr' }, (it.done ? '\u2713 ' : '') + it.msg));
    kids.push(h('div', { class: 'row' }, h('button', { class: 'sec', disabled: it.busy, onclick: () => { fd.items = fd.items.filter((x) => x !== it); draw(); } }, T('fdRemove'))));
    return h('div', { class: 'card', 'data-p': it.path.replace(/"/g, ''), style: 'margin-bottom:12px' }, ...kids.filter(Boolean));
  }
  function draw() {
    list.replaceChildren(...(fd.items.length ? fd.items.map(card) : [h('p', { class: 'muted' }, T('fdEmpty'))]));
    fd.items.forEach((x) => { if (!x.info && !x._looking) { x._looking = true; look(x).then(() => { x._looking = false; }); } });
  }
  m.append(ctxRow, modeSel, list); drawCtx(); draw();
}
