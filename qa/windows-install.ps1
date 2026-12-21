$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$failed=@()
foreach($test in @('windows-cleaner-dialog.ps1','windows-0320-electron.ps1','windows-installer-upgrade.ps1')) {
  Write-Host "TWEAKS_0320_QA_START=$test"
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot $test)
  if($LASTEXITCODE -ne 0){$failed+=@($test);Write-Host "TWEAKS_0320_QA_FAIL=$test"}
  else{Write-Host "TWEAKS_0320_QA_PASS=$test"}
}
$native=Get-Content -Raw -LiteralPath (Join-Path $env:RUNNER_TEMP 'tweaks-0320-native.json') | ConvertFrom-Json
foreach($test in @('windows-0320-ntfs.cjs','windows-0320-settings.cjs')) {
  if($native.$test -ne $true){$failed+=@($test)}
}
if($failed.Count -gt 0){throw ('Failed Windows QA checks: '+($failed -join ', '))}
Write-Host 'PASS TWEAKS 0.3.20 WINDOWS QA: no setup file or test artifact was uploaded.'
