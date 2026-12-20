# Afloat Island 6.1.10 第三方服务许可核查

本文件记录 6.1.10 当时的行为。6.1.11 已移除微信与 QQ 的通知正文读取及预览配置，当前行为以 [6.1.11 复核](service-permission-review-6.1.11.md) 为准。

核查日期：2026-12-19（中国标准时间）。核查对象为 6.1.10 主程序的微信、QQ、网易云音乐与 QQ 音乐接入。采用本地源码静态检查、官方公开协议及 Windows 接口文档；第三方历史归档仅用于补充线索。开发者尚未提供平台专项书面授权。本报告记录技术事实与发布风险，具体合同适用、权利边界及争议判断需由平台或法律专业人士确认。

## 1. 结论

| 功能 | 现有访问路径 | 发布风险 | 证据状态 |
|---|---|---|---|
| 微信系统通知 | Windows 通知监听，独立预览开关 | 中至高，尤其是正文预览 | 官方微信协议和 Windows 接口已核；具体接入授权未确认 |
| 微信窗口提醒 | Windows Shell 窗口闪烁、激活及进程名识别 | 中，须明确窗口信号的适用范围 | 源码已核，平台专项许可未确认 |
| QQ 系统通知 | Windows 通知监听，独立预览开关 | 中至高，尤其是正文预览和其他用户数据 | 2025-02-19 官方 PDF 已核；客户端当前协议版本待核 |
| 网易云音乐 | Windows SMTC；后备读窗口标题及 UI Automation，允许辅助功能播放控制 | 高，后备读取及控制优先处理 | 官方协议入口及历史网页存档已找到，现行完整官方正文未取得 |
| QQ 音乐 | Windows SMTC；后备读窗口标题和 UI Automation，后备控制被禁用 | 中至高，后备读取仍需确认 | TME 通用协议已核，QQ 音乐现行专项协议正文未取得 |

风险等级为整改优先级。Windows 公开 API 的可用性、用户打开开关、本地处理、默认禁用和 GPL 源码许可各自具有独立意义，均不能代替第三方服务方授权。已确认的条款约束与具体实现的适用性应分别评估。暂时保留功能是开发者本轮已确认的安排，公开发行前仍应决定是否取得许可或限制接入。

## 2. 微信和 QQ

### 源码实际行为

- `src-tauri/src/messages.rs` 的 `read_notification` 首先比较 Windows AppUserModelId。微信允许 WeChat、Weixin、Tencent.WeChat、Tencent.Weixin，QQ 允许 QQ，均为忽略大小写的精确匹配。未知来源不进入对应消息列表。`wechat_notifications` 和 QQ 路径使用 `UserNotificationListener`，检查系统权限后读取 Toast 通知。
- 在正文预览关闭时仅使用来源、通知标识和时间生成通用提示；开启时才读取通知的文本元素，标题限制 120 字符，正文限制 500 字符。`src/Messages.tsx` 管理来源开关、预览默认关闭、静默基线、记录去重及每来源最多 20 条内存记录。停止监听及撤销权限的清理由现有代码处理；真实系统特别是授权撤销仍需实测。
- `src-tauri/src/wechat_signals.rs` 在宿主自己的窗口注册 Shell 事件，通过窗口 PID 和进程映像名称核对微信，记录闪烁和激活时间。该路径可在通知能力不可用时提供通用提醒。它没有聊天列表解析或正文字段。
- `messages.rs` 的 `message_open` / `open_message_window` 在用户点击时查找并恢复客户端窗口，尝试 `SetForegroundWindow`。在所核路径内未见选取具体聊天、自动发消息、直接登录、读取聊天数据库、进程内存读取或调用腾讯私有网络接口的实现。
- Windows 通知监听能够接触其他应用的通知，代码随后进行来源筛选。因此权限提示、预览中可能涉及第三人的个人信息、保留周期和诊断日志都需要按实际行为说明。用户对 Windows 权限的授权与消息发送者对其信息使用的授权是不同的问题。

### 协议依据

