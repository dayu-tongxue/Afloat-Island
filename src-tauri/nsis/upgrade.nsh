Var IslandInstalledVersion
Var IslandInstalledDirectory
Var IslandUpgradeMode

LangString IslandUpgradeTitle 2052 "升级 Afloat Island"
LangString IslandUpgradeTitle 1033 "Upgrade Afloat Island"
LangString IslandRepairTitle 2052 "修复 Afloat Island"
LangString IslandRepairTitle 1033 "Repair Afloat Island"
LangString IslandUpgradeDescription 2052 "将自动卸载旧版程序并安装新版，保留用户数据、插件和开机自启动设置。"
LangString IslandUpgradeDescription 1033 "The old program will be removed and the new version installed automatically. Your data, plugins and startup preferences will be preserved."
LangString IslandRepairDescription 2052 "将重新安装当前版本，保留用户数据、插件和开机自启动设置。"
LangString IslandRepairDescription 1033 "The current version will be reinstalled. Your data, plugins and startup preferences will be preserved."
LangString IslandUpgradeButton 2052 "立即升级"
LangString IslandUpgradeButton 1033 "Upgrade now"
LangString IslandRepairButton 2052 "立即修复"
LangString IslandRepairButton 1033 "Repair now"
LangString IslandUpgradeBlocked 2052 "无法升级：已安装更高版本，或无法识别旧版本。请使用相应版本或更新的安装包。"
LangString IslandUpgradeBlocked 1033 "Upgrade blocked: a newer or unrecognized version is installed. Use the matching or a newer installer."
LangString IslandUpgradeInvalid 2052 "旧版安装信息不完整或卸载程序缺失。请先修复旧版安装，再运行本安装包。"
LangString IslandUpgradeInvalid 1033 "The previous installation information or uninstaller is missing. Repair the previous installation and retry."
LangString IslandUpgradeFailed 2052 "旧版卸载未成功，已停止升级。请检查旧版是否仍在运行，再重新运行安装包。用户数据保留。"
LangString IslandUpgradeFailed 1033 "The previous version could not be removed. Upgrade stopped. Check that the old app is closed and retry. Your data is preserved."

Function IslandDetectUpgrade
  ReadRegStr $0 HKCU "${UNINSTKEY}" "UninstallString"
  ReadRegStr $IslandInstalledVersion HKCU "${UNINSTKEY}" "DisplayVersion"
  ${If} $0 == ""
  ${AndIf} $IslandInstalledVersion == ""
    Return
  ${EndIf}
  ReadRegStr $IslandInstalledDirectory HKCU "${MANUPRODUCTKEY}" ""
  ${If} $IslandInstalledDirectory == ""
  ${OrIf} $0 != '$\"$IslandInstalledDirectory\uninstall.exe$\"'
  ${OrIf} $IslandInstalledVersion == ""
    MessageBox MB_ICONSTOP|MB_OK "$(IslandUpgradeInvalid)" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}

  nsis_tauri_utils::SemverCompare "${VERSION}" $IslandInstalledVersion
  Pop $0
  ${If} $0 == 1
    StrCpy $IslandUpgradeMode "upgrade"
  ${ElseIf} $0 == 0
    StrCpy $IslandUpgradeMode "repair"
  ${Else}
    MessageBox MB_ICONSTOP|MB_OK "$(IslandUpgradeBlocked)" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  StrCpy $INSTDIR $IslandInstalledDirectory
FunctionEnd

Function IslandSkipUpgradePages
  ${If} $IslandUpgradeMode != ""
    Abort
  ${EndIf}
  Call SkipIfPassive
FunctionEnd

Function IslandShowUpgrade
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${If} $IslandUpgradeMode == "repair"
    !insertmacro MUI_HEADER_TEXT "$(IslandRepairTitle)" "$(IslandRepairDescription)"
    StrCpy $1 "$(IslandRepairDescription)"
    StrCpy $2 "$(IslandRepairButton)"
  ${Else}
    !insertmacro MUI_HEADER_TEXT "$(IslandUpgradeTitle)" "$(IslandUpgradeDescription)"
    StrCpy $1 "$(IslandUpgradeDescription)"
    StrCpy $2 "$(IslandUpgradeButton)"
  ${EndIf}
  ${NSD_CreateLabel} 0 8u 100% 18u "$IslandInstalledVersion  →  ${VERSION}"
  Pop $0
  ${NSD_CreateLabel} 0 34u 100% 40u "$IslandInstalledDirectory"
  Pop $0
  ${NSD_CreateLabel} 0 80u 100% 50u "$1"
  Pop $0
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$2"
  nsDialogs::Show
FunctionEnd

; Run only after the installer enters the install section and completes preflight.
Function IslandRemovePreviousVersion
  ${If} $IslandUpgradeMode != "upgrade"
    Return
  ${EndIf}
  ReadRegStr $0 HKCU "${UNINSTKEY}" "UninstallString"
  ${If} $INSTDIR != $IslandInstalledDirectory
  ${OrIf} $0 != '$\"$IslandInstalledDirectory\uninstall.exe$\"'
  ${OrIfNot} ${FileExists} "$IslandInstalledDirectory\uninstall.exe"
    MessageBox MB_ICONSTOP|MB_OK "$(IslandUpgradeInvalid)" /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  DetailPrint "Removing Afloat Island $IslandInstalledVersion (preserving data)"
  ClearErrors
  ExecWait '"$IslandInstalledDirectory\uninstall.exe" /S /UPDATE _?=$IslandInstalledDirectory' $0
  ${If} ${Errors}
  ${OrIf} $0 != 0
  ${OrIf} ${FileExists} "$IslandInstalledDirectory\${MAINBINARYNAME}.exe"
    MessageBox MB_ICONSTOP|MB_OK "$(IslandUpgradeFailed)" /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
FunctionEnd
