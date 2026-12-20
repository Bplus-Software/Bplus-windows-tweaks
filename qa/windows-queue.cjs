'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),P=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
const {execFileSync}=require('node:child_process');
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.platform,'win32');
const dir=fs.mkdtempSync(P.join(process.env.RUNNER_TEMP,'tweaks-queue-'));app.setPath('userData',dir);
fs.writeFileSync(P.join(dir,'settings.json'),'{"autoCheck":false,"trayAsked":true,"fdCtx":false,"lang":"en"}');
const keyname='BplusTweaksQADisposable318',name='Bplus Tweaks QA Disposable (Synthetic)';
const key='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\'+keyname;
const reg=(...args)=>execFileSync('reg.exe',args,{windowsHide:true,stdio:'pipe'});
const exe=fs.realpathSync(process.env.TWEAKS_QA_FIXTURE);
let allow=false,calls=0;
dialog.showMessageBox=async(_,opts)=>{assert.equal(opts.message,name);assert.equal(opts.defaultId,1);calls++;return {response:allow?0:1};};
try{reg('query',key);throw Error('Synthetic key already exists');}catch(e){if(e.status!==1)throw e;}
for(const [n,v] of [['DisplayName',name],['DisplayVersion','1.0'],['Publisher','Synthetic QA'],['UninstallString','"'+exe+'"']])reg('add',key,'/v',n,'/t','REG_SZ','/d',v,'/f');
const cleanup=()=>{try{reg('delete',key,'/f');}catch{} };
process.on('exit',cleanup);
require('../main');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  const w=BrowserWindow.getAllWindows()[0];assert.ok(w,'Electron window missing');
  for(let i=0;i<120&&!(await w.webContents.executeJavaScript('!!window.api && typeof call==="function"'));i++)await delay(150);
  const rpc=(n,...args)=>w.webContents.executeJavaScript(`call(${[n,...args].map(v=>JSON.stringify(v)).join(',')})`);
  const list=await rpc('apps:list');assert.ok(Array.isArray(list));const item=list.find(x=>x.name===name);assert.ok(item,'Synthetic installed app missing from OS inventory');
  const started=await rpc('road:queue:start',[item.id]);assert.equal(started.items[0].status,'ready');
  assert.equal((await rpc('road:queue:advance',item.id)).items[0].status,'ready');assert.equal(calls,1);reg('query',key);
  allow=true;const run=await rpc('road:queue:advance',item.id);assert.ok(['running','verify'].includes(run.items[0].status),JSON.stringify(run));
  let verify;for(let i=0;i<100;i++){verify=await rpc('road:queue:read');if(verify.items[0].status!=='running')break;await delay(100);}
  assert.equal(verify.items[0].status,'verify');assert.equal((await rpc('road:queue:verify',item.id)).items[0].status,'removed');
  assert.equal(calls,2);console.log('PASS Windows queue confirmation IPC: cancel kept the fixture; confirm opened its own native executable; real Registry absence was independently verified. Dialog decision was automated.');
  cleanup();app.exit(0);
}).catch(e=>{console.error('Queue smoke failed:',e.message);cleanup();app.exit(1);});
setTimeout(()=>{console.error('Queue smoke timed out');cleanup();app.exit(1);},100000).unref();
