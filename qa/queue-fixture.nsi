Unicode true
Name 'Synthetic Tweaks QA disposable fixture'
OutFile '${OUTFILE}'
RequestExecutionLevel user
SilentInstall silent
Section
  DeleteRegKey HKCU 'Software\Microsoft\Windows\CurrentVersion\Uninstall\BplusTweaksQADisposable318'
  IfErrors 0 +2
  SetErrorLevel 1
SectionEnd
