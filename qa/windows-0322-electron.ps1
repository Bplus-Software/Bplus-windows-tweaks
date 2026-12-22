$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$electron=Join-Path (Get-Location).Path 'node_modules\electron\dist\electron.exe'
$root=Join-Path $env:RUNNER_TEMP ('TweaksElectron0322QA-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
 $env:BOOT_FAST_CASE='ar'
 foreach($name in @('test/boot-fast-ui.js','test/driver-boot-round-ui.js')){
   $out=Join-Path $root 'out.txt';$err=Join-Path $root 'err.txt'
   $p=Start-Process -FilePath $electron -ArgumentList $name -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
   $log=Get-Content -Raw -LiteralPath $out
   Write-Output $log;Get-Content -LiteralPath $err
   if($p.ExitCode -ne 0 -or $log -notmatch 'PASS '){throw ('Electron regression failed: '+$name)}
 }
 Write-Host 'LIMIT: all UI boot readings, driver inventory and driver installation results were modeled. No driver download, installation or actual restart.'
} finally{Remove-Item Env:BOOT_FAST_CASE -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue}
