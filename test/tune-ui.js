'use strict';
// Use real Electron renderer and IPC entrypoints. Replace only the inputs with deliberately invented data.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('node:assert/strict');
const { tiles } = require('../lib/tune');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'tweaks-ui-'));
app.setPath('userData',root); fs.writeFileSync(path.join(root,'settings.json'),JSON.stringify({autoCheck:false,trayAsked:true}));
const errors = [];
app.on('web-contents-created',(_,wc) => wc.on('console-message',(_e,l,m) => { if(l>=3){errors.push(m);console.error('renderer console:',m);} }));
require('../main');
const wait = (ms=160) => new Promise(r=>setTimeout(r,ms));
const MB=1048576, GB=1024*MB;
const group = (name, size, p) => ({name,size:size*GB,path:'C:\\'+p});
const items = [group('Users',60,'Users'),group('Program Files',22,'Program Files'),group('Windows',12,'Windows'),group('Data',6,'Data')];
const sample = {
  'health:list': {drives:[{name:'Example SSD',type:'SSD',bus:'NVMe',size:1000*GB,health:'good',hours:2408,temp:36,wear:4},{name:'Example HDD',type:'HDD',bus:'SATA',size:2000*GB,health:'warning',hours:12600,temp:43},{name:'Example USB',type:'USB',size:256*GB,health:'unknown'}]},
  'map:volumes':{items:[{root:'C:\\',name:'Example'}]}, 'map:scan':{dir:'C:\\',items,tiles:tiles(items),total:100*GB,filesHere:0,other:0,partial:true,skipped:2},
  'startup:list':[], 'startup:suggest':[], 'startup:inventory':{tasks:[{name:'Sync Fixture',id:'\\Example\\Sync',logon:true,enabled:true}],services:[{name:'Fixture Updater',id:'fixture_updater',running:true,delayed:true},{name:'Example Service',id:'fixture_service',running:false}],phases:{secs:27,mainSecs:16,postSecs:11}},
  'reg:scan':{token:'fixture',partial:false,items:[{id:'1',name:'Example Reader',cat:'muicache',eligible:true,detail:'C:\\Users\\Example\\Reader.exe',key:'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache'},{id:'2',name:'Example Quick Launch',cat:'run_broken',eligible:true,detail:'C:\\Users\\Example\\Launch.exe',key:'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'},{id:'3',name:'Example shared component',cat:'shared_dlls',eligible:false,detail:'C:\\Example\\shared.dll',key:'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs'}]},
  'reg:backups':{items:[],legacy:0},'reg:clean':{error:'restorePointRequired'},
  'cl:scan':{byId:{oldUser:{token:'fixture',count:231,bytes:482*MB,recent:17,unreadable:0,protectedCount:0},thumbnails:{token:'second-fixture',count:0,bytes:0}}},'cl:files':{count:2,items:[{file:'C:\\Users\\Example\\AppData\\Local\\Temp\\fixture-1.tmp',bytes:500,modified:1000},{file:'C:\\Users\\Example\\AppData\\Local\\Temp\\fixture-2.tmp',bytes:721,modified:1000}]},
  'cl:commit':{result:{deleted:229,bytes:479*MB,changed:1,locked:1,missing:0,unreadable:0,protectedCount:0}}
};
app.whenReady().then(async () => {
  await wait(1300); const w = BrowserWindow.getAllWindows()[0]; const wc = w.webContents;
  const js = (x) => wc.executeJavaScript(x);
  const click = async (k) => { const command=`[...document.querySelectorAll('#main button')].find(b=>b.textContent===T(${JSON.stringify(k)})&&!b.disabled)`; for(let i=0;i<50;i++){if(await js('!!'+command)){await js(command+'.click()');await wait();return;}await wait(45);}throw Error('Unavailable action '+k+': '+await js("document.querySelector('#main').innerText")); };
  await js(`{ const fixture=${JSON.stringify(sample)}; window.__mock=(ch,...args)=>{ if(ch==='map:scan'&&args[0]!==fixture[ch].dir)return {...fixture[ch],dir:args[0],items:[],tiles:[],total:0,partial:false}; return fixture[ch] ?? null; }; state.boot.isWin=true; }`);
  const shot = async (file) => { if (process.env.TWEAKS_SHOTS) fs.writeFileSync(path.join(process.env.TWEAKS_SHOTS,file+'.png'),(await wc.capturePage()).toPNG()); };
  for (const [lang,theme,dims] of [['ar','dark',[1120,720]],['en','light',[900,600]]]) {
    w.setContentSize(...dims);
    await js(`state.boot.settings.lang=${JSON.stringify(lang)};state.boot.settings.theme=${JSON.stringify(theme)};applyLang();`);
    for (const [route, interaction] of [['health',null],['diskmap',null],['startup','twAdvanced'],['registry','scan'],['clean',null]]) {
      await js(`state.open={};go(${JSON.stringify(route)})`); await wait(); if(interaction) await click(interaction);
      assert.equal(await js("document.querySelector('#main').scrollWidth<=document.querySelector('#main').clientWidth+1"),true,`${lang} ${route} horizontal overflow`);
      assert.equal(await js("/tw[A-Z][a-z]+/.test(document.querySelector('#main').innerText)"),false,'no missing text: '+route);
      await shot('tweaks-0314-'+route+'-'+lang);
      if(route==='health') assert.equal(await js("document.querySelectorAll('.tw-panel').length"),3);
      if(route==='diskmap') { assert.equal(await js("document.querySelectorAll('.tw-map button').length"),4); await click('twMapList'); assert.equal(await js("document.querySelectorAll('.tw-items .tw-item').length"),4); }
      if(route==='startup') assert.equal(await js("document.querySelectorAll('.tw-items .tw-item').length"),3);
      if(route==='registry') {
        assert.deepEqual(await js("[...document.querySelectorAll('.tw-item input')].map(i=>i.checked)"),[false,false]);
        assert.equal(await js("document.querySelector('.tw-bar button').disabled"),true); await js("document.querySelector('.tw-item input').click()");
        await click('twRegReview'); assert.equal(await js("document.querySelector('#modal').hidden"),false);
        await js("document.querySelector('#modal button.danger').click()"); await wait();
        assert.equal(await js("document.querySelector('#main [role=alert]').textContent===T('restorePointRequired')"),true);
      }
      if(route==='clean') {
        assert.deepEqual(await js("[...document.querySelectorAll('[data-cl-option]')].map(i=>i.checked)"),[false,false,false]);
        await js("document.querySelector('[data-cl-option=oldUser]').click()");await click('clScan');
        await click('twTempFiles'); assert.equal(await js("document.querySelectorAll('.tw-panel .tw-item').length"),2);
        await click('clReview');
        assert.equal(await js("document.querySelector('#main [aria-live] b').textContent===T('twTempOutcome')"),true); await shot('tweaks-0314-clean-result-'+lang);
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('Real Electron renderer: five review paths in Arabic/dark and English/light, narrow layout; registry restore-point refusal and honest Temp result.'); app.exit(0);
}).catch(e=>{console.error(e); app.exit(1);});
setTimeout(()=>{console.error('UI timeout');app.exit(1);},30000).unref();
