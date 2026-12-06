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
  ; Safety: the folder that is replaced must be an install folder of this app. A strange saved path (drive root, Program Files itself) is never used.
  StrCpy $R8 $INSTDIR "" -6
  ${If} $R8 != "Tweaks"
    StrCpy $INSTDIR "$PROGRAMFILES64\Bplus Software\B+ Windows Tweaks"
  ${EndIf}
  ; Recovery from an interrupted earlier install: the old program was moved aside but the new one never took its place.
  ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
  ${AndIf} ${FileExists} "$INSTDIR.old\${EXE}"
    RMDir /r "$INSTDIR"
    Rename "$INSTDIR.old" "$INSTDIR"
  ${EndIf}
  ; right-click entries of versions before 0.3.4 (one per action) are removed on install/upgrade; the app writes the single "B+ Windows Tweaks" menu on its first start
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusSecureWipe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusSecureWipe"
  ; STEP 1: unpack the new version next to the old one. The old program is not touched, so an interrupted or failed unpack leaves it working.
  RMDir /r "$INSTDIR.new"
  RMDir /r "$INSTDIR.old"
  CreateDirectory "$INSTDIR.new"
  SetOutPath "$INSTDIR.new"
  ClearErrors
  File /r "${SRC}\*.*"
  IfErrors unpack_failed 0
  ${IfNot} ${FileExists} "$INSTDIR.new\${EXE}"
    Goto unpack_failed
  ${EndIf}
  WriteUninstaller "$INSTDIR.new\Uninstall.exe"
  IfErrors unpack_failed 0
  ; STEP 2: only now close the app and swap the folders (two quick renames). If the swap fails, the old folder is put back.
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 800
  SetOutPath "$TEMP"
  ClearErrors
  ${If} ${FileExists} "$INSTDIR"
    Rename "$INSTDIR" "$INSTDIR.old"
    IfErrors swap_failed 0
  ${EndIf}
  Rename "$INSTDIR.new" "$INSTDIR"
  IfErrors swap_back 0
  ; STEP 3: the new version is in place; the old copy can go (user data lives in %APPDATA%)
  RMDir /r "$INSTDIR.old"
  Goto swap_done
  swap_back:
    ${If} ${FileExists} "$INSTDIR.old"
      Rename "$INSTDIR.old" "$INSTDIR"
    ${EndIf}
  swap_failed:
    RMDir /r "$INSTDIR.new"
    MessageBox MB_OK|MB_ICONSTOP "Could not replace the old version (a file is in use). Nothing was changed. Close the program and try again." /SD IDOK
    Abort
  unpack_failed:
    SetOutPath "$TEMP"
    RMDir /r "$INSTDIR.new"
    MessageBox MB_OK|MB_ICONSTOP "The files could not be unpacked (check the free disk space). The old version was not changed." /SD IDOK
    Abort
  swap_done:
  SetOutPath "$INSTDIR"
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
  RMDir /r "$INSTDIR.new"
  RMDir /r "$INSTDIR.old"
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
