# 第三方许可与来源

| 作者与来源 | 许可证 | 用法 | 本项目文件 |
|---|---|---|---|
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 修改后使用，音乐进度组件与样式 | src/MusicProgress.tsx、src/MusicProgress.css |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 修改后使用，播放锚点、时间格式、播放位置函数及原生时间轴 | src/musicPositionAnchor.ts、src/musicTrackTime.ts、src/musicProgressState.ts、src-tauri/src/media_timeline.rs |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 修改后使用，Shell 图标读取、RGBA 提取及句柄释放 | src-tauri/src/shelf_icon.rs |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | 上游 GPL-3.0 | 微信未读数解析与上游实现高度相似，复用来源待核实 | src-tauri/src/messages.rs 中的 unread |

上游版权声明保留；GPL 全文见 licenses/GPL-3.0.txt。此次候选源码不包含 chromatic、BetterNCM、InfLink-rs 或其子模块。

完整锁定依赖清单见 docs/rust-dependencies.json 和 docs/frontend-dependencies.json，许可全文位于 licenses/dependencies。签名包源码与生成记录见 docs/native-plugin-provenance.json。

## Atrium Desktop

Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors. MIT。液态玻璃折射技术参考，当前实现位于 src/LiquidBackdrop.tsx，历史版本曾使用原生 Atrium 实现；当前代码逐行来源尚未完全确认。完整许可见 licenses/Atrium-MIT.txt，来源 https://github.com/wynter-yaxley/atrium-desktop/blob/main/LICENSE。

Fly Island 原始版权：Copyright (C) 2026 flyl1u and contributors。上表经 3.2.7 源码对照，具体路径已补充到相应源码文件中。微信未读数仍标记待核。


## 6.1.5 来源核查补充

- Fly Island 3.2.7 / 3.5.0：`src-tauri/src/wechat_reminders/conversations.rs` 的 `unread_count` 与本项目 `src-tauri/src/messages.rs` 的 `unread` 有相同后缀序列；历史引入提交尚无记录。Copyright (C) 2026 flyl1u and contributors，GPL-3.0。
- Atrium Desktop：`native/core/render/shaders/glass.hlsl` 圆弧透镜轮廓公式与历史 Custom 3.0.29 `atrium_glass.cpp` 和本项目 `src/LiquidBackdrop.tsx` 相关。当前实现使用 WebGL 轮廓距离。Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors，MIT。历史具体提交未确认。
- 五项 MPL-2.0 依赖的来源与校验记录见 `docs/mpl-source-integrity.json`。用户可从各条目的 crates.io 精确版本下载链接获取对应的未修改源代码；许可文本随安装器分发。
- 七项依赖缺失的独立许可目录已补齐：alloc-stdlib、clipboard-win、imap-proto、selectors、webview2-com、webview2-com-macros、webview2-com-sys；各目录的 SOURCE.txt 保存对应来源。
- 软件图标与随附外部页面插件的图标已由 `scripts/generate-original-icons.ps1` 重绘生成；详见 `docs/assets-provenance.md`。

## 6.1.6 许可与品牌补充（2026-12-18）

- Microsoft WebView2 SDK 1.0.3800.47，Microsoft Corporation，SDK 自身 LICENSE.txt 和 NOTICE.txt 见 licenses/Microsoft-WebView2-SDK-1.0.3800.47；x64 加载器与 webview2-com-sys 0.39.1 缓存中对应文件哈希完全一致。来源 https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47。
- NSIS 安装器工具及压缩模块：本机构建工具实际 COPYING 见 licenses/NSIS；官方来源 https://nsis.sourceforge.io/License。
- MPL 对应源码下载地址见 licenses/MPL-SOURCE.md 与 MPL-SOURCE-INTEGRITY.json，均随安装器提供。
- Fly Island 3.5.0 src-tauri/src/win32/process_job.rs 与本项目 wechat_summary.rs 中 Job Object 初始化有关相似 Win32 API 用法，历史引入情况尚无记录。
- 品牌及商标归属见 licenses/BRAND-NOTICES.md；对应源码及发布日期说明见 licenses/SOURCE-AVAILABILITY.md。
