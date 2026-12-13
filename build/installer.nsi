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
!ifndef COMPRESSOR
  !define COMPRESSOR "/SOLID lzma"
!endif
SetCompressor ${COMPRESSOR}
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
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"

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
  ; Preserve an unresolved previous version. Never remove the current target to force a recovery rename.
  ${If} ${FileExists} "$INSTDIR.old"
    ${If} ${FileExists} "$INSTDIR"
      Goto recovery_unconfirmed
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR.old\${EXE}"
      Goto recovery_unconfirmed
    ${EndIf}
    ClearErrors
    Rename "$INSTDIR.old" "$INSTDIR"
    IfErrors recovery_unconfirmed 0
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      Goto recovery_unconfirmed
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\app.asar"
      Goto recovery_unconfirmed
    ${EndIf}
  ${EndIf}
  ; Unpack beside the live install. The recovery directory is never purged here.
  RMDir /r "$INSTDIR.new"
  ${If} ${FileExists} "$INSTDIR.new"
    Goto unpack_failed
  ${EndIf}
  CreateDirectory "$INSTDIR.new"
  SetOutPath "$INSTDIR.new"
  ClearErrors
  File /r "${SRC}\*.*"
  IfErrors unpack_failed 0
  ${IfNot} ${FileExists} "$INSTDIR.new\${EXE}"
    Goto unpack_failed
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR.new\resources\app.asar"
    Goto unpack_failed
  ${EndIf}
  WriteUninstaller "$INSTDIR.new\Uninstall.exe"
  IfErrors unpack_failed 0
  ; Do not close an arbitrary window or kill by image name. Old updater clients exit after launch; wait briefly before the swap.
  Sleep 2200
  SetOutPath "$TEMP"
  StrCpy $R7 0
  ClearErrors
  ${If} ${FileExists} "$INSTDIR"
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      Goto swap_failed
    ${EndIf}
    Rename "$INSTDIR" "$INSTDIR.old"
    IfErrors swap_failed 0
    StrCpy $R7 1
  ${EndIf}
  ClearErrors
  Rename "$INSTDIR.new" "$INSTDIR"
  IfErrors swap_back 0
  ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
    Goto recovery_unconfirmed
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\resources\app.asar"
    Goto recovery_unconfirmed
  ${EndIf}
  Goto swap_done
  swap_back:
    StrCmp $R7 1 0 swap_failed
    ClearErrors
    Rename "$INSTDIR.old" "$INSTDIR"
    IfErrors recovery_unconfirmed 0
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      Goto recovery_unconfirmed
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\app.asar"
      Goto recovery_unconfirmed
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR.old"
      Goto recovery_unconfirmed
    ${EndIf}
    RMDir /r "$INSTDIR.new"
    MessageBox MB_OK|MB_ICONSTOP "The upgrade did not complete. The previous installation folder was restored. Close Tweaks before trying again." /SD IDOK
    SetErrorLevel 1
    Abort
  recovery_unconfirmed:
    SetOutPath "$TEMP"
    MessageBox MB_OK|MB_ICONSTOP "The upgrade stopped because Setup could not confirm recovery. Any existing recovery copy has been kept. Do not remove it or retry until recovery is checked." /SD IDOK
    SetErrorLevel 1
    Abort
  swap_failed:
    SetOutPath "$TEMP"
    RMDir /r "$INSTDIR.new"
    MessageBox MB_OK|MB_ICONSTOP "Setup could not replace the installation folder. Close Tweaks before trying again." /SD IDOK
    SetErrorLevel 1
    Abort
  unpack_failed:
    SetOutPath "$TEMP"
    RMDir /r "$INSTDIR.new"
    MessageBox MB_OK|MB_ICONSTOP "The new files could not be prepared. Setup stopped before replacing the previous installation." /SD IDOK
    SetErrorLevel 1
    Abort
  swap_done:
  ; The candidate payload is verified in place. Only now retire the rollback folder.
  ${If} $R7 == 1
    RMDir /r "$INSTDIR.old"
  ${EndIf}
  ; Clean old right-click registrations only after the candidate is in place.
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\*\shell\BplusSecureWipe"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusForceDelete"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\BplusSecureWipe"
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
