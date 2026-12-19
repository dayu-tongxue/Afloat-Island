!macro IslandProbeLock FILE
  System::Call 'kernel32::CreateFileW(w "${FILE}", i 0x80000000, i 0, p 0, i 3, i 0x80, p 0) p.r0 ?e'
  Pop $1
  ${If} $0 != -1
    System::Call 'kernel32::CloseHandle(p r0)'
  ${ElseIf} $1 == 32
    MessageBox MB_ICONEXCLAMATION|MB_OK "Afloat Island is running. Exit it from the system tray and run the installer again." /SD IDOK
    Abort
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro IslandProbeLock "$LOCALAPPDATA\local.island.rebuild\library\instance.lock"
  !insertmacro IslandProbeLock "$INSTDIR\data\library\instance.lock"
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $0 "$INSTDIR"
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION|MB_OK "Choose an installation folder writable by your Windows account." /SD IDOK
    Abort
  ${EndIf}
  Delete "$0"
  ClearErrors
!macroend

!macro IslandMigrateShortcut OLD NEW
  !insertmacro IsShortcutTarget "${OLD}" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $0
  ${If} $0 = 1
    ${If} ${FileExists} "${NEW}"
      !insertmacro IsShortcutTarget "${NEW}" "$INSTDIR\${MAINBINARYNAME}.exe"
      Pop $0
      ${If} $0 = 1
        Delete "${OLD}"
      ${EndIf}
    ${Else}
      Rename "${OLD}" "${NEW}"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro IslandMigrateShortcut "$DESKTOP\Island Rebuild.lnk" "$DESKTOP\Afloat Island.lnk"
  !insertmacro IslandMigrateShortcut "$SMPROGRAMS\Island Rebuild.lnk" "$SMPROGRAMS\Afloat Island.lnk"
  !insertmacro IslandMigrateShortcut "$SMPROGRAMS\$AppStartMenuFolder\Island Rebuild.lnk" "$SMPROGRAMS\$AppStartMenuFolder\Afloat Island.lnk"
  ClearErrors
  FileOpen $0 "$INSTDIR\installed-mode" w
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION|MB_OK "Unable to configure local application data. Choose a writable installation folder." /SD IDOK
    Abort
  ${EndIf}
  FileClose $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\seed-bundled-plugins"
  Delete "$INSTDIR\installed-mode"
  RMDir "$INSTDIR"
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IslandRebuild"
  StrCmp $0 '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"' 0 island_startup_done
  ; Preserve the registration when the uninstaller is invoked in update mode.
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/UPDATE" $2
  IfErrors 0 island_startup_done
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IslandRebuild"
island_startup_done:
  ClearErrors
!macroend
