'use strict';
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const { createWipeController } = require('../lib/wipe-status');
const win = require('../lib/win');
const tools = require('../lib/tools');
async function test() {
  const children = [], updates = [];
  const controller = createWipeController(() => {
    const child = new EventEmitter(); child.signals = 0; child.accept = true;
    child.kill = () => { child.signals++; return child.accept; }; children.push(child);
    return child;
  });
  const begin = () => controller.start('fixture-only', s => updates.push(s));
  const first = begin(); assert.ok(first.ok); assert.equal(first.state.phase, 'starting');
  assert.equal(controller.stop(first.state.id).reason, 'starting');
  children[0].emit('spawn');
  assert.equal(controller.stop(first.state.id + 1).reason, 'stale');
  assert.equal(children[0].signals, 0);
  children[0].accept = false;
  assert.equal(controller.stop(first.state.id).ok, false);
  assert.equal(controller.state().outcome, 'stopFailed'); assert.equal(begin().reason, 'busy');
  children[0].accept = true;
  assert.equal(controller.stop(first.state.id).state.phase, 'stopping');
  children[0].emit('error', Error('injected signal denial'));
  assert.equal(controller.state().phase, 'running'); assert.equal(controller.state().outcome, 'stopFailed');
  assert.equal(controller.stop(first.state.id).state.phase, 'stopping');
  assert.equal(begin().reason, 'busy');
  children[0].emit('exit', null, 'SIGTERM');
  assert.equal(begin().reason, 'busy'); assert.equal(children.length, 1);
  children[0].emit('close', null, 'SIGTERM');
  assert.equal(controller.state().outcome, 'cancelled');
  assert.equal(controller.state().phase, 'idle');
  const second = begin(); children[1].emit('spawn');
  assert.notEqual(second.state.id, first.state.id);
  assert.equal(controller.stop(first.state.id).reason, 'stale');
  children[0].emit('close', 0, null);
  children[0].emit('error', Error('late old event'));
  assert.equal(controller.state().id, second.state.id);
  assert.equal(begin().reason, 'busy');
  children[1].emit('close', null, 'SIGTERM');
  assert.equal(controller.state().outcome, 'interrupted');
  begin(); children[2].emit('error', Error('spawn fixture failed')); children[2].emit('close', -1, null);
  assert.equal(controller.state().outcome, 'failed');
  const last = begin(); children[3].emit('spawn'); controller.stop(last.state.id); children[3].emit('close', 0, null);
  assert.equal(controller.state().outcome, 'completed'); // Already finished cleanly when the stop raced it.
  assert.ok(updates.every((x,i) => i === 0 || updates[i-1].sequence < x.sequence));
  const saved = win.psJson;
  try {
    win.psJson = async () => null;
    assert.equal((await tools.badHealth('C:')).ok,false);
    win.psJson = async () => ({Health:'', Op:'', Scan:'ERR:fixture access denied'});
    let h = await tools.badHealth('C:'); assert.ok(h.ok && h.status==='unknown' && !h.warn && h.scan===null);
    win.psJson = async () => ({Health:'Healthy', Op:'OK', Scan:'ERR:fixture access denied'});
    h = await tools.badHealth('C:'); assert.ok(h.status==='unknown' && h.health==='' && h.scanNote.includes('access denied'));
    win.psJson = async () => ({Health:'Unhealthy', Op:'OK', Scan:'ERR:fixture access denied'});
    h = await tools.badHealth('C:'); assert.ok(h.status==='warning' && h.warn);
    win.psJson = async () => ({Health:'Healthy', Op:'OK', Scan:'ErrorsFound'});
    h = await tools.badHealth('C:'); assert.ok(h.status==='warning' && h.health==='');
    win.psJson = async () => ({Health:'Healthy', Op:'OK', Scan:'NoErrorsFound'});
    h = await tools.badHealth('C:'); assert.ok(h.status==='good' && h.health==='Healthy' && h.scan==='clean');
  } finally { win.psJson = saved; }
  console.log('ok  wipe stop/close/owner and disk check unavailable vs. warned vs. verified fixtures, no child spawned');
}
module.exports = test;
if (require.main === module) test().catch(e=>{ console.error(e);process.exitCode=1; });
