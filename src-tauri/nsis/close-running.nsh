LangString IslandRunningQuestion 2052 "Afloat Island 正在运行。是否关闭软件并继续安装？"
LangString IslandRunningQuestion 1033 "Afloat Island is running. Close it and continue installation?"
LangString IslandForceQuestion 2052 "软件未正常退出。是否强制关闭并继续？尚未保存的内容可能丢失。"
LangString IslandForceQuestion 1033 "The app did not exit. Force close and continue? Unsaved changes may be lost."
LangString IslandCloseFailed 2052 "无法关闭目标安装目录中的软件。请从系统托盘退出 Afloat Island 后重试。"
LangString IslandCloseFailed 1033 "Could not close the app in the target folder. Exit Afloat Island from the tray and retry."

Function IslandRunCloseHelper
  Pop $1
  nsExec::ExecToStack /TIMEOUT=20000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\island-close.ps1" -Target "$INSTDIR\${MAINBINARYNAME}.exe" -Action "$1"'
  Pop $0
  Pop $1
FunctionEnd

Function IslandEnsureClosed
  island_close_retry_start:
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=island-close.ps1 "${ISLAND_CLOSE_HELPER}"
  SetOutPath "$INSTDIR"
  Push "detect"
  Call IslandRunCloseHelper
  ${If} $0 == 0
    Return
  ${EndIf}
  ${If} $0 != 10
    Goto island_close_failed
  ${EndIf}
  IfSilent island_close_failed
  ${If} $PassiveMode = 1
    Goto island_close_failed
  ${EndIf}
  MessageBox MB_ICONQUESTION|MB_YESNO "$(IslandRunningQuestion)" /SD IDNO IDYES island_close_try
  SetErrorLevel 1
  Abort
  island_close_try:
  Push "close"
  Call IslandRunCloseHelper
  ${If} $0 == 0
    Goto island_close_verify
  ${EndIf}
  ${If} $0 != 11
    Goto island_close_failed
  ${EndIf}
  MessageBox MB_ICONEXCLAMATION|MB_YESNO "$(IslandForceQuestion)" /SD IDNO IDYES island_close_force
  SetErrorLevel 1
  Abort
  island_close_force:
  Push "force"
  Call IslandRunCloseHelper
  ${If} $0 != 0
    Goto island_close_failed
  ${EndIf}
  island_close_verify:
  Push "detect"
  Call IslandRunCloseHelper
  ${If} $0 == 0
    Return
  ${EndIf}
  island_close_failed:
  MessageBox MB_ICONEXCLAMATION|MB_RETRYCANCEL "$(IslandCloseFailed)" /SD IDCANCEL IDRETRY island_close_retry
  SetErrorLevel 1
  Abort
  island_close_retry:
  Goto island_close_retry_start
FunctionEnd

