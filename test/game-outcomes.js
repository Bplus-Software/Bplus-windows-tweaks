'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {createGame} = require('../lib/game');
const opt = require('../lib/optimize');
const win = require('../lib/win');
const original = '22b62234-1234-4321-1100-123456789012';
const other = '11111111-2222-3333-4444-555555555555';
const good = (out='') => ({ok:true, out, code:0});
const app = (id,name) => ({id,name,title:name,path:'C:\\Fixture\\'+name+'.exe',start:'640000000000000000',mb:99});
async function test() {
  const calls = [], records = new Map();
  let apps = [app(111, 'Example'), app(222, 'Blocked'), app(333, 'Moved'), app(444,'Waiting'), app(99,'Explorer')];
  let scheme = original, powerStuck = false, launchStuck = true, released, reached;
  const entered = new Promise(r => { reached = r; });
  const delayed = new Promise(r => { released = r; });
  const g = createGame({
    psJson: async () => ({apps}),
    ps: async code => {
      calls.push(code);
      assert.match(code, /StartTime\.ToUniversalTime\(\)\.Ticks/);
      assert.doesNotMatch(code,/Stop-Process|\.Kill\(/);
      if (code.includes('Example')) { reached(); await delayed; return good('GM_CLOSED\r\n'); }
      if (code.includes('Blocked')) return {ok:false,out:'not closed',code:1};
      if (code.includes('Moved')) return good('GM_CHANGED');
      return good('GM_WAITING');
    },
    run: async (_exe,args) => {
      if (args[0] === '/getactivescheme') return scheme ? good('Power Scheme GUID: '+scheme) : {ok:false,out:opt.HIGH};
      calls.push(args.join(' ')); if (!powerStuck) scheme = args[1]; return good();
    },
    saveUndo: async (_dir,id,ops) => { records.set(id,ops); },
    forgetUndo: async (_dir,id) => { records.delete(id); },
    launch: async p => { calls.push('launch '+p); return !launchStuck; }
  });
  assert.deepEqual((await g.list()).apps.map(x=>x.id), [111,222,333,444]);
  assert.equal((await g.start('fixture', [], false)).reason, 'noSelection');
  assert.equal((await g.list()).active,false);
  const start = g.start('fixture',[111,222,333,444,555],true); await entered;
  assert.equal((await g.start('fixture',[],true)).reason,'busy');
  assert.equal((await g.stop('fixture')).reason,'busy');
  released();
  const r = await start;
  assert.deepEqual(r.items.map(x=>x.state), ['closed','unverified','changed','waiting','changed']);
  assert.equal(r.closed,1); assert.equal(r.asked,5); assert.equal(r.ok,false); assert.equal(r.powerStatus,'applied');
  assert.equal(scheme,opt.HIGH); assert.deepEqual([...records.values()][0],[{type:'power',prev:original,expected:opt.HIGH}]);
  assert.equal((await g.list()).pending.apps,1);
  assert.equal((await g.start('fixture',[222],false)).reason,'busy');
  powerStuck = true;
  const s = await g.stop('fixture'); assert.equal(s.ok,false); assert.equal(s.launched,0); assert.equal(s.powerStatus,'restoreUnverified');
  assert.deepEqual((await g.list()).pending,{apps:1,power:true}); assert.equal(records.size,1);
  powerStuck = false; launchStuck = false;
  const t = await g.stop('fixture'); assert.ok(t.ok && t.launched === 1 && t.powerStatus === 'restored');
  assert.equal(scheme,original); assert.equal(records.size,0); assert.equal((await g.list()).active,false);
  assert.equal(calls.filter(x=>x.startsWith('launch ')).length,2);
  assert.equal((await g.start('fixture',[],true)).powerStatus,'applied'); scheme = other;
  const external = await g.stop('fixture'); assert.equal(external.powerStatus,'changedElsewhere'); assert.equal(scheme,other);
  scheme = null; const cannotRead = await g.start('fixture',[],true); assert.equal(cannotRead.powerStatus,'notRead'); assert.ok(!cannotRead.ok && !(await g.list()).active);
  apps = null; assert.equal((await g.list()).readFailed,true);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'tweaks-game-undo-fixture-')), orig = win.run;
  try {
    const writes=[]; scheme=other;
    win.run=async (_exe,args)=> { if(args[0]==='/getactivescheme') return good(scheme); writes.push(args[1]); return good(); };
    const record=()=>opt.recordUndo(tmp,'guarded',[{type:'power',prev:original,expected:opt.HIGH}]);
    record(); assert.ok((await opt.undoLast(tmp,'guarded')).ok); assert.deepEqual(writes,[]);
    scheme=opt.HIGH; record(); assert.ok(!(await opt.undoLast(tmp,'guarded')).ok); assert.equal(opt.readUndo(tmp).length,1);
  } finally { win.run=orig; fs.rmSync(tmp,{recursive:true,force:true}); }
  console.log('ok  game lifecycle: PID/instance verified, measured partial closes, serialized sessions, retryable restoration, guarded power Undo, and no forced process termination');
}
module.exports = test;
if (require.main === module) test().catch(e=>{ console.error(e);process.exitCode=1; });
