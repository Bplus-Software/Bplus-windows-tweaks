'use strict';
// Tests against disposable local files; native Windows commands are mocked in this test.
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path=require('path'), vm=require('vm');
const win = require('../lib/win'), force=require('../lib/shred'), clean=require('../lib/clean');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fd-tests-'));
const p=path.join(tmp,'sample.txt'); const write=()=>fs.writeFileSync(p,'fixture'); write();
const orig={ls:fs.lstatSync,real:fs.realpathSync.native}; const fake='C:\\Users\\Fixture\\Desktop\\sample.txt';
fs.lstatSync=(v,...opts)=>orig.ls(v===fake?p:v,...opts); fs.realpathSync.native=(v)=>v===fake?fake:orig.real(v);
win.isWin=true;
const closeId='29998:133012345678900000';
let stages=[], state, completeRetry=false;
win.ps=async(script)=>{
  if(script.includes('[BpRecycle]::Run')){stages.push('recycle'); if(state==='success' || (completeRetry && state==='closed')){ fs.unlinkSync(p); return {ok:true,out:'recycled'}; } return {ok:true,out:state==='ambiguous'?'recycled':state==='refused'?'notFixed':'locked'};}
  if(script.includes('BpShare')){ stages.push('sharing'); return {ok:true,out:state==='closed'?'':fake}; }
  if(script.includes('RmStartSession')){ stages.push('identify'); return {ok:true,out:state==='system'?'29998|133012345678900000|Explorer|explorer':'29998|133012345678900000|Fixture Editor|example-editor'}; }
  if(script.includes('CloseMainWindow')) { stages.push('graceful'); if(state==='still')return {ok:true,out:'stillOpen'}; state='closed'; return {ok:true,out:'closed'}; }
  throw Error('Unexpected subprocess');
};
async function backend(){
  const id=force.inspect(fake,[]).id; assert.ok(id);
  state='ambiguous'; assert.equal((await force.trash(fake,[],id)).reason,'unconfirmed'); assert.ok(fs.existsSync(p));
  state='refused'; assert.equal((await force.trash(fake,[],id)).reason,'notFixed'); assert.ok(fs.existsSync(p));
  state='system'; assert.deepEqual((await force.trash(fake,[],id)).lockers,[]);
  state='blocked'; assert.equal((await force.trash(fake,[],id)).lockers[0].name,'Fixture Editor');
  stages=[]; assert.equal((await force.requestClose(fake,[],id,'29998:123')).reason,'changed'); assert.ok(!stages.includes('graceful'));
  stages=[]; state='still'; assert.equal((await force.requestClose(fake,[],id,closeId)).reason,'stillOpen'); assert.deepEqual(stages,['sharing','identify','graceful']);
  stages=[]; state='blocked'; assert.equal((await force.requestClose(fake,[],id,closeId,()=>true)).reason,'changed'); assert.ok(!stages.includes('graceful'));
  stages=[]; assert.equal((await force.requestClose(fake,[],id,closeId)).reason,'locked'); assert.deepEqual(stages,['sharing','identify','graceful','sharing','recycle','sharing']);
  stages=[]; assert.equal((await force.trash(fake,[],'different')).reason,'changed'); assert.deepEqual(stages,[]);
  stages=[]; state='blocked'; completeRetry=true; assert.equal((await force.requestClose(fake,[],id,closeId)).how,'trash'); assert.deepEqual(stages,['sharing','identify','graceful','sharing','recycle']); assert.ok(!fs.existsSync(p));
}
async function ui() {
  const src=fs.readFileSync(require.resolve('../renderer/fdflow.js'),'utf8');
  const ctx=vm.createContext({}); vm.runInContext(src,ctx);
  const H=(tag,attrs,...kids)=>({tag,attrs,kids:kids.filter(Boolean)});
  const it={path:fake,info:{ok:true}}; const ops=[];
  const io=async op=>{ops.push(op); if(op==='trash')return {ok:false,reason:'locked',lockers:[{name:'Editor',pid:29998,started:'133012345678900000'}]}; if(op==='inspect')return {ok:true}; if(op==='closeRetry')return {ok:false,reason:'stillOpen'};throw Error(op);};
  const draw=()=>ctx.forceControls(H,k=>k,it,io,()=>{});
  const flat=nodes=>nodes.flatMap(n=>typeof n==='string'?[]:[n,...flat(n.kids)]);
  const button=(nodes,label)=>flat(nodes).find(n=>n.tag==='button'&&n.kids[0]===label);
  await button(draw(),'fdPermanentOptions').attrs.onclick(); assert.deepEqual(ops,[]); assert.ok(button(draw(),'fdPermanentCommit'));
  await button(draw(),'fdw_cancel').attrs.onclick(); assert.deepEqual(ops,[]);
  await button(draw(),'fdToTrash').attrs.onclick(); assert.ok(button(draw(),'fdCloseRetry')); assert.ok(!button(draw(),'fdPermanentOptions'));
  await button(draw(),'fdCloseRetry').attrs.onclick(); assert.ok(!button(draw(),'fdToTrash'));
  await button(draw(),'fdCheckAgain').attrs.onclick(); assert.deepEqual(ops,['trash','closeRetry','inspect']); assert.ok(button(draw(),'fdToTrash'));
}
(async()=>{try{await backend();await ui();win.ps=async()=>({ok:false,err:'Cannot find access path'});const r=await clean.clean(['recycle'],new Map());assert.equal(r.deleted,0);assert.equal(r.skipped,1);console.log('Force Delete and recycle outcome regression fixtures passed');}finally{fs.lstatSync=orig.ls;fs.realpathSync.native=orig.real;fs.rmSync(tmp,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
