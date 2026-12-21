'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
const {execFile}=require('node:child_process');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');
const root=fs.mkdtempSync(p.join(process.env.RUNNER_TEMP,'TweaksDialogProfile-'));
app.setPath('userData',p.join(root,'profile'));fs.mkdirSync(app.getPath('userData'));
fs.writeFileSync(p.join(app.getPath('userData'),'settings.json'),'{"autoCheck":false,"trayAsked":true,"fdCtx":false,"lang":"en"}');
const scratch=p.join(root,'disposable-cache');fs.mkdirSync(scratch);
const file=p.join(scratch,'candidate.tmp');fs.writeFileSync(file,'synthetic content');
const adapter=require('../lib/cleaner-review'),oldTarget=adapter.presetTarget;
adapter.presetTarget=(id,...rest)=>id==='oldUser'?{scope:'user',root:scratch,age:7,denyPrefetch:true}:oldTarget(id,...rest);
const temp=require('../lib/temp-review'),realScan=temp.scan,realClean=temp.clean;
const simulatedDay=Date.now()+8*86400000;
temp.scan=(t,opts)=>realScan(t,{...opts,now:()=>simulatedDay});
temp.clean=(r,ids,opts)=>{assert.equal(r.t.root,scratch);assert.deepEqual([...r.files.values()].map(x=>x.file),[file]);return realClean(r,ids,{...opts,now:()=>simulatedDay});};
const original=dialog.showMessageBox.bind(dialog);
const helper=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$id=[int]$env:TWEAKS_QA_PID
$root=[Windows.Automation.AutomationElement]::RootElement
$c=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,$id)
$t=[Windows.Automation.TreeScope]::Children
for($i=0;$i -lt 120;$i++){
 foreach($w in $root.FindAll($t,$c)){
  if($w.Current.ClassName -ne '#32770'){continue}
  $match=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$env:TWEAKS_QA_BUTTON)
  $b=$w.FindFirst([Windows.Automation.TreeScope]::Descendants,$match)
  if($b){$pattern=$b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern);$pattern.Invoke();Write-Output 'ACTUAL_WINDOWS_BUTTON'; exit 0}
 };Start-Sleep -Milliseconds 100
};throw 'Expected Tweaks dialog control was not available in runner desktop'`;
let presses=['Cancel','Delete selected'],dialogCalls=0;
dialog.showMessageBox=async(w,opts)=>{
 assert.equal(opts.defaultId,1);assert.equal(opts.cancelId,1);assert.equal(opts.message,'Permanently delete the selected files?');
 const button=presses.shift();assert.ok(button);dialogCalls++;
 const ui=new Promise((resolve,reject)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(helper,'utf16le').toString('base64')],{env:{...process.env,TWEAKS_QA_PID:String(process.pid),TWEAKS_QA_BUTTON:button},timeout:18000,windowsHide:true},(e,out)=>e?reject(Error('Windows UI Automation did not reach the scoped native dialog')):out.includes('ACTUAL_WINDOWS_BUTTON')?resolve():reject(Error('No native click marker'))));
 const [answer]=await Promise.all([original(w,opts),ui]);return answer;
};
require('../main');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const w=BrowserWindow.getAllWindows()[0];assert.ok(w);
 for(let i=0;i<90;i++){if(await w.webContents.executeJavaScript('!!window.api && typeof call==="function"'))break;await delay(100);}
 const rpc=(n,...args)=>w.webContents.executeJavaScript(`call(${[n,...args].map(v=>JSON.stringify(v)).join(',')})`);
 const scan=await rpc('cl:scan',['oldUser']);assert.equal(scan.byId.oldUser.count,1);assert.ok(fs.existsSync(file));
 const args=[{id:'oldUser',token:scan.byId.oldUser.token}];
 assert.equal((await rpc('cl:commit',args)).canceled,true);assert.ok(fs.existsSync(file));
 assert.equal((await rpc('cl:commit',args)).result.deleted,1);assert.ok(!fs.existsSync(file));assert.equal(dialogCalls,2);
 console.log('PASS CLEANER NATIVE DIALOG: Windows displayed the permanent-delete prompt; Cancel kept the reviewed test file, and a separately confirmed delete removed only that fixture.');
 fs.rmSync(root,{force:true,recursive:true});app.exit(0);
}).catch(e=>{console.error('Native cleaner dialog failed: '+e.message);app.exit(1);});
setTimeout(()=>{console.error('Native cleaner dialog timed out');app.exit(1);},52000).unref();
