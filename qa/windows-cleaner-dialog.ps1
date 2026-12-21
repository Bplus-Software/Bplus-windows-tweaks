$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$root=Join-Path $env:RUNNER_TEMP ('TweaksCleanerDialogQA-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
 $env:TWEAKS_QA_DIALOG_ROOT=$root
 foreach($mode in @('ipc','native')) {
  $stdout=Join-Path $root ($mode+'-out.txt');$stderr=Join-Path $root ($mode+'-err.txt')
  $electronArgs=@('qa/windows-cleaner-dialog.cjs');if($mode -eq 'native'){$electronArgs+=@('--native-automation')}
  $runner=Start-Process -FilePath (Join-Path (Get-Location).Path 'node_modules\electron\dist\electron.exe') -ArgumentList $electronArgs -Wait -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $log=Get-Content -LiteralPath $stdout -Raw
  Write-Output $log;Get-Content -LiteralPath $stderr
  $marker=if($mode -eq 'native'){'PASS CLEANER NATIVE DIALOG:'}else{'PASS CLEANER WINDOWS IPC:'}
  if($runner.ExitCode -ne 0 -or $log -notmatch $marker){throw ('Cleaner dialog test did not pass: '+$mode)}
 }
}finally{Remove-Item Env:TWEAKS_QA_DIALOG_ROOT -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $root -Force -Recurse -ErrorAction SilentlyContinue}
