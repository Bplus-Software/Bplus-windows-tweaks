$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$electron=Join-Path (Get-Location).Path 'node_modules\electron\dist\electron.exe'
$root=Join-Path $env:RUNNER_TEMP ('TweaksElectron0321QA-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
 $out=Join-Path $root 'out.txt';$err=Join-Path $root 'err.txt'
 $p=Start-Process -FilePath $electron -ArgumentList 'test/cleaner-advanced-ui.js' -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
 $log=Get-Content -Raw -LiteralPath $out
 Write-Output $log;Get-Content -LiteralPath $err
 if($p.ExitCode -ne 0 -or $log -notmatch 'PASS actual Electron:'){throw 'Electron regression failed'}
 Write-Host 'LIMIT: Cleaner modal decisions were simulated at the native dialog boundary; no interactive Windows 11 click or rendering check.'
} finally{Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue}
