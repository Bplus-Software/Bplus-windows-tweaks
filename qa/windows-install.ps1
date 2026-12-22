$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64'){throw 'Requires a disposable Windows x64 GitHub runner'}
$failed=@()
foreach($test in @('windows-0322-electron.ps1','windows-installer-upgrade.ps1')){
 Write-Host "TWEAKS_0322_QA_START=$test"
 & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot $test)
 if($LASTEXITCODE -ne 0){$failed+=@($test);Write-Host "TWEAKS_0322_QA_FAIL=$test"}
 else{Write-Host "TWEAKS_0322_QA_PASS=$test"}
}
$native=Get-Content -Raw -LiteralPath (Join-Path $env:RUNNER_TEMP 'tweaks-0322-native.json') | ConvertFrom-Json
foreach($test in @('pnp','boot')){if($native.$test -ne $true){$failed+=@($test)}}
if($failed.Count -gt 0){throw ('Failed Windows QA checks: '+($failed -join ', '))}
Write-Host 'PASS scoped Tweaks 0.3.22 QA. No driver changes and no installer or artifact uploads.'
