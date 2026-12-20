# 第三方许可与来源

| 作者与来源 | 许可证 | 用法 | 本项目文件 |
|---|---|---|---|
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 历史版本修改后使用，6.1.12 重写音乐进度组件与样式 | src/MusicProgress.tsx、src/MusicProgress.css |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 历史版本修改后使用，6.1.12 重写播放锚点、时间格式、播放位置函数及原生时间轴 | src/musicPositionAnchor.ts、src/musicTrackTime.ts、src/musicProgressState.ts、src-tauri/src/media_timeline.rs |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | GPL-3.0 | 历史版本修改后使用 Shell 图标读取、RGBA 提取及句柄释放；6.1.8 重新实现，保留历史来源 | src-tauri/src/shelf_icon.rs |
| [Fly Island / flyl1u](https://github.com/flyl1u/fly-island) | 上游 GPL-3.0 | 历史微信未读数解析与上游高度相似，原引入提交待核实；6.1.7 起移除会话读取，6.1.11 移除通知正文读取 | 历史 src-tauri/src/messages.rs 中的 unread，现行已不存在 |

上游版权声明保留；GPL 全文见 licenses/GPL-3.0.txt。此次候选源码不包含 chromatic、BetterNCM、InfLink-rs 或其子模块。

完整锁定依赖清单见 docs/rust-dependencies.json 和 docs/frontend-dependencies.json，许可全文位于 licenses/dependencies。签名包源码与生成记录见 docs/native-plugin-provenance.json。

## Atrium Desktop

Copyright (c) 2026 wynter-yaxley and Atrium Desktop contributors. MIT。液态玻璃折射技术参考，当前实现位于 src/LiquidBackdrop.tsx，历史版本曾使用原生 Atrium 实现；当前代码逐行来源尚未完全确认。完整许可见 licenses/Atrium-MIT.txt，来源 https://github.com/wynter-yaxley/atrium-desktop/blob/main/LICENSE。

Fly Island 原始版权：Copyright (C) 2026 flyl1u and contributors。上表经 3.2.7 源码对照，具体路径已补充到相应源码文件中。微信旧未读解析的历史引入记录仍待核，当前不再包含该功能。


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

## 6.1.7 来源复核（2026-12-19）

- Fly Island 微信未读解析、辅助进程管理是历史相似实现，当前已删除直接会话读取和辅助进程。上面的历史路径及署名保留作为来源记录。
- 邮箱旧版凭据删除与 Fly Island 的 src-tauri/src/mail/credentials.rs 存在短段相似，旧版域名判断与 [岛仔 Daozai](https://github.com/Renly1994/xiaotang-daozai) 的 src/mail.rs 存在短段相似。岛仔审查提交 1dfb829a11cad007fb1f6ae86f68c64437a10826，MIT，Copyright (c) 2026 小唐的Token and Daozai contributors。是否直接引用未确认。当前凭据删除按 keyring-core API 重新组织，域名校验按 RFC 1035、1123 和 1912 实现，保持原有规则。
- 图片解码上限与岛仔 src/smtc.rs 有相同的 4096 像素和 64 MiB 参数，测试临时路径和缺文件处理亦存在通用短段相似，尚无直接复制证据。保留来源记录，勿把相似 API 作为独立创作证明。
- Windows 通知实现依据 Microsoft Notification Listener 文档：https://learn.microsoft.com/en-us/windows/uwp/design/shell/tiles-and-notifications/notification-listener 。未知微信 AppUserModelId 仅使用窗口提示，不读取会话 UI。
- 邮箱标准：https://www.rfc-editor.org/rfc/rfc1035.html 、https://www.rfc-editor.org/info/rfc1123/ 、https://www.rfc-editor.org/info/rfc1912/ 。

## 6.1.8 来源补充（2026-12-19）

- 文件图标旧版来自 Fly Island，历史版权和 GPL 声明保留。新版按 Windows Shell 系统图像列表及 DrawIconEx 文档实现双背景渲染，使用 GDI DIB 和黑白背景覆盖率恢复，文档：https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-drawiconex 及 https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-createdibsection 。
- 轮廓动画 src/outline.ts 的对称五次平滑公式与当时用于对照的本地 Fly Island 快照 src/features/appearance/floatingOutline.ts 存在相似的短段表达式。核心多项式为常见 quintic smoothstep（6t^5-15t^4+10t^3），历史引入情况待查，沿用原 GPL 许可和上游来源记录。具体版本归属以 6.1.11 补正为准。
- 液态玻璃 src/LiquidBackdrop.tsx 依据历史 Atrium Desktop MIT 折射技术参考和自有 WebGL 实现，保留 MIT 声明，历史源代码精确引入版本尚未确认。
- 音乐适配仍使用 Windows SMTC 以及网易云、QQ 音乐辅助功能后备读取，保留用户确认的功能。客户端服务协议授权和实机兼容待核实。

## 6.1.10 服务许可与品牌核查补充（2026-12-19）

- 微信、QQ 的系统通知及窗口信号，以及网易云音乐、QQ 音乐的 SMTC 和辅助功能后备接入，均在 [第三方服务许可核查](docs/service-permission-review-6.1.10.md) 中记录官方协议、技术调用及待确认授权。平台条款属于服务使用约束，Windows 接口文档属于技术参考。原有软件许可证和上游署名继续适用。
- [品牌核查](docs/brand-review.md) 记录 macOS Afloat 软件及 AFLOAT 近似商标线索，仅用于名称筛查；尚未发现本项目使用该 macOS 项目代码的证据（本轮未作其源码相似度扫描）。品牌和权利声明见 licenses/BRAND-NOTICES.md。

## 6.1.11 消息隐私整改（2026-12-19）

- 微信、QQ 正文读取路径已移除，通知数据仅保留标识与时间。微信 Shell 通用提醒仍适用。Windows 通知文档及服务协议复核见 [6.1.11 核查](docs/service-permission-review-6.1.11.md)。平台专项许可仍待确认，上游历史版权记录保留。

## 6.1.11 源码专项审计补正（2026-12-19）

- Fly Island v3.0.9（e2a43a4bc969d64f5887ecd9bc4f8ade3c3ad1e1）、v3.2.7（379e3b61764482092ad161788046c8d1a10d8755）、v3.5.0（874091b8fd50b2931b589cf16dc79181fd3a7c11）的 GPL 许可证及音乐六文件引用已重新核对。保留现有源码头部署名和许可条件。
- 轮廓模块 `src/outline.ts` 的尺寸约束、五次平滑式及采样参数与本地 `fly-island-main/src/features/appearance/floatingOutline.ts` 有相似之处。该快照声明版本 3.0.9，缺少 Git 元数据；三个对应公开标签均未发现所记原文件。相同文件还存在于 GPLv3 许可的本地 Fly Island Custom 3.0.29 源码和历史 Atrium 自定义版。本轮纠正具体路径归属为历史自定义版快照对照，保留历史来源及 GPL 项目许可，待核实最早引入提交和具体作者。
- Atrium Desktop e073e05ef761daae4f08b5fa793e96140f8f6da8 的 `native/core/render/shaders/glass.hlsl` 圆形透镜剖面与本项目 `src/LiquidBackdrop.tsx` 63 行的数学式存在相似技术表达，MIT 文本与上游原件完全一致。历史 Custom 3.0.29 桥接文件仍作来源证据。
- 岛仔 1dfb829a11cad007fb1f6ae86f68c64437a10826 的 `src/player_seek.rs` 21–24 行和 `src-tauri/src/wechat_signals.rs` 11–15 行有公共 Win32 调用短匹配，另有文件库图片参数、测试路径和错误处理短匹配。尚无足够证据确认直接引用；保留 MIT 许可及作者来源，不赋予新的独立原创结论。
- 对照 176 个项目源码文件、五个精确公开标签/提交及本地历史资料。完整行号、相似度方法和许可证验证见 [专项审计](docs/copyright-review-6.1.11.md) 与 [匹配记录](docs/copyright-overlap-6.1.11.json)。原生功能包验签及历史 worker 源码对照通过；七项第三方许可文件索引已更新，现有许可原文保持不变。公开发行所需的修改历史和对应源码条件继续保留在审计报告中。

### 6.1.12–6.1.13 音乐模块更新

上述六个音乐进度文件的引用记录属于历史版本。6.1.12 已分别重新实现原生 range 进度条、样式、时间格式、进度计算、播放锚点及 Rust 时间轴；6.1.13 调整 Windows 媒体读取、封面、控制与状态同步。历史 GPL 来源和原作者署名继续保留。6.1.16 增量复扫结果见 docs/copyright-review-6.1.16.md。

用户于 2026-12-19 说明本地 Custom 3.0.29 的轮廓动画由本人开发。此为用户来源声明，最初提交和时间尚未独立核实。

## 6.1.16 增量审计（2026-12-20）

- 对 6.1.11 以来修改的 15 个源码文件重新执行精确词法匹配。六个已重写音乐进度文件均无连续 40 单元匹配。原有 media.rs 歌曲 ID 检查短片段与 Fly Island 相似，继续保留历史来源及 GPL 许可。
- 新增进程级音频检测与辅助功能播放栏识别来自 Windows 公共接口实现。未发现与此次对照上游的新增长段精确匹配。
- 轮廓动画作者来源声明已保留，历史提交证据仍待确认。
- 两个原生签名包的组件 SHA-256、签名及历史源码复核通过，详细记录见 docs/copyright-review-6.1.16.md。

## 2026-12-20 服务许可复核

当前接入实现与平台条款复核见 docs/service-permission-review-6.1.16.md。开发者说明导航图标由自己使用 AI 生成，来源记录已补入 docs/assets-provenance.md。商标检索按开发者决定结束本阶段进一步核查。

## 6.1.17 增量审计

第三阶段运行时分类记忆使用现有导航状态及排序逻辑独立实现；未新增第三方依赖或外部代码来源。历史来源及许可继续保留，参见 docs/copyright-review-6.1.17.md。

## 6.1.18 导航图标来源

据开发者声明，dayu-tongxue 使用 AI 生成导航图标并进行适配，现行 SVG 实现见 src/MacNavigationGlyph.tsx。macOS 仅描述视觉风格，项目与 Apple 无官方关联。生成工具、原始记录和适用条款尚待核实。经典导航图标已移除，历史记录保留。自定义插件图标由插件作者提供。微信、QQ、网易云音乐和 QQ 音乐的接入许可单独见 docs/service-permission-review-6.1.16.md。

## 6.1.19 发布核查

全量精确匹配记录及范围见 docs/copyright-overlap-6.1.19.json 和 docs/copyright-review-6.1.19.md。历史第三方署名与许可保留，平台专项接入许可继续待确认。

## 6.1.24 发布前增量复核

更新安装器、交流群二维码、材质解锁与导航排序。13 个变化源码文件与既有六组对照源码精确扫描无达到阈值的匹配。完整范围、历史记录与局限见 docs/copyright-review-6.1.24.md。保留原作者署名、依赖许可及两份签名原生插件对应源码。平台专项接入许可尚待确认。

## 6.1.25 增量复核

AI 会话入口显示及空状态调整基于现有宿主代码，无新增依赖。历史来源与许可沿用，见 docs/copyright-review-6.1.25.md。

## 6.1.26 增量复核

支持作者复用既有远程图片组件，仅增加固定 GitHub 图片和页面入口；无新增外部代码或依赖。参见 docs/copyright-review-6.1.26.md。

## 6.1.27 增量复核

仅调整已有在线二维码展示布局及加载时机，无新增外部代码或依赖。参见 docs/copyright-review-6.1.27.md。