1. [腾讯微信软件许可及服务协议（腾讯官方页面）](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement)，2026-12-19 可访问，页面未明确显示此次正文的版本日期。第 2.3.3 条保留未明确授予的权利，第 8.2.1.4、8.2.1.6、8.2.1.7 涉及未授权工具、对软件或数据的访问与控制，以及干扰或规避保护措施。第 8.2.2 条涉及平台对功能开放与服务限制的决定。现有 Windows 通知和 Shell 信号路径的适用性没有找到腾讯明确允许的专项说明。
2. [QQ 软件许可及服务协议（腾讯用户规则中心 PDF）](https://private-70457.njc.vod.tencent-cloud.com/b464ecf3-ee6f-11ef-af94-9efd6f8f1db1)，更新及生效日期均为 2025-02-19。第 2.4.3 条保留其他权利，第 8.2.2 项下的软件使用规范涉及未经授权的软件和工具，第 8.2.5(1)–(5) 涉及第三人数据、采集与第三方访问限制；第 8.3.1 列明可采取的服务措施。此为核到的官方版本，尚未确认 2026-12-19 客户端是否显示更新版。
3. [Microsoft Notification Listener](https://learn.microsoft.com/en-us/windows/uwp/design/shell/tiles-and-notifications/notification-listener) 说明该 Windows 接口可访问其他应用的通知并需要用户授予权限。[RegisterShellHookWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registershellhookwindow) 描述 Shell 通知接口，需另行关注其兼容性。[SetForegroundWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow) 描述系统切换前台窗口的限制。

### 可能的整改位置

- 优先询问腾讯是否允许桌面工具在 Windows 权限下以来源白名单读取已投递的通知及其预览，以及是否允许监听微信 Shell 闪烁并恢复客户端窗口。通过 [腾讯客服](https://kf.qq.com/) 获取正式反馈，保留答复日期、适用客户端及功能范围。
- 如未能确认许可，公开版可先停用正文提取与消息缓存，保留经核准的系统级通用提醒；若通用提醒也未获确认，应停用相关来源。对应位置为 `messages.rs`、`wechat_signals.rs` 与 `Messages.tsx`，需要同步收紧原生命令及前端入口。仅隐藏 UI 开关不足以限制原生接口。
- 复测其他应用通知不会误入、未知 AppUserModelId 降级、默认关闭、撤销授权清理、关闭预览清理及无正文时的通用提示。

## 3. 音乐播放器

### 源码实际行为

- `src-tauri/src/media.rs` 的 `worker`、`media_state`、`media_control` 和 `seek_session` 使用 `GlobalSystemMediaTransportControlsSessionManager` / `Session`。枚举系统公开的媒体会话，获取曲名、歌手、专辑、播放状态、时间轴和可控制能力；按会话能力发送用户请求的播放、暂停、上一曲、下一曲及进度指令。`media_timeline.rs` 计算本地进度。`media_cover` 读取匹配会话通过 SMTC 提供的封面缩略图，限制 4,000,000 字节；`src/media.ts` 使用内存 Blob URL 展示并在更新或卸载时释放。系统媒体会话可用情况下属于操作系统公开互操作路径，封面作品的再传播权仍需独立考虑。
- `track_window` 通过进程和窗口枚举识别播放器，并使用 `GetWindowTextW` 解析曲名及歌手；`fallback_media`、`fallback_for` 在合适的系统会话缺失时可使用这一后备路径。自动来源选择也可能尝试它。
- `netease_controls` 使用 `IUIAutomation` 从窗口获取辅助功能树，寻找 `btn_pc_minibar_play`，读取播放按钮、时间标签及前后切歌按钮。`AccessibleAction::run` 可调用 `Invoke` 或 `DoDefaultAction`。`media_control` 对 `netease-window` 在没有对应 SMTC 会话时允许用户触发播放/暂停和前后切歌，禁用后备进度跳转。这是最高优先级的待确认行为。
- `qq_controls` 也遍历公开辅助功能元素并读取播放、时间和切歌控件；生产 `fallback_for` 将 `qq-window` 的控制能力设为 false，`media_control` 入口直接拒绝此来源的操作。源码中的 QQ 辅助功能操作测试为测试用途，不能据此把生产后备路径认定为可执行控制。QQ 音乐通过 SMTC 仍可按其公开的会话能力进行控制。
- 核查路径内未见以音乐账号登录第三方服务、读取 Cookies、从私有音乐接口取流、上传音频、下载付费歌曲或绕过会员限制的代码。当前检查针对上述接入模块；不能延伸为其他插件或未来版本的授权证明。

### 协议依据

1. 网易云音乐官方服务入口 [服务条款](https://st.music.163.com/official-terms/service) 与 [旧版官方入口](https://music.163.com/html/web2/service.html) 本次未能取得完整正文；[官方登录页面](https://musicupload.netease.com/artist?id=7763) 指向前者。[历史网页存档](https://archive.is/x6BJI) 第 8.5(1)、(4)、(5) 涉及未获认可的兼容工具、插件、衍生互联及数据复制，第 10 条涉及内容和品牌权利。归档只能证明该存档所呈现的条款线索，不能认定其是当前有效版本。需到客户端关于/服务协议核对当日全文与版本日期，并向官方确认 UI Automation 适用性。
2. [TME 服务协议（腾讯音乐集团官网）](https://www.tencentmusic.com/zh-cn/protocol.html) 的公开索引与 [集团官方完整页面副本](https://join.tencentmusic.com/doc/service/) 第 1.3 条将具体产品协议纳入规范，第 10.4(4)–(6) 涉及对数据、第三方工具、未经授权使用和传播的限制，第 11 条涉及知识产权。集团官方完整页面可读取，但未标明最新修订日期。[QQ 音乐专项服务许可协议入口](https://y.qq.com/i/user_terms.html) 本次正文不可访问，仍需从实际 Windows 客户端获取并核对；不能将集团通用条款视为专项许可。
3. [Microsoft GlobalSystemMediaTransportControlsSession](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession) 本身用于公开其他应用提供的媒体会话信息及允许的控制能力。[Microsoft UI Automation overview](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-uiautomationoverview) 说明辅助功能客户端可定位、读取及调用元素；[Invoke 控制模式](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-implementinginvoke) 描述调用动作接口。Windows 技术许可不能自动推导为网易云音乐或 QQ 音乐的产品许可。

### 可能的整改位置

- 向网易云和腾讯音乐官方客服确认：是否允许独立桌面工具读取公开窗口标题、辅助功能状态和用户手动播放控制；确认 SMTC 与 UI Automation 的许可范围是否不同。
- 如公开发行前不能确认辅助接入，优先停用 `media.rs` 的 `fallback_media`、`fallback_for` 及 `netease-window` 控制分支，明确提示媒体会话不支持时无法读取。QQ 后备读取亦需评估。不得把窗口抓取或按键注入作为未经许可的替代路径。SMTC 可作为较低风险候选，但仍需核对专项条款。
- 用户手动操作、来源限制、窗口最小化、控制失败和无系统会话等原行为应作为整改回归项。宣传应使用经过核查的实际能力和自有截图，避免将第三方产品图标、专辑封面和品牌作为本软件的官方标识。

## 4. 发布前仍需确认

| 项目 | 当前结论 | 所需证据 |
|---|---|---|
| 微信专项许可 | 待确认 | 官方明确答复或可适用公开许可及当前协议 |
| QQ 专项许可 | 待确认 | 当前客户端协议版本、通知预览适用规则及平台明确答复 |
| 网易云音乐 | 高优先级待确认 | 当前官方完整协议及 UI Automation 读取/控制授权范围 |
| QQ 音乐 | 高优先级待确认 | 当前专项完整协议及 UI Automation 读取许可 |
| 实机验证 | 未执行 | Windows 通知开关、撤销权限、两款实际播放器会话及后备行为 |

本轮不改生产代码或配置，不提交 GitHub，不代表平台已认可软件。两款音乐客户端专项协议的正文未核实是本轮明确的限制。记录官方客服答复时避免附带真实会话正文、客户凭据或私人信息。
