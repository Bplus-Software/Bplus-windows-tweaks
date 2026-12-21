$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$root=Join-Path $env:RUNNER_TEMP ('TweaksCleanerDialogQA-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
 $stdout=Join-Path $root 'out.txt';$stderr=Join-Path $root 'err.txt'
 $runner=Start-Process -FilePath (Join-Path (Get-Location).Path 'node_modules\electron\dist\electron.exe') -ArgumentList 'qa/windows-cleaner-dialog.cjs' -Wait -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
 $log=Get-Content -LiteralPath $stdout -Raw
 Write-Output $log;Get-Content -LiteralPath $stderr
 if($runner.ExitCode -ne 0 -or $log -notmatch 'PASS CLEANER NATIVE DIALOG:'){throw 'Cleaner dialog test did not pass'}
 Write-Host 'No installer built or uploaded; native smoke ran the reviewed source. No consumer Windows 11 coverage.'
}finally{Remove-Item -LiteralPath $root -Force -Recurse -ErrorAction SilentlyContinue}
