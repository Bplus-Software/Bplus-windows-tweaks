$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Native($File, $Arguments) {
  & $File @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Native command returned $LASTEXITCODE" }
}
function Setup($Path) {
  $p = Start-Process -FilePath $Path -ArgumentList '/S' -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "Installer exit $($p.ExitCode)" }
}
function ColdStart($Exe) {
  $p=Start-Process -FilePath $Exe -ArgumentList ('--user-data-dir="'+(Join-Path $env:RUNNER_TEMP 'tweaks-ci-profile')+'"') -PassThru
  try { Start-Sleep -Seconds 5; $p.Refresh(); if($p.HasExited){throw "App quit on cold start with $($p.ExitCode)"} }
  finally { if(!$p.HasExited){$null=$p.CloseMainWindow(); if(!$p.WaitForExit(7000)){ $p.Kill();$p.WaitForExit() } } }
}
Native 'node.exe' @('test/tune-win.js')
$root=Join-Path $env:LOCALAPPDATA 'TweaksCiInstallFixture'
New-Item -ItemType Directory -Path $root | Out-Null
$setup = Join-Path $root 'ci-0.3.14.exe'
$prev = Join-Path $root 'ci-0.3.13.exe'
$dest = Join-Path $env:ProgramFiles 'Bplus Software\B+ Windows Tweaks'
$exe = Join-Path $dest 'B+ Windows Tweaks.exe'
if(Test-Path -LiteralPath $dest){throw 'Clean runner prerequisite failed'}
Native 'npx.cmd' @('electron-builder','--win','dir','--x64','--publish','never')
Native 'node.exe' @('tools/seticon.js')
$checkApps=@'
const assert=require('node:assert/strict');
require('./lib/apps').list().then(r => { assert.ok(Array.isArray(r) && r.length > 0, JSON.stringify(r)); console.log('PASS installed-app inventory read from the actual Windows Registry:', r.length); }).catch(e => { console.error(e); process.exitCode=1; });
'@
$checkApps | node.exe
if ($LASTEXITCODE -ne 0) { throw 'Windows installed programs list failed' }

if (!(Test-Path -LiteralPath (Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'))) { Native 'choco.exe' @('install','nsis','--yes','--no-progress') }
$nsis = Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'
if (!(Test-Path -LiteralPath $nsis)) { $nsis=(Get-Command makensis.exe -ErrorAction Stop).Source }
$inputDir=[IO.Path]::GetFullPath((Join-Path (Get-Location) 'dist\win-unpacked'))
Push-Location build
try { Native $nsis @("/DSRC=$inputDir","/DOUTFILE=$setup",'/DVERSION=0.3.14','/DCOMPRESSOR=/SOLID zlib','installer.nsi') } finally { Pop-Location }
Setup $setup
if((Get-Item -LiteralPath $exe).VersionInfo.FileVersion -notlike '0.3.14*'){throw '0.3.14 exe version not present'}
ColdStart $exe
Write-Host 'PASS actual Windows Server clean install and cold process launch (no normal UAC)'
Setup (Join-Path $dest 'Uninstall.exe')
if(Test-Path -LiteralPath $exe){throw 'Clean uninstall left the installed binary'}
Invoke-WebRequest -UseBasicParsing 'https://github.com/Bplus-Software/Bplus-windows-tweaks/releases/download/v0.3.13/Bplus-Windows-Tweaks-Setup-0.3.13.exe' -OutFile $prev
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $prev).Hash -ne '4fcaf011e3c948f4b7b639a2db87939071108dff6effbe229d24b8de227fdd3c'){throw 'Baseline checksum mismatch'}
Setup $prev
$pref=Join-Path $env:RUNNER_TEMP 'tweaks-ci-profile\settings.json'
$null=New-Item -ItemType Directory -Force -Path (Split-Path $pref)
[IO.File]::WriteAllText($pref,'{"autoCheck":false,"tray":false,"trayAsked":true,"theme":"light"}')
# Use the production checksum-and-launch helper without a public test release or a settings-button claim.
$env:TWEAKS_QA_INSTALLER=$setup
$env:TWEAKS_QA_INSTALLER_SHA=(Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash.ToLowerInvariant()
$runUpdater=@'
const assert=require('node:assert/strict'), u=require('./lib/updater');
(async()=>{
 const file=process.env.TWEAKS_QA_INSTALLER,sha=process.env.TWEAKS_QA_INSTALLER_SHA;
 const noLaunch=async()=>{throw Error('checksum refusal launched installer')};
 for(const hash of ['', 'a'.repeat(64)]) assert.equal((await u.installVerified({file,sha256:hash},{launch:noLaunch})).reason,'checksum');
 const ok=await u.installVerified({file,sha256:sha},{},1);assert.equal(ok.ok,true,JSON.stringify(ok));
 console.log('PASS Windows updater launch helper: refused missing/mismatched hash, then launched the exact same CI installer');
})().catch(e=>{console.error(e);process.exitCode=1});
'@
$runUpdater | node.exe
if ($LASTEXITCODE -ne 0) { throw 'Updater launch helper failed' }
for($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 1
  if((Test-Path -LiteralPath $exe) -and (Get-Item -LiteralPath $exe).VersionInfo.FileVersion -like '0.3.14*' -and !(Get-Process -Name 'ci-0.3.14' -ErrorAction SilentlyContinue)){ break }
}
# The updater asks Setup to relaunch the installed app. Stop only that exact test binary before an independent cold launch.
Get-Process -Name 'B+ Windows Tweaks' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | ForEach-Object { Stop-Process -Id $_.Id -ErrorAction SilentlyContinue }
if((Get-Item -LiteralPath $exe).VersionInfo.FileVersion -notlike '0.3.14*'){throw 'Upgrade did not replace version'}
if([IO.File]::ReadAllText($pref) -ne '{"autoCheck":false,"tray":false,"trayAsked":true,"theme":"light"}'){throw 'Upgrade changed the synthetic profile fixture'}
ColdStart $exe
Write-Host 'PASS actual 0.3.13 to 0.3.14 Windows Server upgrade, profile marker survived, cold launch'
$env:TWEAKS_QA_EXE=$exe
Native 'node.exe' @('qa/windows-boot-0313.cjs')
$verified=Join-Path (Get-Location) 'qa-verified'
$null=New-Item -ItemType Directory -Path $verified
Copy-Item -LiteralPath $setup -Destination (Join-Path $verified 'Bplus-Windows-Tweaks-Setup-0.3.14.exe')
[IO.File]::WriteAllText((Join-Path $verified 'SHA256SUMS-0.3.14.txt'), $env:TWEAKS_QA_INSTALLER_SHA + '  Bplus-Windows-Tweaks-Setup-0.3.14.exe' + [Environment]::NewLine)
Write-Host ('VERIFIED_INSTALLER_SHA256=' + $env:TWEAKS_QA_INSTALLER_SHA)
Write-Host 'NOT RUN: ordinary UAC, natural rollback failure, updater GUI and app Save prompt on x64 Windows 11.'
