'use strict';
// The actual Electron windows and production IPC. Invented local Windows
// responses are injected at OS boundaries; no native app is uninstalled.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),P=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const win=require('../lib/win'), roadmap=require('../lib/roadmap'), tune=require('../lib/tune'), realQueue=require('../lib/app-queue'), apps=require('../lib/apps');
const fixture=fs.mkdtempSync(P.join(os.tmpdir(),'bplus-six-ui-'));
app.setPath('userData',fixture);
fs.writeFileSync(P.join(fixture,'settings.json'),JSON.stringify({autoCheck:false,trayAsked:true,fdCtx:false,lang:'ar'}));
const cwd='C:\\Example', d1='2026-12-13T20:12:00.0000000Z',d2='2026-12-20T20:12:00.0000000Z';
const a={id:'app-demo-one',name:'Example Images',publisher:'Example Studio',version:'2.2'}, b={id:'app-demo-two',name:'Example Reader',publisher:'Example Team',version:'4.0'}, c={id:'app-demo-three',name:'Example Archive',publisher:'Example Team',version:'4.2'};
let installed=[a,b,c], count=0, accept=false, launched=[], confirmed=[], callback=null, deviceHasBattery=true, timelineFail=false;
const GB=1073741824, MB=1048576;
let fixtureDisk={total:512*GB,free:214*GB};
require('../lib/system').info=async()=>({admin:false,host:'Example Test PC',disk:fixtureDisk,mem:{total:16*GB,used:6*GB},defender:{enabled:true,realtime:true}});
require('../lib/tools').sysDriveStats=async()=>({ok:true,media:'SSD',health:'Healthy',read:44*MB,write:12*MB,busy:6});
require('../lib/clean').scan=async()=>({store:new Map(),items:[]});
require('../lib/optimize').list=async()=>['game_dvr','ads_tips','bg_apps'].map(id=>({id,applied:id!=='ads_tips'}));
const row=(name,size,extensions={})=>({name,size,extensions});
const initial=[row('',0),row('Exports',12*GB,{pdf:12*GB}),row('Media',4*GB,{mp4:4*GB}),row('Docs',2*GB,{txt:2*GB})];
const later=[row('',0),row('Exports',17*GB,{pdf:17*GB}),row('Media',5*GB,{mp4:5*GB}),row('Docs',2*GB,{txt:2*GB})];
const snaps=[{id:'01234567-abcd-4f00-8000-000000000101',at:Date.parse(d1),items:initial,total:18*GB}, {id:'01234567-abcd-4f00-8000-000000000102',at:Date.parse(d2),items:later,total:24*GB}].map(x=>({...x,root:cwd,identity:'test-fixture',partial:false,capped:false,skipped:0}));
assert.equal(roadmap.writeSnapshots(fixture,snaps),true);
tune.volumes=async()=>({items:[{root:cwd,name:'Example'}]});
tune.scanSpace=async()=>({dir:cwd,items:[],total:0,filesHere:0,other:0,partial:false});
roadmap.scanSpaceRecord=async()=>({...snaps[1],id:'01234567-abcd-4f00-8000-000000000103',at:Date.parse(d2)+60000});
apps.list=async()=>installed.slice();
apps.queueEntry=id=>installed.find(i=>i.id===id);
const nativeCreate=realQueue.createQueue;
realQueue.createQueue=deps=>nativeCreate({...deps,prepare:async id=>({exe:'C:\\Example\\Uninstall.exe',id}),launch:async (cmd,_id,finished)=>{launched.push(cmd.id);callback=finished;return true;}});
dialog.showMessageBox=async(_window,o)=>{confirmed.push({message:o.message,default:o.defaultId,detail:o.detail});return {response:accept?0:1};};
dialog.showSaveDialog=async()=>({canceled:false,filePath:P.join(fixture,'comparison.json')});
win.isWin=true;
win.ps=async()=>({ok:false,out:'',err:'not supplied by fixture'});
win.psJson=async script=>{
  if(script.includes('BPLUS_RELIABILITY'))return timelineFail?null:{ok:true,failed:0,items:[
    {kind:'crash',id:1000,provider:'Application Error',date:d2,detail:'Example Image Viewer stopped at 13:22.'},
    {kind:'restart',id:41,provider:'Microsoft-Windows-Kernel-Power',date:oldDay(1),detail:'A restart was reported; a cause was not recorded.'},
    {kind:'update',id:19,provider:'Microsoft-Windows-WindowsUpdateClient',date:oldDay(2),detail:'Example update reported as installed.'}]};
  if(script.includes('BPLUS_PROCESSES')){count++;return {ok:true,count:8,elapsed:800,items:[
    {id:111,name:'Example Browser',delta:1280,memory:820*MB}, {id:112,name:'Example CAD',delta:640,memory:440*MB},{id:113,name:'Example Photos',delta:128,memory:160*MB}, {id:114,name:'Example Editor',delta:64,memory:90*MB}]};}
  if(script.includes('BPLUS_BOOT_HISTORY'))return {ok:true,items:[{date:d2,total:'26500',main:'16700',post:'9800'}, {date:oldDay(1),total:'30800',main:'19000',post:'11800'},{date:oldDay(2),total:'35000',main:'22000',post:'13000'}]};
  if(script.includes('BPLUS_BATTERY'))return {ok:true,present:deviceHasBattery,devices:deviceHasBattery?[{label:'Example Battery',design:60000,full:48000,unit:'mWh',cycles:0}]:[]};
  if(script.includes('Win32_BaseBoard'))return {sys:{Manufacturer:'Example',Model:'Fixture'},os:{Caption:'Windows fixture'},cpu:[],ram:[],gpu:[],disks:[],vols:[],net:[],ip:[]};
  return null;
};
function oldDay(n){return new Date(Date.parse(d2)-n*86400000).toISOString();}
const errors=[];app.on('web-contents-created',(_,wc)=>wc.on('console-message',(_e,l,text)=>{if(l>=3)errors.push(text);}));
require('../main');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  const w=BrowserWindow.getAllWindows()[0], wc=w.webContents;w.setContentSize(1120,760);
  const js=s=>wc.executeJavaScript(s);
  async function until(check){for(let i=0;i<115;i++){if(await js(check))return;await pause(35);}throw Error('Not found: '+check+' | '+await js('document.querySelector("#main").innerText'));}
  async function exists(k){const check=`[...document.querySelectorAll('#main button')].find(b=>b.textContent===T(${JSON.stringify(k)}))`;await until('!!'+check);return check;}
  async function click(k){const check=await exists(k);await until(`!(${check}).disabled`);await js(`(${check}).click()`);}
  const contains=(n)=>`document.querySelector('#main').innerText.includes(${JSON.stringify(n)})`;
  const tok=k=>`document.querySelector('#main').innerText.includes(T(${JSON.stringify(k)}))`;
  const screenshot=async n=>{await pause(160);await js("document.querySelector('#toast').style.display='none'");if(process.env.TWEAKS_SHOTS)fs.writeFileSync(P.join(process.env.TWEAKS_SHOTS,`tweaks-0318-${n}.png`),(await wc.capturePage()).toPNG());};
  const g=async p=>{await js(`state.open={};state.lastOwner=null;go(${JSON.stringify(p)});document.querySelector('#main').scrollTop=0`);};
  async function visual(k){assert.equal(await js("document.querySelector('#main').scrollWidth<=document.querySelector('#main').clientWidth+1"),true,k+' no horizontal clipping');assert.equal(await js("/\\brm[A-Z]\\w+/.test(document.querySelector('#main').innerText)"),false,k+' no unlocalized key');await screenshot(k);}
  await until('typeof state!=="undefined" && !!state.boot');
  await js("state.boot.isWin=true; const reviewBadge=h('div',{id:'fixture-badge',style:'position:fixed;bottom:7px;inset-inline-end:12px;z-index:70;border-radius:6px;border:1px solid #5e708a;background:#1b2230;color:#fff;padding:3px 10px;font-size:12px;pointer-events:none'},'بيانات اختبار');document.body.append(reviewBadge);");
  await g('problems');await click('rmReliability');await until(tok('rmupdate'));
  assert.equal(await js("document.querySelectorAll('#main .tw-item').length"),3);
  await visual('01-reliability-ar');await click('rmDays30');await until(tok('rmupdate'));
  timelineFail=true;await click('rmDays7');await until(tok('rmUnavailable'));timelineFail=false;
  await g('diskmap');await click('rmSpace');await until(contains('Exports'));await until(tok('rmSpaceFolder'));await visual('02-space-ar');
  await js("document.querySelector('#main .rm-space-advanced').open=true;");
  await js("const filter2=[...document.querySelectorAll('#main select')].find(x=>x.getAttribute('aria-label')===rm('SpaceType')); filter2.value='epdf';filter2.dispatchEvent(new Event('change'));");
  await until("document.querySelectorAll('#main table tbody tr').length===1");
  await click('rmSpaceExport');await until("document.querySelector('#toast').textContent===rm('SpaceExported')");
  assert.equal(JSON.parse(fs.readFileSync(P.join(fixture,'comparison.json'),'utf8')).extension,'pdf');
  await click('rmSpaceSave');await until("document.querySelector('#toast').textContent===rm('SpaceSaved')");
  assert.equal(roadmap.readSnapshots(fixture).items.length,3);
  await g('dashboard');assert.equal(count,0);await click('rmProcessOpen');await until(contains('Example CAD'));
  await until("document.querySelector('#dashDiskFree').textContent==='214.0 GB'");await until(contains('SSD'));await until("state.dash?.score===98");await visual('03-process-ar');
  await click('rmProcessPause');await until(tok('rmProcessPaused'));await click('rmProcessDisk');await until(tok('rmProcessDiskNote'));
  fixtureDisk={total:null,free:null};await click('analyze');await until(tok('dashScoreIncomplete'));
  assert.equal(await js("document.querySelector('#dashDiskFree').textContent===T('tempNA') && !document.querySelector('#dashDisk .bar') && !document.querySelector('.dgrid .hc svg') && state.dash.score===null"),true);
  await visual('03a-drive-unavailable-ar');
  fixtureDisk={total:512*GB,free:0};await click('analyze');await until("document.querySelector('#dashDiskFree').textContent==='0 B'");
  assert.equal(await js("document.querySelector('#dashDisk .bar i').style.width==='100%' && state.dash.score===83 && state.dash.factors.some(f=>f.key==='disk' && f.detail==='100%')"),true);
  await visual('03b-drive-no-free-ar');
  const queried=count;await g('startup');await pause(5500);assert.equal(count,queried,'no background samples outside dashboard');
  await click('rmBootHistory');await until("document.querySelectorAll('#main table tbody tr').length===3");await visual('04-boot-ar');
  await g('device');await click('rmBattery');await until(contains('Example Battery'));await until(tok('rmNotAvailable'));await visual('05-battery-ar');
  deviceHasBattery=false;await g('device');await until(contains('Fixture'));await pause(100);assert.equal(await js(`!![...document.querySelectorAll('#main button')].find(b=>b.textContent===T('rmBattery'))`),false);deviceHasBattery=true;
  await g('apps');await click('rmQueue');await until("document.querySelectorAll('#main input[type=checkbox]').length===3");
  await js("for(const n of ['Example Images','Example Reader','Example Archive']) {document.querySelector('#main input[aria-label='+CSS.escape(n)+']').click();}");
  await click('rmQueueStage');await until(tok('rmQueue_ready'));assert.equal(await js(`document.querySelector('#main').innerText.split(T('rmQueue_ready')).length-1`),1);assert.equal(await js(`document.querySelector('#main').innerText.split(T('rmQueueQueued')).length-1`),2);await visual('06-uninstall-ar');assert.deepEqual(launched,[]);
  await click('rmQueueOpen');await until("!document.querySelector('#main .tw-bar button').disabled");assert.equal(confirmed[0].default,1);assert.equal(confirmed[0].message,a.name);assert.deepEqual(launched,[]);
  accept=true;await click('rmQueueOpen');await until(tok('rmQueue_running'));assert.deepEqual(launched,[a.id]);
  callback(0);await click('rmQueueRead');await until(tok('rmQueue_verify'));await click('rmQueueVerify');await until(tok('rmQueueStill'));assert.deepEqual(launched,[a.id]);
  installed=[b,c];await click('rmQueueVerify');await until(tok('rmQueue_removed'));assert.deepEqual(launched,[a.id]);
  await click('rmQueueStop');await until(tok('rmQueueStopNote'));await click('rmQueueClear');await until("document.querySelectorAll('#main input[type=checkbox]').length===2");
  w.setContentSize(900,650);
  await js("state.boot.settings.lang='en';state.boot.settings.theme='light';applyLang();document.querySelector('#fixture-badge').textContent='Fixture data';");
  for(const [route,key] of [['problems','rmReliability'],['diskmap','rmSpace'],['dashboard','rmProcessOpen'],['startup','rmBootHistory'],['device','rmBattery'],['apps','rmQueue']]){
    await g(route);await click(key);await pause(110);assert.equal(await js("document.querySelector('#main').scrollWidth <= document.querySelector('#main').clientWidth + 1"),true,route+' English layout');
  }
  assert.equal(await js("document.documentElement.dir"),'ltr');assert.deepEqual(errors,[]);
  console.log('PASS: actual Electron, six Arabic/dark screenshots, six English/light routes, IPC from OS fixtures, no background process sampling off dashboard, false/partial checks, saved filters/reports, missing battery, ordered per-app confirmation and independently verified absence.');
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('Roadmap UI timeout');app.exit(1);},42000).unref();
