'use strict';
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'tweaks-0322-boot-'));app.setPath('userData',root);
const cases=process.env.BOOT_FAST_CASE||'normal',ar=cases==='ar';
const file=n=>path.join(root,n),write=(n,v)=>fs.writeFileSync(file(n),JSON.stringify(v));
write('settings.json',{bootPopup:true,lang:ar?'ar':'en',autoCheck:false,tray:false});
const now=Date.now(),bootId=String(now-30000),other=['stale','relogin'].includes(cases);
write('boot-reading-history.json',[{id:String(now-86400000),secs:34,kind:'full'},{id:String(now-172800000),secs:36,kind:'full'},{id:String(now-259200000),secs:35,kind:'full'},{id:String(now-345600000),secs:12,kind:'hybrid'}]);
if(cases==='relogin')write('boot-popup-shown',{session:'S-1-5-5-0-41',bootId,launchBoot:now-os.uptime()*1000});
process.argv.push('--boot-popup');require('../lib/win').isWin=true;
app.getPreferredSystemLanguages=()=>[ar?'ar-EG':'en-US'];
const boot=require('../lib/boot');boot.logonId=async()=> 'S-1-5-5-0-42';
let bootReply,deviceReply,hwRead=false,readStarted=false;
const timings=[];const reading=new Promise(r=>{bootReply=r;});
boot.bootInfo=async()=>{readStarted=true;return reading;};boot.bootKind=async()=>cases==='hybrid'?'hybrid':'full';
require('../lib/boot-card').readDevice=async()=>new Promise(r=>{hwRead=true;deviceReply=r;});
require('../main');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<120;i++){const x=await fn();if(x)return x;await wait(50);}throw Error('Boot UI state timeout');}
(async()=>{
 await app.whenReady();const p=await until(()=>BrowserWindow.getAllWindows().find(w=>w.isVisible()));
 const js=s=>p.webContents.executeJavaScript(s);assert.ok(readStarted&&hwRead);
 assert.equal(await js("document.querySelector('#timed').hidden"),true);
 assert.match(await js("document.querySelector('#clock').textContent"),ar?/٩/:/9/);
 const trace=()=>JSON.parse(fs.readFileSync(file('boot-popup-status.json'),'utf8'));
 assert.equal(trace().phase,'shownPending');timings.push(trace().firstFrameMs);
 bootReply({bootId:cases==='stale'?String(now-900000):bootId,secs:27,mainSecs:18,postSecs:9});
 if(other){await until(()=>trace().phase==='shownNoReading');assert.equal(await js("document.querySelector('#timed').hidden"),true);}
 else{
  await until(async()=>!await js("document.querySelector('#timed').hidden"));
  assert.match(await js("document.querySelector('#seconds').textContent"),ar?/٢٧/:/27/);
  const before=await js("document.querySelector('#cpu').textContent");assert.equal(before,ar?'جارٍ القراءة…':'Reading…');
  timings.push(trace().readingMs);assert.ok(timings[1]>=timings[0]);
  if(cases==='hybrid'){assert.equal(await js("document.querySelector('#sample').textContent"),'');}
  else {await until(async()=>!!await js("document.querySelector('#sample').textContent"));assert.equal(await js("document.querySelector('#sample').textContent"),ar?'أسرع من المعتاد':'Faster than usual');}
  if(process.env.BOOT_SHOTS)await js(`document.querySelector('.brand').append(' · بيانات تجريبية');`);
  if(process.env.BOOT_SHOTS)fs.writeFileSync(path.join(process.env.BOOT_SHOTS,'tweaks-0322-boot-time-first.png'),(await p.capturePage()).toPNG());
  deviceReply({cpuMHz:3200,ramBytes:17179869184});await until(async()=>await js("document.querySelector('#cpu').textContent")!==before);
  assert.ok(await js("document.querySelector('#card').scrollHeight<=innerHeight"));
 }
 let traceAfter=trace();assert.equal(JSON.parse(fs.readFileSync(file('boot-popup-shown'),'utf8')).session,'S-1-5-5-0-42');
 console.log('PASS first frame and verified time are separate; before hardware; comparison scoped to boot kind; case:',cases,JSON.stringify(timings),traceAfter.phase);
 app.exit(0);
})().catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>app.exit(1),14000).unref();
