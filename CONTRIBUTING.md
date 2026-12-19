# 贡献指南

Windows x64 开发环境要求 Node.js 24、pnpm 11、PowerShell 7、Rust MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

运行 pnpm install --frozen-lockfile、pnpm check、node --test *.test.mjs。
运行 pnpm exec tauri dev 启动桌面开发版，pnpm installer 构建安装器。
修改插件时保持 ID、数据兼容性和权限边界，更新测试与版本记录。
