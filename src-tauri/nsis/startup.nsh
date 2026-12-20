Var IslandPreviousStartup
Var IslandStartupCheckbox
Var IslandStartupChoice

!define ISLAND_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define ISLAND_RUN_VALUE "IslandRebuild"

!macro IslandStartupFunctions
LangString IslandStartupTitle 2052 "安装选项"
LangString IslandStartupTitle 1033 "Installation options"
LangString IslandStartupDescription 2052 "确认安装目录和开机自启动选项。"
LangString IslandStartupDescription 1033 "Confirm the destination and startup preference."
LangString IslandStartupLabel 2052 "开机时自动启动 Afloat Island"
LangString IslandStartupLabel 1033 "Start Afloat Island when I sign in to Windows"
LangString IslandStartupError 2052 "无法设置开机自启动。安装已完成，可在应用的「设置 → 通用」中重试。"
LangString IslandStartupError 1033 "Could not configure startup. Installation is complete. You can retry in Settings → General."

Function IslandRememberStartup
  StrCpy $IslandStartupChoice ${BST_UNCHECKED}
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" ""
  ReadRegStr $1 HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${If} $0 != ""
  ${AndIf} $1 == '$\"$0\${MAINBINARYNAME}.exe$\"'
    StrCpy $IslandPreviousStartup $1
    StrCpy $IslandStartupChoice ${BST_CHECKED}
  ${EndIf}
FunctionEnd

Function IslandShowStartup
  IfSilent skip_startup_page
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(IslandStartupTitle)" "$(IslandStartupDescription)"
  ${NSD_CreateLabel} 0 6u 100% 45u "$INSTDIR"
  Pop $0
  ${NSD_CreateCheckbox} 0 64u 100% 18u "$(IslandStartupLabel)"
  Pop $IslandStartupCheckbox
  ${NSD_SetState} $IslandStartupCheckbox $IslandStartupChoice
  nsDialogs::Show
  Return
  skip_startup_page:
  Abort
FunctionEnd

Function IslandRememberChoice
  ${NSD_GetState} $IslandStartupCheckbox $IslandStartupChoice
FunctionEnd

Function IslandApplyStartup
  StrCpy $2 '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
  ReadRegStr $0 HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${If} $IslandStartupChoice == ${BST_CHECKED}
    StrLen $1 $2
    ${If} $1 > 259
      MessageBox MB_ICONEXCLAMATION|MB_OK "$(IslandStartupError)" /SD IDOK
      Return
    ${EndIf}
    ClearErrors
    WriteRegStr HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}" "$2"
  ${ElseIf} $0 == $2
  ${OrIf} $0 == $IslandPreviousStartup
    ${If} $0 == ""
      Return
    ${EndIf}
    ClearErrors
    DeleteRegValue HKCU "${ISLAND_RUN_KEY}" "${ISLAND_RUN_VALUE}"
  ${Else}
    Return
  ${EndIf}
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION|MB_OK "$(IslandStartupError)" /SD IDOK
    ClearErrors
  ${EndIf}
FunctionEnd
!macroend
