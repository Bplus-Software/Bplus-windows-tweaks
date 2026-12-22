'use strict';
const {app,BrowserWindow,dialog,shell}=require('electron');
const fs=require('node:fs'),os=require('node:os'),P=require('node:path'),assert=require('node:assert/strict');
const win=require('../lib/win'),up=require('../lib/updater');
app.getVersion=()=>require('../package.json').version;
const dir=fs.mkdtempSync(P.join(os.tmpdir(),'tweaks-verified-ui-'));app.setPath('userData',dir);
fs.writeFileSync(P.join(dir,'settings.json'),JSON.stringify({autoCheck:false,trayAsked:true,fdCtx:false,lang:'en',updDownloadOnly:true}));
const values=new Map(Object.entries({GameDVR_Enabled:['DWord','1'],AppCaptureEnabled:['DWord','1'],GlobalUserDisabled:['DWord','0'],Hidden:['DWord','2'],ShowSuperHidden:['DWord','0'],HideFileExt:['DWord','0'],LaunchTo:['DWord','1'],EnableTransparency:['DWord','1'],VisualFXSetting:['Unknown','']}));
const driverInstalls=[];
const writes=[],confirmations=[],external=[],progress=[],legacy=[];let released=false,allow=false,failUpdate=false,isAdmin=false,alterSerial=false;
const rootPrefetch='C:'+P.win32.sep+'Windows'+P.win32.sep+'Prefetch';
const rootD='D:'+P.win32.sep, rootC='C:'+P.win32.sep;
const names=['EXAMPLE.EXE-A1B2C3D4.pf','EDITOR.EXE-AABBCCDD.pf'];
const reads=[],deleter=[];
const temp=require('../lib/temp-review');
temp.physicalDir=async x=>x;
temp.scan=async(t)=>({t,files:new Map(names.map((n,i)=>[String(i),{id:String(i),file:P.win32.join(t.root,n),modified:1000,bytes:32768}])),bytes:65536,checked:2,recent:0,protectedCount:0,unreadable:0,partial:false});
temp.clean=async (r,ids)=>{assert.equal(r.t.root,rootPrefetch);deleter.push(ids);return {deleted:ids.length,bytes:32768*ids.length,changed:0,unreadable:0,locked:0,protectedCount:0,missing:0};};
win.isWin=true;win.isAdmin=async()=>isAdmin;win.ps=async()=>({ok:false,out:'',err:''});
win.run=async (name,args)=>name==='powercfg.exe'&&args[0]==='/getactivescheme'?{ok:true,out:'381b4222-f694-41f0-9685-ff5bb260df2e',err:''}:{ok:false,out:'',err:''};
win.psJson=async script=>{
  if(script.includes('BPLUS_EMPTY_ITEMS')){
    reads.push(script);const d=script.includes('$scope='+"'"+rootD+"'");
    return {ok:true,checked:d?84:261,protected:d?3:10,unread:d?0:1,limited:!d,items:d?[{kind:'folder',relative:'Example Projects\\Empty folder'},{kind:'file',relative:'Examples\\empty.txt'}]:[]};
  }
  if(script.includes('Win32_LogicalDisk'))return {items:[{root:rootC,name:'Windows',serial:'12345678'},{root:rootD,name:'Data',serial:alterSerial?'00000001':'87654321'}]};
  if(script.includes('GetFolderPath')&&script.includes('Prefetch'))return {root:rootPrefetch,names};
  if(script.includes('Microsoft.Update.Session')){
    const raw=script.match(/FromBase64String\('([^']+)'\)/)?.[1];const pick=JSON.parse(Buffer.from(raw,'base64'));
    if(pick){driverInstalls.push(pick);return {ok:true,reboot:true,code:0};}
    return {ok:true,sourceOk:true,items:[{name:'متحكّم الشبكة',instance:'PCI'+P.win32.sep+'Fixture',choices:[{id:'12345678-1234-5678-1234-567812345678',rev:1,hardware:'PCI'+P.win32.sep+'VEN_0123',title:'Network driver 2.5',vendor:'Example Devices',eula:true}]},{name:'جهاز Bluetooth',instance:'USB'+P.win32.sep+'Fixture',choices:[]}]};
  }
  const pack=script.match(/FromBase64String\('([^']+)'\)/)?.[1];
  if(pack&&script.includes('$k.GetValueNames()')){const a=JSON.parse(Buffer.from(pack,'base64'));return {items:a.map(x=>{const [type,data]=values.get(x.name)||['Absent',''];return {type,data};})};}
  if(script.includes('Get-AppxPackageManifest'))return {ok:true,checked:3,items:[{name:'Example Reader',id:'reader-task',family:'Sample.Reader_abcd1234'},{name:'Example Notes',id:'notes-task',family:'Sample.Notes_abcd1234'}],failed:0};
  return null;
};
win.regSet=async (_k,n,t,v)=>{writes.push([n,v]);values.set(n,[t==='REG_DWORD'?'DWord':'String',v]);return true;};
win.regDelete=async(_k,n)=>{writes.push([n,null]);values.delete(n);return true;};
win.regQuery=async()=>({});win.regGet=async()=>null;
dialog.showMessageBox=async(_w,o)=>{assert.equal(o.defaultId,1);confirmations.push(o.message);return {response:allow?0:1};};
shell.openExternal=async url=>{external.push(url);};
up.latest=async()=>({current:'0.3.20',newer:true,latest:{tag:'v99.0.0',name:'Test Setup.exe',sha256:'a'.repeat(64),size:1000}});
up.download=async (release,_dir,_on,o)=>{o.onTry(1,2);await pause(50);o.onTransfer({got:420,total:1000});while(!released)await pause(25);if(failUpdate)throw Error('fixture download failed');o.onVerify();return P.join(dir,'test-setup.exe');};
require('../lib/optimize').apply=async ids=>{legacy.push(ids[0]);return [{id:ids[0],ok:true}];};
const tools=require('../lib/tools');tools.sysDriveStats=async()=>({ok:false});tools.wingetList=async()=>({items:[]});
app.on('browser-window-created',(_,w)=>{w.setProgressBar=(value,o)=>progress.push([value,o.mode]);});
const errors=[];app.on('web-contents-created',(_,w)=>w.on('console-message',(_e,l,t)=>{if(l>=3)errors.push(t);}));
require('../main');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  const w=BrowserWindow.getAllWindows()[0],wc=w.webContents;w.setContentSize(1120,910);
  const js=s=>wc.executeJavaScript(s);
  async function until(s){for(let i=0;i<95;i++){if(await js(s))return;await pause(40);}throw Error('Missing visual '+s+' | '+await js('document.querySelector("#main").innerText'));}
  const text=t=>`document.querySelector('#main').innerText.includes(${JSON.stringify(t)})`;
  const tr=k=>`document.querySelector('#main').innerText.includes(T(${JSON.stringify(k)}))`;
  const click=async k=>{const s=`[...document.querySelectorAll('#main button')].find(b=>b.textContent===T(${JSON.stringify(k)})&&!b.disabled)`;await until('!!'+s);await js(s+'.click()');};
  const row=async k=>{const s=`[...document.querySelectorAll('.vd-column .tw-item')].find(b=>b.querySelector('b')?.textContent===T(${JSON.stringify(k)}))`;await until('!!'+s);await js(s+`.querySelector('button').click()`);};
  const shot=async n=>{await pause(140);assert.ok(await js("document.querySelector('#main').scrollWidth<=document.querySelector('#main').clientWidth+1"));assert.equal(await js("/\\bvd[A-Z][a-z]+\\b/.test(document.querySelector('#main').innerText)"),false);if(process.env.TWEAKS_SHOTS)fs.writeFileSync(P.join(process.env.TWEAKS_SHOTS,n+'.png'),(await wc.capturePage()).toPNG());};
  await until('typeof state!=="undefined" && !!state.boot');
  await js("state.boot.settings.lang='ar';applyLang();state.open={toolsG:true};go('dashboard');");
  await click('analyze');await until(tr('analyze'));assert.ok(await js("document.querySelector('#main h1').nextElementSibling.querySelector('#anBtn')&&document.querySelectorAll('#anBtn').length===1"));
  assert.equal(await js("document.querySelector('#main').innerText.includes(T('clOpenPreset'))"),false);
  await js("const previewBadge=h('div',{style:'position:fixed;top:10px;left:25px;z-index:70;border:1px solid #586682;border-radius:6px;background:#1b2230;color:#fff;padding:4px 10px;font-size:12px'},'بيانات تجريبية');document.body.append(previewBadge);");
  await shot('tweaks-0322-analyze-top');
  await js("document.querySelector('#nav-route-drivers').click();");await until(tr('nav_drivers'));
  await click('drScan');await until(tr('drMatch'));await until(tr('drNoMatch'));
  assert.equal(await js("!!document.querySelector('#main input:checked')"),false);
  await js("document.querySelector('#main input[type=checkbox]').click();");await shot('tweaks-0322-drivers-review');
  await click('drReview');await until(tr('needsAdmin'));assert.equal(driverInstalls.length,0);
  isAdmin=true;await click('drReview');await until(`![...document.querySelectorAll('#main button')].find(b=>b.textContent===T('drReview')).disabled`);
  assert.equal(confirmations.length,1);assert.equal(driverInstalls.length,0);
  allow=true;await click('drReview');await until(tr('drInstalled'));await until(tr('drReboot'));
  assert.equal(driverInstalls.length,1);assert.equal(driverInstalls[0].instance,'PCI'+P.win32.sep+'Fixture');
  await js("go('clean');");await click('clOpenPreset');assert.deepEqual(await js("[...document.querySelectorAll('[data-cl-option]')].map(i=>i.checked)"),[true,true,false]);
  assert.deepEqual(errors,[]);console.log('PASS real renderer and IPC: single Analyze moved, cleaning preset retained, separate driver route, admin and Cancel, installation result and no auto reboot. Driver operations modeled.');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('Driver UI test timed out');app.exit(1);},33000).unref();
