Var IslandPreviousStartup
Var IslandStartupCheckbox

!define ISLAND_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define ISLAND_RUN_VALUE "IslandRebuild"

!macro IslandStartupFunctions
LangString IslandStartupLabel 2052 "登录 Windows 时启动 Afloat Island"
LangString IslandStartupLabel 1033 "Start Afloat Island when I sign in to Windows"
LangString IslandStartupError 2052 "无法设置开机自启动。安装已完成，可在应用的「设置 → 通用」中重试。"
LangString IslandStartupError 1033 "Could not configure startup. Installation is complete. You can retry in Settings → General."

Function IslandRememberStartup
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" ""
  ReadRegStr $1 HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${If} $0 != ""
  ${AndIf} $1 == '$\"$0\${MAINBINARYNAME}.exe$\"'
    StrCpy $IslandPreviousStartup $1
  ${EndIf}
FunctionEnd

Function IslandWriteStartup
  StrCpy $0 '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
  StrLen $1 $0
  ${If} $1 > 259
    MessageBox MB_ICONEXCLAMATION|MB_OK "$(IslandStartupError)" /SD IDOK
    Return
  ${EndIf}
  ClearErrors
  WriteRegStr HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION|MB_OK "$(IslandStartupError)" /SD IDOK
    ClearErrors
  ${EndIf}
FunctionEnd

Function IslandPreserveStartup
  ${If} $IslandPreviousStartup == ""
    Return
  ${EndIf}
  ReadRegStr $0 HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${If} $0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
    Return
  ${EndIf}
  ; The previous uninstall may have removed our entry. Preserve unrelated entries.
  ${If} $0 == ""
  ${OrIf} $0 == $IslandPreviousStartup
    Call IslandWriteStartup
  ${EndIf}
FunctionEnd

Function IslandShowStartup
  ${If} ${RebootFlag}
    Return
  ${EndIf}
  ReadRegStr $0 HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${If} $0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
    Return
  ${EndIf}
  ${NSD_CreateCheckbox} 120u 137u 195u 18u "$(IslandStartupLabel)"
  Pop $IslandStartupCheckbox
  SetCtlColors $IslandStartupCheckbox "" "${MUI_BGCOLOR}"
FunctionEnd

Function IslandApplyStartup
  ${If} $IslandStartupCheckbox != ""
  ${AndIf} $IslandStartupCheckbox != "error"
    ${NSD_GetState} $IslandStartupCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      Call IslandWriteStartup
    ${EndIf}
  ${EndIf}
FunctionEnd
!macroend
