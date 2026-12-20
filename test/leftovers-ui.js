'use strict';
// Exercise the real UI and IPC, using disposable app/uninstall/leftover fixtures and a failed restore-point check.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'tweaks-leftovers-ui-'));
app.setPath('userData',folder);
fs.writeFileSync(path.join(folder,'settings.json'),JSON.stringify({autoCheck:false,trayAsked:true,fdCtx:false,lang:'en'}));
require('../lib/shred').ctxSet=async()=>false;
const apps=require('../lib/apps'), leftovers=require('../lib/leftovers'), system=require('../lib/system');
const fixture=(name,id,version='1')=>({name,id,version,publisher:'Example Software',sizeKB:8192});
const writer=fixture('Example Writer','writer'), reader=fixture('Example Reader','reader');
let inventory=[writer,reader], uninstallLaunches=0, scanCalls=[], cleanupCalls=0, restoreAttempts=0;
apps.list=async()=>inventory;
apps.uninstall=async()=>{uninstallLaunches++;return true;};
apps.removedMeta=k=>{const appInfo=[writer,reader].find(a=>a.name+'|'+a.version===k); return appInfo?{name:appInfo.name}:null;};
leftovers.scan=async meta=>{scanCalls.push(meta.name);return {ok:true,items:[{id:'lo1',kind:'folder',path:'C:\\Program Files\\'+meta.name,basic:true,size:0},{id:'lo2',kind:'appdata',path:'C:\\Users\\Example\\AppData\\Local\\'+meta.name,basic:false,size:0}]};};
leftovers.clean=async()=>{cleanupCalls++;throw Error('Cleaner must not run');};
system.createCleanupRestorePoint=async()=>{restoreAttempts++;return {ok:false};};
require('../main');
async function until(f,label){for(let i=0;i<120;i++){if(await f())return;await new Promise(r=>setTimeout(r,75));}throw Error('Timed out: '+label);}
function finish(code){fs.rmSync(folder,{recursive:true,force:true});app.exit(code);}
app.whenReady().then(async()=>{
 await until(()=>BrowserWindow.getAllWindows().length,'window');
 const w=BrowserWindow.getAllWindows()[0], wc=w.webContents;
 w.setContentSize(1120,720);
 const js=s=>wc.executeJavaScript(s), text=()=>js("document.querySelector('#main').innerText");
 const byLabel=(key)=>js(`[...document.querySelectorAll('#main button')].find(b=>b.textContent===T(${JSON.stringify(key)})).click();void 0`);
 await until(()=>js("typeof state!=='undefined' && !!state.boot").catch(()=>false),'renderer');
 await js("go('apps');void 0");
 await until(async()=>/Example Writer/.test(await text()),'initial inventory');
 async function uninstall(name){ await js(`[...document.querySelectorAll('#main .item')].find(e=>e.querySelector('b')?.textContent===${JSON.stringify(name)}).querySelector('button').click();document.querySelector('#modalBtns button:not(.sec)').click();void 0`); }
 await uninstall(writer.name);
 await until(()=>uninstallLaunches===1,'writer uninstaller opened');
 await byLabel('refresh');
 assert.deepEqual(scanCalls,[]);
 inventory={error:'appsReadFailed'}; await byLabel('refresh');
 await until(async()=> (await text()).includes(await js("T('appsReadFailed')")),'failed inventory');
 assert.deepEqual(scanCalls,[]);
 await js("go('startup');void 0");
 inventory=[reader];
 await until(()=>scanCalls.length===1,'background scan after confirmed uninstall');
 assert.deepEqual(scanCalls,[writer.name]);
 assert.equal(cleanupCalls,0);
 await js("go('apps');void 0");
 await until(async()=>/Example Writer: 2 leftover items found/.test(await text()),'persisted review card');
 assert.deepEqual(await js("[...document.querySelectorAll('#main .lo-it input')].map(e=>e.checked)"),[true]);
 await js("[...document.querySelectorAll('#main button')].find(b=>b.textContent.includes(T('lo_adv')+' (1)')).click();void 0");
 assert.deepEqual(await js("[...document.querySelectorAll('#main .lo-it input')].map(e=>e.checked)"),[true,false]);
 if(process.env.TWEAKS_SHOTS){
   await js("const caption=document.createElement('p');caption.className='muted';caption.textContent='Test preview · sample uninstall and leftover results';document.querySelector('#main .sub').after(caption);document.querySelector('#toast').style.display='none';void 0");
   await new Promise(r=>setTimeout(r,250));
   fs.writeFileSync(path.join(process.env.TWEAKS_SHOTS,'tweaks-automatic-leftovers.png'),(await wc.capturePage()).toPNG());
 }

 await byLabel('lo_remove');
 assert.equal(await js("document.querySelector('#modal').hidden"),false);
 await js("document.querySelector('#modalBtns button.sec').click();void 0");
 assert.equal(restoreAttempts,0);
 await byLabel('lo_remove');
 await js("document.querySelector('#modalBtns button:not(.sec)').click();void 0");
 await until(async()=> (await text()).includes(await js("T('lo_rpRequired')")),'refused restore point blocks cleanup');
 assert.equal(restoreAttempts,1); assert.equal(cleanupCalls,0);
 await uninstall(reader.name);
 await until(()=>uninstallLaunches===2,'reader uninstaller opened');
 inventory=[fixture(reader.name,'reader-reinstalled','2')]; await byLabel('refresh');
 await until(async()=> (await text()).includes(await js("T('loStillInstalled')")),'replacement version blocks scan');
 assert.deepEqual(scanCalls,[writer.name]);
 await js("const i=document.querySelector('#main details input');i.value='Example Earlier';document.querySelector('#main details button').click();void 0");
 await until(()=>scanCalls.length===2,'manual scan starts directly');
 assert.deepEqual(scanCalls,[writer.name,'Example Earlier']);assert.equal(cleanupCalls,0);
 console.log('PASS Electron IPC: waits for verified disappearance, skips transient read failures and replacement versions, scans across navigation, preserves review, confirms removal, stops on failed restore point, and supports earlier removals.');
 finish(0);
}).catch(e=>{console.error(e);finish(1);});
setTimeout(()=>{console.error('Leftovers UI timeout');finish(1);},22000).unref();
