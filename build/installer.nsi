Unicode true
!define APPNAME "B+ Windows Tweaks"
!define EXE "B+ Windows Tweaks.exe"
!define PUBLISHER "Bplus Software"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.bplussoftware.windowstweaks"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\Bplus Software\B+ Windows Tweaks"
InstallDirRegKey HKLM "Software\Bplus Software\B+ Windows Tweaks" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "${PUBLISHER}"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"

Function .onInit
  SetRegView 64
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "${APPNAME} needs 64-bit Windows 10 or 11."
    Abort
  ${EndIf}
FunctionEnd

Section "Install"
  SetRegView 64
  SetShellVarContext all
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 800
  ; right-click entries of versions before 0.3.4 (one per action) are removed on install/upgrade; the app writes the single "B+ Windows Tweaks" menu on its first start
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusSecureWipe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusSecureWipe"
  ; clean upgrade of program files only (user data lives in %APPDATA%)
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Bplus Software"
  CreateShortCut "$SMPROGRAMS\Bplus Software\${APPNAME}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}"
  WriteRegStr HKLM "Software\Bplus Software\B+ Windows Tweaks" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKLM "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKLM "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${UNKEY}" "EstimatedSize" "$0"
  ; silent update (from the in-app updater): start the app again
  ${GetParameters} $R0
  ${If} ${Silent}
    ${GetOptions} $R0 "--force-run" $R1
    ${IfNot} ${Errors}
      Exec '"$INSTDIR\${EXE}"'
    ${EndIf}
  ${EndIf}
SectionEnd

Section "Uninstall"
  SetRegView 64
  SetShellVarContext all
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  nsExec::Exec 'schtasks /Delete /TN "B+ Windows Tweaks Auto Clean" /F'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BplusWindowsTweaksBootPopup"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BplusWindowsTweaksTray"
  Sleep 500
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\Bplus Software\${APPNAME}.lnk"
  RMDir "$SMPROGRAMS\Bplus Software"
  RMDir /r "$INSTDIR"
  RMDir "$PROGRAMFILES64\Bplus Software"
  DeleteRegKey HKLM "${UNKEY}"
  DeleteRegKey HKLM "Software\Bplus Software\B+ Windows Tweaks"
  ; right-click entries (force delete, secure wipe) added for the current user
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusSecureWipe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusSecureWipe"
  ; the single sub-menu entry (0.3.4 and later)
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusTweaks"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusTweaks"
SectionEnd
