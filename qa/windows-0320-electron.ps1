$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$electron=Join-Path (Get-Location).Path 'node_modules\electron\dist\electron.exe'
$root=Join-Path $env:RUNNER_TEMP ('TweaksElectronQA-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
  foreach($test in @('test/verified-ui.js','qa/windows-taskbar-smoke.cjs')) {
    $out=Join-Path $root 'out.txt';$err=Join-Path $root 'err.txt'
    $p=Start-Process -FilePath $electron -ArgumentList $test -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    $log=Get-Content -Raw -LiteralPath $out
    Write-Output $log;Get-Content -LiteralPath $err
    if($p.ExitCode -ne 0 -or $log -notmatch 'PASS '){throw "Electron test failed: $test"}
  }
} finally { Remove-Item -LiteralPath $root -Force -Recurse -ErrorAction SilentlyContinue }
