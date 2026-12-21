'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const win=require('../lib/win'),startup=require('../lib/store-startup'),verified=require('../lib/verified-settings');
const {randomUUID}=require('node:crypto');
assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.env.GITHUB_ACTIONS,'true');
const fixture='Software\\BplusTweaksQA-'+randomUUID();
const disk=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'TweaksSettingsQA-'));
const {psJson,regSet,regDelete}=win;
const logicalKey=k=>`${fixture}\\${k}`;
function sandboxKey(k){assert.ok(k.startsWith('HKCU\\')&&!k.startsWith('HKCU\\'+fixture));return 'HKCU\\'+logicalKey(k.slice(5));}
win.psJson=(script,opt)=>{
  assert.ok(script.includes('$k.GetValueNames()'));
  const match=script.match(/FromBase64String\('([a-zA-Z0-9+/=]+)'\)/);
  assert.ok(match);
  const specs=JSON.parse(Buffer.from(match[1],'base64')).map(x=>({...x,hive:'CurrentUser',key:logicalKey(x.key)}));
  return psJson(script.replace(match[1],Buffer.from(JSON.stringify(specs)).toString('base64')),opt);
};
win.regSet=(k,...args)=>regSet(sandboxKey(k),...args);
win.regDelete=(k,...args)=>regDelete(sandboxKey(k),...args);
const nativeWritableSpec=(s,value)=>win.regSet('HKCU\\'+s.key,s.name,s.value.type==='DWord'?'REG_DWORD':'REG_SZ',value);
const nativeValue=s=>win.regGet(sandboxKey('HKCU\\'+s.key),s.name);
(async()=>{
  const game=verified.presets.game_dvr;assert.equal(game.length,2);
  assert.ok(await nativeWritableSpec(game[0],'1'));
  let confirm=false;
  const create=()=>verified.create({dir:disk,writeConfirm:async()=>confirm});
  const engine=create();
  const original=await engine.preview('game_dvr');
  assert.equal(original.can,true);
  assert.deepEqual(original.rows.map(x=>x.before),[{type:'DWord',data:'1'},{type:'Absent',data:''}]);
  assert.equal((await engine.apply(original.token)).canceled,true);assert.equal(await nativeValue(game[1]),null);
  confirm=true;
  const applied=(await engine.apply(original.token)).entry;
  assert.deepEqual(applied.steps.map(x=>x.status),['changed','changed']);
  assert.equal((await nativeValue(game[0])).data,'0x0');assert.equal((await nativeValue(game[1])).data,'0x0');
  assert.ok(await nativeWritableSpec(game[1],'2'));
  const restarted=create();
  const history=await restarted.list();
  assert.equal(history.history[0].uid,applied.uid);assert.equal(history.items.find(t=>t.id==='game_dvr').state,'external');
  const undone=await restarted.undo(applied.uid);
  assert.deepEqual(undone.result.map(x=>x.undo),['restored','external']);
  assert.equal((await nativeValue(game[0])).data,'0x1');assert.equal((await nativeValue(game[1])).data,'0x2');
  const extensions=verified.custom.extensions;
  const cust=await restarted.preview('custom:extensions','0');assert.equal(cust.can,true);
  const change=(await restarted.apply(cust.token)).entry;assert.equal(change.steps[0].status,'changed');
  assert.equal((await restarted.customState()).items.find(x=>x.id==='extensions').value,'0');
  assert.equal((await restarted.undo(change.uid)).result[0].undo,'restored');assert.equal(await nativeValue(extensions),null);
  console.log('PASS NATIVE REGISTRY: real PowerShell and reg.exe inside an isolated HKCU branch; reviewed multi-setting apply, no write on Cancel, journal reload, guarded Undo and Customize creation/restoration.');
  let nativeReply;
  const apps=await startup.list(async(...args)=>{nativeReply=await psJson(...args);return nativeReply;});
  if(apps.error){console.log('LIMIT STORE STARTUP: native package inventory was unavailable on this hosted Windows image. No enabled state inferred.');}
  else {
    assert.equal(nativeReply.ok,true);assert.equal(typeof apps.partial,'boolean');
    assert.ok(apps.items.every(x=>x.state==='unknown'&&x.id&&x.family));
    console.log(`PASS STORE STARTUP: queried manifest inventory natively; candidate declarations=${apps.items.length}, partial=${apps.partial}. No enabled state inferred.`);
  }
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  await win.run('reg.exe',['delete','HKCU\\'+fixture,'/f']);fs.rmSync(disk,{recursive:true,force:true});
});
