$ErrorActionPreference='Stop'
Write-Output 'This is a source-only cleaner coverage audit against disposable fixtures, not an installer check.'
$env:BPLUS_CLEANER_QA_DISPOSABLE='1'
node qa/windows-cleaner-coverage.js
if($LASTEXITCODE -ne 0){throw "Native cleaner smoke exited $LASTEXITCODE"}
