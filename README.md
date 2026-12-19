# Afloat Island（一方浮屿）

Windows x64 桌面信息岛，提供待办、计时、音乐、AI 会话、剪贴板、文件中转和可安装插件。

- 将鼠标移到屏幕顶部的小岛可展开胶囊，点击查看详情。
- 在「设置 → 插件」选择插件包，确认安装。网络流量插件可选择在胶囊显示网速。
- 公开候选版使用 Windows 原生媒体会话，不提供网易云额外适配组件。覆盖升级不会主动卸载现有适配。
- 正式安装包通过预审后再分发。本地测试可运行构建生成的 x64 安装器；测试前退出旧版。

开发环境：Node.js、pnpm、PowerShell 7、Rust MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm check
node --test *.test.mjs
pnpm exec tauri dev
pnpm installer
```

Web 预览不提供原生功能。安装器输出位于 src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis。

本项目采用 GPL-3.0-only。本项目自有部分 Copyright (c) 2026 dayu-tongxue。

[第三方许可与来源](THIRD_PARTY_NOTICES.md)

## 第三方项目致谢

- Fly Island：Copyright (C) 2026 flyl1u and contributors，GPL-3.0。https://github.com/flyl1u/fly-island
- Atrium Desktop：Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors，MIT。https://github.com/wynter-yaxley/atrium-desktop

具体文件及核查状态见 THIRD_PARTY_NOTICES.md 和 docs/license-review.md。

6.1.5 素材生成与许可来源见 [素材来源](docs/assets-provenance.md) 和 [MPL 对应源码](docs/mpl-source-integrity.json)。对应源码须随同版本发布。

## 对应源码和品牌声明

6.1.6 修改日期：2026-12-18。发行时在同一 Release 附对应源码 ZIP 与 SHA-256；参见 [对应源码说明](licenses/SOURCE-AVAILABILITY.md)、[MPL 源码](licenses/MPL-SOURCE.md) 和 [品牌声明](licenses/BRAND-NOTICES.md)。
