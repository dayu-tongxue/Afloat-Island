# Afloat Island（一方浮屿）

<img src="src-tauri/icons/logo.png" width="96" alt="Afloat Island">

![Windows x64](https://img.shields.io/badge/Windows-x64-blue) ![Version](https://img.shields.io/badge/version-6.1.26-blue) ![License](https://img.shields.io/badge/license-GPL--3.0--only-green)

[下载测试版](https://github.com/dayu-tongxue/Afloat-Island/releases) · [问题反馈](https://github.com/dayu-tongxue/Afloat-Island/issues) · [用户交流群](docs/community.md) · [支持作者](docs/support.md)

## 界面预览

以下为 6.1.25 实际 Web 界面演示，原生插件及系统集成功能需在 Windows 安装版中体验。

| 第一阶段 | 第二阶段（空闲） |
| --- | --- |
| ![细线](docs/screenshots/island-line.png) | ![胶囊](docs/screenshots/island-capsule.png) |

<img src="docs/screenshots/island-panel.png" width="600" alt="第三阶段待办面板">

<img src="docs/screenshots/settings.png" width="650" alt="设置界面">

<img src="docs/screenshots/navigation.png" width="650" alt="导航模块设置">

## 功能与使用

Windows x64 桌面信息岛，提供待办、计时、音乐、AI 会话、剪贴板、文件中转和可安装插件。

- 将鼠标移到屏幕顶部的小岛可展开胶囊，点击查看详情。
- 在「设置 → 插件」选择插件包，确认安装。网络流量插件可选择在胶囊显示网速。
- 音乐优先使用 Windows 系统媒体会话，在缺少合适会话时保留网易云音乐和 QQ 音乐的窗口及辅助功能后备适配。相关平台许可待确认，详见服务许可核查。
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

6.1.26 修改日期：2026-12-20。发行时在同一 Release 附对应源码 ZIP 与 SHA-256；参见 [对应源码说明](licenses/SOURCE-AVAILABILITY.md)、[MPL 源码](licenses/MPL-SOURCE.md) 和 [品牌声明](licenses/BRAND-NOTICES.md)。

安装版首次启动自动检查随附插件，较旧官方版本自动升级，较新、自定义或已卸载插件保留。升级失败在设置 → 插件重试。

覆盖升级时，安装器识别旧版及目录，点击立即升级后自动卸载旧版程序文件并安装新版，保留用户数据。同版本可修复安装。

微信、QQ 仅显示通用消息提醒及时间。当前发布许可与品牌核查进展见 [第三方服务许可核查](docs/service-permission-review-6.1.16.md) 和 [软件名称及商标核查](docs/brand-review.md)。专项服务许可仍待确认。商标检索按开发者决定结束本轮核查。

源码对照、许可证清单和插件源码关系的最新结果见 [6.1.26 增量版权审计](docs/copyright-review-6.1.26.md)。


## 安装和数据

退出旧版后运行完整安装器。八个随附插件首次启动自动检查。用户 data 位于安装目录，退出软件后可复制备份。普通卸载保留 data。邮箱及翻译凭据换机需重新配置。详细说明见 [隐私说明](PRIVACY.md) 与 [插件开发规范](docs/native-plugin-development.md)。


