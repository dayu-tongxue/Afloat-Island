# PowerShell 7, Windows x64. Read-only preflight.
$ErrorActionPreference = 'Stop'
$missing = [Collections.Generic.List[string]]::new()
function Test-Requirement($ok,$name,$fix) {
    if ($ok) { Write-Host "[OK] $name" }
    else { $missing.Add($name); Write-Warning "$name — $fix" }
}
Test-Requirement ($IsWindows -and [Environment]::Is64BitOperatingSystem -and $env:PROCESSOR_ARCHITECTURE -eq 'AMD64') 'Windows x64' '请在 Windows x64 中运行'
Test-Requirement ($PSVersionTable.PSVersion.Major -ge 7) 'PowerShell 7' '安装 PowerShell 7，使用 pwsh'
foreach ($cmd in 'node','pnpm','rustup','rustc','cargo') {
    $found = Get-Command $cmd -ErrorAction SilentlyContinue
    $version = if ($found) { & $cmd --version 2>$null | Select-Object -First 1 }
    Test-Requirement ([bool]$version) "$cmd $version" '安装 Node 24 LTS、pnpm 11 和 Rust stable MSVC，重新打开终端'
}
if (Get-Command node -ErrorAction SilentlyContinue) {
    Test-Requirement ([int](node -p 'process.versions.node.split(".")[0]') -ge 22) 'Node >=22' '建议 Node 24 LTS'
}
if (Get-Command rustup -ErrorAction SilentlyContinue) {
    Test-Requirement ((rustup target list --installed) -contains 'x86_64-pc-windows-msvc') 'Rust MSVC' 'rustup target add x86_64-pc-windows-msvc'
}
$vs = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
Test-Requirement ((Test-Path $vs) -and [bool](& $vs -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)) 'Visual C++' '安装 Visual Studio Build Tools 的使用 C++ 的桌面开发'
$kits = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' -ErrorAction SilentlyContinue).KitsRoot10
Test-Requirement ($kits -and (Test-Path "$kits\Lib\*\um\x64\kernel32.lib") -and (Test-Path "$kits\bin\*\x64\rc.exe")) 'Windows SDK' '安装 Windows 10/11 SDK'
$wv = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\*','HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\*' -ErrorAction SilentlyContinue | Where-Object { $_.name -like '*WebView2*' -and $_.pv }
Test-Requirement ([bool]$wv) 'WebView2' '安装 Microsoft Edge WebView2 Runtime'
foreach ($file in 'pnpm-lock.yaml','src-tauri/Cargo.lock','scripts/build-installer.ps1','release-resources/*Phone*.island-plugin','release-resources/*Translation*.island-plugin','release-resources/*Link*.island-plugin','release-resources/*traffic*.island-plugin') {
    Test-Requirement (Test-Path "$PSScriptRoot/../$file") $file '重新解压完整开发包'
}
if ($missing.Count) {exit 1}
'环境预检通过。首次构建仍需联网下载依赖及 NSIS 工具。'
