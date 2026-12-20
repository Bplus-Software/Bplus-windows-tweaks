$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or -not $env:RUNNER_TEMP){throw 'Requires an ephemeral GitHub-hosted Windows x64 runner'}
function Native($File,$Arguments){ & $File @Arguments; if($LASTEXITCODE -ne 0){throw "QA command failed with exit $LASTEXITCODE"} }
function Setup($Path){$p=Start-Process -FilePath $Path -ArgumentList '/S' -Wait -PassThru; if($p.ExitCode -ne 0){throw "Installer exited $($p.ExitCode)"}}
function IsVersion($Version){return (Test-Path -LiteralPath $exe) -and ((Get-Item -LiteralPath $exe).VersionInfo.FileVersion -like "$Version*") -and (Test-Path -LiteralPath (Join-Path $dest 'resources\app.asar'))}
function StopTestApp(){Get-Process -Name 'B+ Windows Tweaks' -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe} | ForEach-Object {Stop-Process -Id $_.Id -ErrorAction SilentlyContinue}}
function ColdLaunch(){
  $p=Start-Process -FilePath $exe -ArgumentList ('--user-data-dir="'+$profile+'"') -PassThru
  try{Start-Sleep -Seconds 7;$p.Refresh();if($p.HasExited){throw "Installed app exited during smoke: $($p.ExitCode)"}}
  finally{if(!$p.HasExited){$null=$p.CloseMainWindow();if(!$p.WaitForExit(6000)){$p.Kill();$p.WaitForExit()}}}
}
$repo=(Get-Location).Path
$root=Join-Path $env:RUNNER_TEMP ('Tweaks-QA-'+[guid]::NewGuid().ToString('N'))
$profile=Join-Path $root 'DisposableProfile'
$pref=Join-Path $profile 'settings.json'
$dest=Join-Path $env:ProgramFiles 'Bplus Software\B+ Windows Tweaks'
$exe=Join-Path $dest 'B+ Windows Tweaks.exe'
$uninstall=Join-Path $dest 'Uninstall.exe'
$setup=Join-Path $root 'Bplus-Windows-Tweaks-Setup-QA.exe'
$prev=Join-Path $root 'Bplus-Windows-Tweaks-Setup-baseline.exe'
$fixture=Join-Path $root 'SyntheticUninstaller.exe'
if(Test-Path -LiteralPath $dest){throw 'Runner already has a Tweaks installation; refusing test'}
$null=New-Item -ItemType Directory -Path $profile -Force
$settings='{"autoCheck":false,"tray":false,"trayAsked":true,"theme":"light"}'
[IO.File]::WriteAllText($pref,$settings)
try {
  Native 'npx.cmd' @('--no-install','electron-builder','--win','dir','--x64','--publish','never')
  Native 'node.exe' @('tools/seticon.js')
  $nsis=Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'
  if(-not(Test-Path -LiteralPath $nsis)){Native 'choco.exe' @('install','nsis','--yes','--no-progress')}
  if(-not(Test-Path -LiteralPath $nsis)){$nsis=(Get-Command makensis.exe -ErrorAction Stop).Source}
  Push-Location build
  try {Native $nsis @('/V2',('/DSRC='+ (Join-Path $repo 'dist\win-unpacked')),('/DOUTFILE='+$setup),'/DVERSION=0.3.18','/DCOMPRESSOR=/SOLID zlib','installer.nsi')}
  finally {Pop-Location}
  $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash.ToLowerInvariant()
  Write-Host "CI_BUILD_SHA256=$hash"
  Write-Host ('CI matches private installer bytes: '+($hash -eq '6cdf1059e9a16c54ef9b313b552234727583db790f814fd3eb9a831a5cfd2388'))
  Setup $setup
  if(-not(IsVersion '0.3.18')){throw 'Clean install output is not 0.3.18'}
  ColdLaunch
  Write-Host 'PASS native Windows silent clean install and installed executable cold-launch survival.'
  Setup $uninstall
  if(Test-Path -LiteralPath $exe){throw 'Uninstall left the installed binary'}
  Write-Host 'PASS native Windows uninstall on disposable VM.'
  Invoke-WebRequest -UseBasicParsing 'https://github.com/Bplus-Software/Bplus-windows-tweaks/releases/download/v0.3.17/Bplus-Windows-Tweaks-Setup-0.3.17.exe' -OutFile $prev
  if((Get-FileHash -Algorithm SHA256 -LiteralPath $prev).Hash -ne '369a6e5b4f594cd99d1673c62404f076a470927c04ddb23fbf9bba7dce0df691'){throw 'Published baseline SHA-256 mismatch'}
  Setup $prev
  if(-not(IsVersion '0.3.17')){throw 'Expected baseline 0.3.17 after install'}
  ColdLaunch
  [IO.File]::WriteAllText($pref,$settings)
  $env:TWEAKS_QA_SETUP=$setup
  $env:TWEAKS_QA_SETUP_SHA=$hash
  Native 'node.exe' @('qa/windows-updater.cjs')
  for($i=0;$i -lt 100;$i++){
    Start-Sleep -Seconds 1
    if((IsVersion '0.3.18') -and -not(Get-Process 'Bplus-Windows-Tweaks-Setup-0.3.18-QA' -ErrorAction SilentlyContinue)){break}
  }
  if(-not(IsVersion '0.3.18')){throw 'Updater did not upgrade to installed 0.3.18'}
  StopTestApp
  if([IO.File]::ReadAllText($pref) -ne $settings){throw 'Upgrade did not preserve the fixture profile'}
  ColdLaunch
  Write-Host 'PASS actual published 0.3.17 to CI 0.3.18 upgrade, synthetic settings preserved, post-upgrade cold launch.'
  Native $nsis @('/V2',('/DOUTFILE='+$fixture),'qa/queue-fixture.nsi')
  $env:TWEAKS_QA_FIXTURE=$fixture
  $stdout=Join-Path $root 'queue-out.txt'
  $stderr=Join-Path $root 'queue-err.txt'
  $runner=Start-Process -FilePath (Join-Path $repo 'node_modules\electron\dist\electron.exe') -ArgumentList 'qa/windows-queue.cjs' -Wait -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $queueLog=Get-Content -LiteralPath $stdout -Raw
  Write-Output $queueLog
  Get-Content -LiteralPath $stderr
  if($runner.ExitCode -ne 0 -or $queueLog -notmatch 'PASS Windows queue confirmation IPC:'){throw 'Synthetic queue native smoke did not pass'}
  Write-Host 'NOT TESTED: exact private installer unless hash matched, end-user Windows 11 dialog/UAC, battery hardware, live update discovery or manual update UI.'
} finally {
  StopTestApp
  if(Test-Path -LiteralPath $uninstall){try{Setup $uninstall}catch{Write-Warning 'Disposable VM uninstall cleanup did not finish'}}
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
