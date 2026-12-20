'use strict';
// Only tracks an existing child process. This module has no dependency on any disk command.
function createWipeController(makeChild) {
  let active = null, next = 0, sequence = 0, outcome = null;
  function state() { return { sequence, id: active?.id ?? null, phase: active?.phase || 'idle', outcome }; }
  function publish(op) {
    sequence++;
    if (typeof op.notify === 'function') op.notify(state());
  }
  const respond = (ok, reason) => ({ ok, reason, state: state() });
  function start(target, notify) {
    if (active) return respond(false, 'busy');
    const op = { id: ++next, phase: 'starting', requested: false, notify };
    active = op; outcome = null;
    try { op.child = makeChild(target); } catch (_) {
      active = null; outcome = 'failed'; publish(op); return respond(false, 'failed');
    }
    op.child.once('spawn', () => {
      if (active !== op || op.phase !== 'starting') return;
      op.phase = 'running'; publish(op);
    });
    // Node emits errors for failures to signal as well as failures to spawn. Neither releases ownership.
    op.child.on('error', () => {
      if (active !== op) return;
      if (op.phase === 'stopping') {
        op.requested = false; op.phase = 'running'; outcome = 'stopFailed'; publish(op);
      } else if (op.phase === 'starting') op.spawnFailed = true;
    });
    op.child.once('close', (code, signal) => {
      if (active !== op) return;
      outcome = !op.spawnFailed && code === 0 && !signal ? 'completed' : op.requested ? 'cancelled' : signal ? 'interrupted' : 'failed';
      active = null;
      publish(op);
    });
    publish(op);
    return respond(true);
  }
  function stop(id) {
    const op = active;
    if (!op || op.id !== id) return respond(false, 'stale');
    if (op.phase === 'stopping') return respond(true);
    if (op.phase !== 'running') return respond(false, 'starting');
    op.requested = true; op.phase = 'stopping'; outcome = null;
    let sent = false;
    try { sent = op.child.kill() === true; } catch (_) {}
    if (active !== op) return respond(true);
    if (!sent && op.phase === 'stopping') {
      op.requested = false; op.phase = 'running'; outcome = 'stopFailed';
    }
    publish(op);
    return respond(sent && op.phase === 'stopping', outcome || undefined);
  }
  return { start, stop, state };
}
module.exports = { createWipeController };
