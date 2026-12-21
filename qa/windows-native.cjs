'use strict';
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path');
assert.equal(process.platform,'win32');assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(require('../package.json').version,'0.3.20');
const result={};
for(const test of ['windows-0320-ntfs.cjs','windows-0320-settings.cjs']){
  const child=spawnSync(process.execPath,[path.join(__dirname,test)],{stdio:'inherit',timeout:130000});
  result[test]=child.status===0;
  if(!result[test])console.error(`FAIL native QA: ${test} (exit ${child.status})`);
}
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'tweaks-0320-native.json'),JSON.stringify(result));
console.log('Native checks recorded. The final QA step evaluates them alongside the installer and Electron checks.');
