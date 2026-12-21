'use strict';
const assert=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const progress=require('../lib/native-progress');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');
app.whenReady().then(async()=>{
  const w=new BrowserWindow({width:320,height:180,show:true});
  try{
    await w.loadURL('about:blank');
    const apply=w.setProgressBar.bind(w), calls=[];
    const window={isDestroyed:()=>w.isDestroyed(),setProgressBar(v,o){apply(v,o);calls.push([v,o.mode]);}};
    const state=progress.create(()=>window);
    const scan=state.begin(1), update=state.begin(2);
    update.set(42,100);update.done();scan.done();
    assert.deepEqual(calls,[[2,'indeterminate'],[0.42,'normal'],[2,'indeterminate'],[-1,'none']]);
    console.log('PASS NATIVE TASKBAR API: actual Windows Electron accepted all four progress transitions; taskbar pixels not checked.');
  }finally{w.destroy();}
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('Taskbar smoke timed out');app.exit(1);},25000).unref();
