'use strict';
// Shared Force Delete state. Reading never commits and failures never become destructive options.
function forceControls(H, T, it, io, redraw) {
  const i = it.info;
  if (it.busy) return [H('p', { class: 'muted' }, T(it.busy === 'closeRetry' ? 'fdWaitingClose' : 'fdw_running'))];
  const btn = (text, f, cls) => H('button', { class: cls || '', onclick: f }, T(text));
  const go = async (action, ...params) => {
    if (it.busy) return;
    it.busy = action; it.confirmPermanent = false; redraw();
    try {
      if (action === 'inspect') { it.info = await io(action, it.path); it.outcome = null; }
      else it.outcome = await io(action, it.path, ...params);
    } catch (_) { it.outcome = { ok: false, reason: 'unconfirmed' }; }
    finally { it.busy = false; redraw(); }
  };
  if (it.outcome) {
    const r = it.outcome;
    if (r.ok) return [H('p', { class: 'ok' }, T(r.how === 'trash' ? 'fdTrashed' : 'fdDeleted'))];
    const msg = r.reason === 'locked' ? (r.lockers?.length ? 'fdConfirmedUse' : 'fdUnnamedUse') : ('fd_' + (r.reason || 'unconfirmed'));
    const lock = r.reason === 'locked' && r.lockers?.length === 1 ? r.lockers[0] : null;
    return [H('p', { class: 'wr' }, T(msg)), ...(r.reason === 'locked' ? (r.lockers || []).map(l => H('p', { class: 'muted' }, l.name)) : []),
      lock ? H('p', { class: 'muted' }, T('fdGraceNote')) : H('p', { class: 'muted' }, T('fdReadOnly')),
      H('div', { class: 'row' }, lock ? btn('fdCloseRetry', () => go('closeRetry', `${lock.pid}:${lock.started}`)) : null,
        btn('fdCheckAgain', () => go('inspect'), lock ? 'sec' : ''))];
  }
  if (!i || !i.ok) return [H('p', { class: 'wr' }, T('fd_' + (i?.reason || 'unconfirmed'))), btn('fdCheckAgain', () => go('inspect'), 'sec')];
  if (it.confirmPermanent) return [H('p', { class: 'wr' }, T('fdSeparateConfirm')), H('p', { class: 'muted' }, T('fdSeparateNote')),
    H('div', { class: 'row' }, btn('fdw_cancel', () => { it.confirmPermanent = false; redraw(); }), btn('fdPermanentCommit', () => go('permanent'), 'danger'))];
  return [H('p', { class: 'muted' }, T('fdRecycleOnly')), H('div', { class: 'row' }, btn('fdToTrash', () => go('trash')),
    btn('fdPermanentOptions', () => { it.confirmPermanent = true; redraw(); }, 'sec'))];
}
