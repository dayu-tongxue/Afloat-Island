$Config = "src-tauri/tauri.full-release.conf.json"
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$target = 'x86_64-pc-windows-msvc'
# Tauri's NSIS generator sizes the native targets declared by Cargo.
if ($Config -like '*full-release*') {
    cargo build --locked --manifest-path src-tauri/Cargo.toml --release --target $target --features phone-worker --bin island-phone-transfer --bin island-translation
    if ($LASTEXITCODE -ne 0) { throw 'Native plugin worker build failed.' }
}
node node_modules/@tauri-apps/cli/tauri.js build --bundles nsis --target $target --config $Config
if ($LASTEXITCODE -ne 0) { throw 'Tauri installer build failed.' }

$targetRoot = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $PWD "src-tauri/target" }
$release = Join-Path $targetRoot "$target/release"
$nsis = Join-Path $release 'nsis/x64'
$source = Join-Path $nsis 'installer.nsi'
$script = (Get-Content -Raw -LiteralPath $source).Replace("`r`n", "`n")
$startup = Join-Path $PWD 'src-tauri/nsis/startup.nsh'
$upgrade = Join-Path $PWD 'src-tauri/nsis/upgrade.nsh'
$closeScript = Join-Path $PWD 'src-tauri/nsis/close-running.ps1'
$closeInclude = Join-Path $PWD 'src-tauri/nsis/close-running.nsh'
# Keep the legacy registry identities even when the product display name changes.
$changes = [ordered]@{
    '!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"' = '!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Island Rebuild"'
    '!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"' = '!define MANUPRODUCTKEY "${MANUKEY}\Island Rebuild"'
    'Var ReinstallPageCheck' = "!include `"$upgrade`"`nVar ReinstallPageCheck"
    'Function PageReinstall' = @'
Function PageReinstall
  ${If} $IslandUpgradeMode != ""
    Call IslandShowUpgrade
    Return
  ${EndIf}
'@
    'Function PageLeaveReinstall' = @'
Function PageLeaveReinstall
  ${If} $IslandUpgradeMode != ""
    Return
  ${EndIf}
'@
    "FunctionEnd`n`n`nSection EarlyChecks" = "  Call IslandDetectUpgrade`nFunctionEnd`n`n`nSection EarlyChecks"
    "!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive`n!insertmacro MUI_PAGE_WELCOME" = "!define MUI_PAGE_CUSTOMFUNCTION_PRE IslandSkipUpgradePages`n!insertmacro MUI_PAGE_WELCOME"
    "!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive`n!insertmacro MUI_PAGE_DIRECTORY" = "!define MUI_PAGE_CUSTOMFUNCTION_PRE IslandSkipUpgradePages`n!insertmacro MUI_PAGE_DIRECTORY"
    '!insertmacro MUI_PAGE_INSTFILES' = @"
!include "$startup"
!insertmacro IslandStartupFunctions
!define ISLAND_CLOSE_HELPER "$closeScript"
!include "$closeInclude"
Page custom IslandShowStartup IslandRememberChoice
!insertmacro MUI_PAGE_INSTFILES
"@
    '!insertmacro NSIS_HOOK_PREINSTALL' = "Call IslandEnsureClosed`n    !insertmacro NSIS_HOOK_PREINSTALL"
    'Function .onInit' = "Function .onInit`n  Call IslandRememberStartup"
    '!insertmacro NSIS_HOOK_POSTINSTALL' = "!insertmacro NSIS_HOOK_POSTINSTALL`n    Call IslandApplyStartup"
}
foreach ($anchor in $changes.Keys) {
    $pattern = '(?m)^[ \t]*' + [regex]::Escape($anchor) + '[ \t]*\r?$'
    if ([regex]::Matches($script, $pattern).Count -ne 1) {
        throw "Unexpected Tauri installer template: $anchor"
    }
    $replacement = $changes[$anchor]
    $script = [regex]::Replace($script, $pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($match) $replacement })
}
$installAnchor = '!insertmacro CheckIfAppIsRunning "${MAINBINARYNAME}.exe" "${PRODUCTNAME}"' + "`n`n  ; Copy main executable`n  File"
if ([regex]::Matches($script, [regex]::Escape($installAnchor)).Count -ne 1) {
    throw 'Unexpected Tauri program installation section.'
}
$script = $script.Replace($installAnchor, "Call IslandRemovePreviousVersion`n`n  ; Copy main executable`n  File")
$custom = Join-Path $nsis 'installer-startup.nsi'
$script.Replace('!define OUTFILE "nsis-output.exe"', '!define OUTFILE "nsis-startup.exe"') |
    Set-Content -LiteralPath $custom -Encoding utf8BOM

$makensis = Join-Path $targetRoot '.tauri/NSIS/makensis.exe'
Push-Location $nsis
try {
    & $makensis /V2 $custom
    if ($LASTEXITCODE -ne 0) { throw 'Startup installer build failed.' }
} finally {
    Pop-Location
}

$version = (Get-Content -Raw src-tauri/tauri.conf.json | ConvertFrom-Json).version
$bundle = Join-Path $release 'bundle/nsis'
$full = if ($Config -match '(phone|full)-release') { '-Full' } else { '' }
$output = Join-Path $bundle "Afloat-Island-$version$full-x64-Setup.exe"
Copy-Item -LiteralPath (Join-Path $nsis 'nsis-startup.exe') -Destination $output -Force
Get-FileHash -LiteralPath $output -Algorithm SHA256





