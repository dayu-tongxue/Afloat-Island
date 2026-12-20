# 6.1.16 四个平台服务许可与导航图标复核

核查日期：2026-12-20（中国标准时间）。基于实际 6.1.16 源码及本次可访问的公开协议。

| 项目 | 实际接入 | 依据与结果 |
|---|---|---|
| 微信 | Windows 通知来源、标识、时间，Shell 窗口闪烁和激活信号，用户点击打开客户端 | 微信协议 8.2.1.6 涉及未授权第三方访问及控制。通用系统通知接入的具体适用和专项许可仍待腾讯确认。 |
| QQ | 经 Windows 权限读取系统通知，按来源白名单提取标识及时间，点击打开客户端 | QQ 2025-02-19 协议 8.2.2、8.2.5 涉及第三方工具和数据获取。当前客户端协议版本与具体接入许可待确认。 |
| 网易云音乐 | SMTC、窗口标题、UI Automation 播放栏状态读取和用户触发控制 | 官方专项条款两个入口未取得完整当前正文，历史归档提示兼容工具限制。不能据历史归档确认现行条款。 |
| QQ 音乐 | SMTC、窗口标题、UI Automation 读取及调用播放栏、自动模式下限定系统当前媒体会话的媒体按键、按进程读取音频峰值 | TME 通用协议第 10.4(4)–(6) 涉及数据和未授权第三方工具。QQ 音乐专项条款入口未取得当前正文。此前 6.1.10 的 QQ 后备控制禁用记录已过时，当前允许用户显式发起辅助功能控制。 |
| 导航图标 | 用户于 2026-12-20 说明导航图标由本人使用 AI 生成，项目中保存为 SVG、几何路径等实现 | 用户来源声明已记录，生成服务具体名称、适用条款和原始生成记录尚未提供，现不能独立核实其授权条件。 |

所检查的消息与音乐模块未发现私有网络接口、聊天正文读取、客户端内存读写、付费音乐下载等实现。操作系统接口的技术用途及权限有公开文档支持。具体平台许可仍取决于各平台条款适用及授权反馈，当前没有取得四个平台对该工具的专项许可。

品牌项按开发者 2026-12-20 决定结束本阶段进一步商标检索，历史核查线索与商标归属声明保留。

## 官方依据及访问情况

- [微信软件许可及服务协议](https://oper.my-qcloud.com/cgi-bin/readtemplate?lang=zh_CN&s=default&t=weixin_agreement)，可访问，第 8.2.1.6。
- [QQ 软件许可及服务协议，2025-02-19](https://private-70457.njc.vod.tencent-cloud.com/b464ecf3-ee6f-11ef-af94-9efd6f8f1db1)，可访问，第 8.2.2、8.2.5。
- [网易云音乐服务条款](https://st.music.163.com/official-terms/service)，本次未取得官方正文。旧版入口及历史归档见 6.1.10 核查报告。
- [QQ 音乐服务许可协议](https://y.qq.com/i/user_terms.html)，本次未取得官方正文；[腾讯音乐集团通用协议](https://join.tencentmusic.com/doc/service/) 可访问，第 10.4。
- [Windows 通知监听](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/app-notifications/notification-listener)，文档说明用户授权的要求。
- [Windows SMTC](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession)、[Windows UI Automation](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-uiautomationoverview)。

历史报告见 service-permission-review-6.1.10.md 与 service-permission-review-6.1.11.md。
