'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
const {execFile}=require('node:child_process');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');
const checkedRoot=process.env.TWEAKS_QA_DIALOG_ROOT;
assert.equal(p.dirname(checkedRoot),process.env.RUNNER_TEMP);
assert.match(p.basename(checkedRoot),/^TweaksCleanerDialogQA-[a-f0-9]{32}$/);
const root=fs.mkdtempSync(p.join(checkedRoot,'profile-run-'));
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
const native=process.argv.includes('--native-automation');
const original=dialog.showMessageBox.bind(dialog);
const helper=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class TweaksDialogQA {
 private delegate bool EnumProc(IntPtr h, IntPtr p);
 [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc fn, IntPtr param);
 [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder text, int cap);
 public static IntPtr[] ModalWindows(uint pid) {
  var results=new List<IntPtr>();
  EnumWindows(delegate(IntPtr h, IntPtr p) {
   uint actual; GetWindowThreadProcessId(h,out actual);
   if(actual==pid){var name=new StringBuilder(80); GetClassName(h,name,name.Capacity); if(name.ToString()=="#32770")results.Add(h);}
   return true;
  },IntPtr.Zero);
  return results.ToArray();
 }
}
'@
$id=[uint32]$env:TWEAKS_QA_PID
$name=$env:TWEAKS_QA_BUTTON
$visited=0
$seen=@()
for($i=0;$i -lt 100;$i++){
 foreach($hwnd in [TweaksDialogQA]::ModalWindows($id)){
  $visited++
  try {
   $root=[Windows.Automation.AutomationElement]::FromHandle($hwnd)
   $type=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
   foreach($b in $root.FindAll([Windows.Automation.TreeScope]::Descendants,$type)){
    $key=$b.Current.Name.Replace('&','').Trim(); if($seen -notcontains $key){$seen+=@($key)}
    if($key -cne $name){continue}
    $p=$b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern); $p.Invoke(); Write-Output 'ACTUAL_WINDOWS_BUTTON'; exit 0
   }
  }catch {if($i -eq 0){Write-Output ('UIA dialog probe: '+$_.Exception.GetType().Name)}}
 };Start-Sleep -Milliseconds 100
};throw ('Could not invoke '+$name+' in the scoped Electron modal; probe count='+$visited+'; observed button names='+($seen -join '|'))`;
let presses=['Cancel','Delete selected'],dialogCalls=0;
dialog.showMessageBox=async(w,opts)=>{
 assert.equal(opts.defaultId,1);assert.equal(opts.cancelId,1);assert.equal(opts.message,'Permanently delete the selected files?');
 assert.deepEqual(opts.buttons,['Delete selected','Cancel']);
 const button=presses.shift();assert.ok(button);dialogCalls++;
 if(!native)return {response:opts.buttons.indexOf(button)};
 const ui=new Promise((resolve,reject)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(helper,'utf16le').toString('base64')],{env:{...process.env,TWEAKS_QA_PID:String(process.pid),TWEAKS_QA_BUTTON:button},timeout:18000,windowsHide:true},(e,out,err)=>e?reject(Error(`Scoped Windows UI Automation: ${err?.trim() || out?.trim() || e.code || e.signal}`)):out.includes('ACTUAL_WINDOWS_BUTTON')?resolve():reject(Error('No native click marker'))));
 const [answer]=await Promise.all([original(w,opts),ui]);return answer;
};
require('../main');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const w=BrowserWindow.getAllWindows()[0];assert.ok(w);
 for(let i=0;i<90;i++){if(await w.webContents.executeJavaScript('!!window.api && typeof call==="function"'))break;await delay(100);}
 const rpc=(n,...args)=>w.webContents.executeJavaScript(`window.api.invoke(${[n,...args].map(v=>JSON.stringify(v)).join(',')})`);
 const scan=await rpc('cl:scan',['oldUser']);assert.equal(scan.byId.oldUser.count,1);assert.ok(fs.existsSync(file));
 const args=[{id:'oldUser',token:scan.byId.oldUser.token}];
 const cancel=await rpc('cl:commit',args);assert.equal(cancel.canceled,true,JSON.stringify(cancel));assert.ok(fs.existsSync(file));
 const confirmed=await rpc('cl:commit',args);assert.equal(confirmed.result?.deleted,1,JSON.stringify(confirmed));assert.ok(!fs.existsSync(file));assert.equal(dialogCalls,2);
 console.log(native?'PASS CLEANER NATIVE DIALOG: Windows displayed the permanent-delete prompt; native Cancel kept the reviewed file and native Delete selected removed only that fixture.':'PASS CLEANER WINDOWS IPC: verified default Cancel and two modeled dialog decisions against real Windows file I/O; Cancel kept the fixture and explicit confirmation removed only that fixture.');
 // Electron may hold profile caches open until it exits. The outer runner owns cleanup.
 app.exit(0);
}).catch(e=>{console.error('Native cleaner dialog failed: '+e.message);app.exit(1);});
setTimeout(()=>{console.error('Native cleaner dialog timed out');app.exit(1);},52000).unref();
