<div align="center">

<img src="src-tauri/icons/logo.png" width="88" alt="">

# Afloat Island · Windows 灵动岛

**一方浮屿 · 让信息浮于桌面，让专注回归自然。**

在 Windows 屏幕顶端，悬停看进度，滚轮切换，点开就能处理任务。

An open-source Dynamic Island for Windows with liquid glass, media controls, AI activity and extensible plugins.

<p>
  <img src="https://img.shields.io/badge/Windows-x64-367DB5?style=flat-square" alt="Windows x64">
  <img src="https://img.shields.io/badge/Beta-6.1.27-367DB5?style=flat-square" alt="6.1.27 Beta">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--only-485465?style=flat-square" alt="GPL-3.0-only"></a>
</p>

<a href="https://github.com/dayu-tongxue/Afloat-Island/releases"><img src="https://img.shields.io/badge/下载测试版-Windows%20x64-1675CE?style=for-the-badge" alt="首次公开测试 · Windows x64"></a>

[安装指南](#安装指南)　·　[问题反馈](https://github.com/dayu-tongxue/Afloat-Island/issues)　·　[用户交流群](docs/community.md)　·　[支持作者](docs/support.md)

**6.1.27 Beta · 首次公开测试**

<img src="docs/screenshots/island-full.png" width="680" alt="番茄钟宽面板，顶部完整展示 13 个分类入口">

<sub>八个随附插件已启用的界面演示 · 邮箱与消息共用入口</sub>

</div>

## 从一条细线到完整面板

<p align="center">
  <img src="docs/screenshots/island-line.png" alt="收起的细线" width="80" width="80">　→　
  <img src="docs/screenshots/island-capsule.png" alt="两项待办胶囊" width="170">　→　
  <a href="docs/screenshots/island-panel.png"><img src="docs/screenshots/island-panel.png" width="32%" alt="展开的面板"></a>
</p>

1. **细线**　平时收在屏幕顶端，移入鼠标即可展开。
2. **胶囊**　看一眼歌名、计时或提醒。有多项内容时，用滚轮切换。
3. **面板**　点击胶囊，回到上次打开的分类。右键逐级收起，重启后从首个可用分类开始。

## 日常使用

| 记录与整理 | 播放与提醒 |
| :--- | :--- |
| **待办与日记** · 安排今天的计划，回看过去的记录 | **音乐** · 查看歌名，控制支持的播放器 |
| **速记与链接** · 拖入一段文字，选择记下来或收藏网址 | **计时** · 在胶囊里查看剩余时间 |
| **剪贴板** · 找回刚才复制的内容 | **AI 会话** · 查看已启用来源的任务进展 |
| **文件中转** · 暂存文件，拖出时保留原件 | **网络流量** · 查看实时网速和每日用量 |

## 八个随附插件

首次启动自动检查随附插件。在 **设置 → 插件** 中可以停用、卸载或导入新版插件。

- **番茄钟、速记、链接收集**　安排专注与休息，随手记下想法和网址。
- **消息、邮箱**　微信和 QQ 只显示新消息提醒及时间。邮箱需单独配置账号和授权信息。
- **手机互传**　扫码后在电脑上确认配对。传输使用未加密的 HTTP，请仅在可信且设备互通的局域网中使用。
- **DeepSeek 翻译**　需自行配置 API Key。点击翻译会把原文发送给 DeepSeek，可能产生 API 费用。
- **网络流量**　可选在胶囊里显示上传和下载速度。

## 按你的习惯排列

在 **设置 → 导航模块** 拖动手柄调整顺序，也可以聚焦手柄后按 <kbd>Alt</kbd> + <kbd>↑</kbd> 或 <kbd>↓</kbd>。不常用的分类可以单独隐藏。

<p align="center">
  <a href="docs/screenshots/settings.png"><img src="docs/screenshots/settings.png" width="48%" alt="设置首页"></a>
  <a href="docs/screenshots/navigation.png"><img src="docs/screenshots/navigation.png" width="48%" alt="导航模块排序与显示开关"></a>
</p>

截图使用 6.1.27 Web 界面、随附插件清单与模拟数据。宽面板可展示完整导航，标准面板空间不足时自动分页。原生功能请在 Windows 安装版体验。

## 安装指南

1. 前往 [Releases](https://github.com/dayu-tongxue/Afloat-Island/releases)，在 Beta 公开后下载 `Afloat-Island-6.1.27-Full-x64-Setup.exe`。可用同页的 `SHA256SUMS.txt` 核对文件。
2. 在 Windows x64 上运行安装器，按提示选择是否开机启动。缺少 WebView2 时需联网获取。
3. 升级时直接运行新版安装器，按提示关闭旧版即可。覆盖升级保留用户数据，同版本可修复安装。

> **Beta 提醒**　安装包未做 Windows 数字签名，系统可能提示未知发布者。QQ 音乐 19.42 可识别部分播放信息，暂停和切歌在已测环境中未成功。音乐优先使用 Windows 媒体会话，网易云音乐和 QQ 音乐另有窗口及辅助功能适配。

**备份与迁移**　退出软件后复制安装目录中的 `data` 文件夹。普通卸载保留该目录，换机后需重新配置邮箱及翻译凭据。升级会更新较旧的官方随附插件，保留更高版本、自定义插件及主动卸载状态。失败时可在插件页重试。详见[隐私说明](PRIVACY.md)。

## 交流与支持

[提交问题](https://github.com/dayu-tongxue/Afloat-Island/issues) 时请附上软件版本、Windows 版本和复现步骤，并遮挡截图中的个人信息。

[用户交流群](docs/community.md)和[支持作者](docs/support.md)页面将在二维码准备好后更新。赞赏完全自愿，不影响功能、下载或获取源码。

## 开发与构建

<details>
<summary>展开 Windows 开发环境与构建命令</summary>

准备 Node.js、pnpm、PowerShell 7、Rust MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。先运行 `pnpm install --frozen-lockfile`，再按需选择命令。

```powershell
pnpm dev                 # Web 预览，不包含原生功能
pnpm exec tauri dev      # Windows 桌面开发
pnpm check               # 类型检查
node --test *.test.mjs   # 前端回归
pnpm installer           # 构建安装包
```

安装器输出目录为 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis`。

</details>

[插件开发规范](docs/native-plugin-development.md) · [更新日志](CHANGELOG.md)

## 开源与致谢

本项目采用 [GPL-3.0-only](LICENSE)。自有部分 Copyright (c) 2026 dayu-tongxue。

- [Fly Island](https://github.com/flyl1u/fly-island) · Copyright (C) 2026 flyl1u and contributors，GPL-3.0。
- [Atrium Desktop](https://github.com/wynter-yaxley/atrium-desktop) · Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors，MIT。

6.1.27 修改日期为 2026-12-20。发行时在同一 Release 提供对应源码 ZIP 和 SHA-256。第三方服务专项许可仍待确认，本轮商标检索已按开发者决定结束。

- [对应源码说明](licenses/SOURCE-AVAILABILITY.md) · [MPL 源码](licenses/MPL-SOURCE.md) · [MPL 完整性记录](docs/mpl-source-integrity.json)
- [素材来源](docs/assets-provenance.md) · [品牌声明](licenses/BRAND-NOTICES.md) · [软件名称及商标核查](docs/brand-review.md)
- [许可核查](docs/license-review.md) · [第三方服务许可核查](docs/service-permission-review-6.1.16.md) · [版权审计](docs/copyright-review-6.1.27.md)

[第三方许可与来源](THIRD_PARTY_NOTICES.md)
