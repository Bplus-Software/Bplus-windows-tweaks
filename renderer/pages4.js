'use strict';
// Page added in 0.3.4: common Windows problems. Each row: Check (reads only) -> result -> Fix (only when the user presses it).
async function problemsPage(m) {
  m.append(h('h1', {}, T('pb_title')), h('p', { class: 'sub' }, T('pb_sub')));
  const list = await call('pb:list'); if (!Array.isArray(list)) { m.append(h('p', { class: 'bd' }, T('failed'))); return; }
  const admin = !!(state.sys && state.sys.admin); const ctl = {};
  const fact = (f) => T('pb_f_' + f.k).replace('{n}', f.p && f.p.n != null ? f.p.n : '');
  function row(p) {
    const box = h('div', { class: 'pb-it' }); const out = h('div', { class: 'n' }); const btns = h('div', { class: 'row', style: 'gap:8px;flex:none' });
    let busy = false;
    const head = () => h('b', {}, T('pb_t_' + p.id), h('span', { class: 'pb-tag' + (p.adv ? ' adv' : '') }, T(p.adv ? 'pb_adv' : 'pb_basic')));
    const idle = () => { out.replaceChildren(head(), h('span', {}, T('pb_d_' + p.id)), p.admin && !admin ? h('span', { class: 'wr' }, T('pb_needAdmin')) : null); btns.replaceChildren(h('button', { class: 'sec', onclick: check }, T('pb_check'))); };
    async function check() {
      if (busy) return; busy = true; out.replaceChildren(head(), h('span', {}, h('span', { class: 'spin' }), ' ' + T('pb_checking'))); btns.replaceChildren();
      const r = await call('pb:check', p.id); busy = false; shown(r);
    }
    function shown(r, extra) {
      const facts = (r.facts || []).map((f) => h('span', {}, '\u2022 ' + fact(f)));
      const state2 = r.error || r.unknown ? 'unknown' : r.found ? 'found' : 'ok';
      out.replaceChildren(head(), state2 === 'found' ? h('span', { class: 'wr' }, T('pb_found')) : state2 === 'ok' ? h('span', { class: 'ok' }, '\u2713 ' + T('pb_ok')) : h('span', { class: 'muted' }, T('pb_unknown')), ...facts, r.note ? h('span', {}, T('pb_n_' + r.note)) : null, extra || null);
      btns.replaceChildren(r.found ? h('button', { onclick: () => fix(r) }, T('pb_fix')) : null, h('button', { class: 'sec', onclick: check }, T('pb_again')));
    }
    async function fix(r) {
      if (p.admin && !admin) { out.replaceChildren(head(), h('span', { class: 'wr' }, T('pb_needAdmin')), h('div', { class: 'row' }, h('button', { onclick: () => call('sys:relaunchAdmin') }, T('restartAdmin')))); btns.replaceChildren(h('button', { class: 'sec', onclick: idle }, T('lo_close'))); return; }
      if (!(await confirmBox(T('pb_c_' + p.id) + (p.id === 'print' ? '\n\n' + T('pb_c_print2') : '') + (p.adv ? '\n\n' + T('pb_advConfirm') : ''), [], T('pb_fix')))) return;
      busy = true; btns.replaceChildren(); const live = h('span', { class: 'muted', style: 'direction:ltr;unicode-bidi:isolate;font-size:12px' }, '');
      out.replaceChildren(head(), h('span', {}, h('span', { class: 'spin' }), ' ' + T(p.long ? 'pb_fixingLong' : 'pb_fixing')), live);
      const off = window.api.on('pb:progress', (e) => { if (e.id === p.id) live.textContent = String(e.line || '').slice(0, 120); });
      const x = await call('pb:fix', p.id); off(); busy = false;
      if (x.needsAdmin) { out.replaceChildren(head(), h('span', { class: 'wr' }, T('pb_needAdmin'))); btns.replaceChildren(h('button', { onclick: () => call('sys:relaunchAdmin') }, T('restartAdmin'))); return; }
      const failureLabels = new Set(['svcStop', 'svcStart', 'svcAuto', 'flushDns', 'registerDns', 'winsock', 'ipReset', 'pdfOff', 'pdfOn']);
      const steps = (x.steps || []).map((s) => {
        const key = (!s.ok && failureLabels.has(s.k) ? 'pb_b_' : 'pb_s_') + s.k;
        const text = T(key).replace(/\{(n|t|bak|bad)\}/g, (_, k) => k === 't' && ['auto', 'demand', 'delayed-auto', 'disabled'].includes(s.p?.t) ? T('pb_type_' + s.p.t) : s.p?.[k] ?? '');
        return h('span', { class: s.info ? 'muted' : s.ok ? 'ok' : 'wr' }, (s.info ? '\u2022 ' : s.ok ? '\u2713 ' : '\u2717 ') + text, s.detail ? h('bdi', {}, ' (' + s.detail + ')') : null);
      });
      const plist = (title, a) => a == null ? null : h('div', { class: 'muted', style: 'font-size:12px' }, h('b', {}, title + ': '), a.length ? a.map(x => h('bdi', { class: 'printer-item' }, [x.name, x.driver, x.port].filter(Boolean).join(' | '))) : T('pb_pr_none'));
      const prs = x.printers ? [plist(T('pb_pr_before'), x.printers.before), plist(T('pb_pr_after'), x.printers.after)] : [];
      const tail = [...prs, x.error === 'restorePointRequired' ? h('span', { class: 'wr' }, T('pb_rpRequired')) : null, x.restorePoint ? h('span', { class: 'muted' }, T('pb_rp')) : null, x.after === 'reboot' ? h('span', { class: 'wr' }, T('pb_reboot')) : null, h('span', { class: 'muted' }, x.ok ? T('pb_tryNow') : T('pb_stillBad'))];
      const headline = x.pending ? 'pb_pending' : x.noChange === 'pdf' ? 'pb_pdfNoChange' : x.noChange ? 'pb_noChange' : x.ok ? 'pb_doneTry' : 'pb_notDone';
      out.replaceChildren(head(), h('span', { class: (x.noChange ? 'muted' : x.ok ? 'ok' : 'wr') + ' pb-res', role: 'status' }, T(headline)), ...steps, ...tail);
      btns.replaceChildren(h('button', { class: 'sec', onclick: check }, T('pb_again')));
    }
    ctl[p.id] = { check, busy: () => busy };
    idle(); box.append(out, btns); return box;
  }
  const basic = list.filter((x) => !x.adv), adv = list.filter((x) => x.adv); let advOpen = false;
  const advBox = h('div', { hidden: true }, h('p', { class: 'wr', style: 'font-size:12.5px' }, T('pb_advWarn')), ...adv.map(row));
  const advBtn = h('button', { class: 'sec', onclick: () => { advOpen = !advOpen; advBox.hidden = !advOpen; advBtn.textContent = (advOpen ? '\u25BE ' : '\u25B8 ') + T('pb_advTitle'); } }, '\u25B8 ' + T('pb_advTitle'));
  const checkAll = h('button', { onclick: async () => { checkAll.disabled = true; for (const p of basic) await ctl[p.id].check(); checkAll.disabled = false; } }, T('pb_checkAll'));
  m.append(h('div', { class: 'card' }, h('div', { class: 'row' }, checkAll), ...basic.map(row), h('div', { style: 'margin-top:12px' }, advBtn), advBox), h('p', { class: 'muted', style: 'font-size:12px;margin-top:10px' }, T('pb_honest')));
}
