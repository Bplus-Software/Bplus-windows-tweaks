$ErrorActionPreference='Stop'
Write-Output '0.3.15 run is Startup source-only. No installer is built, published, downloaded or executed.'
$p=Start-Process -FilePath "$PWD\node_modules\electron\dist\electron.exe" -ArgumentList '--disable-gpu','qa/windows-startup-0315.cjs' -RedirectStandardOutput "$env:RUNNER_TEMP\startup-qa.txt" -RedirectStandardError "$env:RUNNER_TEMP\startup-qa-errors.txt" -PassThru
$null=$p.Handle # Retain a process handle so Windows PowerShell can read the exit code.
if(-not $p.WaitForExit(210000)){ $p.Kill(); throw 'Timed out running Electron Startup QA' }
Get-Content "$env:RUNNER_TEMP\startup-qa.txt"
Get-Content "$env:RUNNER_TEMP\startup-qa-errors.txt"
if($null -ne $p.ExitCode -and $p.ExitCode -ne 0){ throw "Electron Startup QA exited $($p.ExitCode)" }
if(-not (Select-String -Quiet -Path "$env:RUNNER_TEMP\startup-qa.txt" -Pattern 'PASS Windows Startup UI:')){throw 'Missing Windows Startup success assertion'}
if(-not (Select-String -Quiet -Path "$env:RUNNER_TEMP\startup-qa.txt" -Pattern "PASS fixture cleanup and native smoke completion")){throw "Missing cleanup/completion assertion"}
