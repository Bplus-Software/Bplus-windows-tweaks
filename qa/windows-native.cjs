'use strict';
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(require('../package.json').version,'0.3.21');
const result={};
for(const [name,cmd,args] of [['folder',process.execPath,[path.join(__dirname,'windows-0320-ntfs.cjs')]],['volume','powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'windows-0321-disposable-volume.ps1')]]]){
  const p=spawnSync(cmd,args,{stdio:'inherit',timeout:180000});result[name]=p.status===0;
  if(!result[name])console.error(`FAIL native QA: ${name} (exit ${p.status})`);
}
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'tweaks-0321-native.json'),JSON.stringify(result));
console.log('Native checks recorded; final step evaluates them alongside the installer and Electron checks.');
