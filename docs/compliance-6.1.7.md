# 6.1.7 版权与合规整改复核（2026-12-19）

基线为 6.1.6 已上传源码，6.1.7 在本地独立副本开发，未推送。

## 代码及接入
- 直接读取微信 UI Automation 会话列表、解析未读、自动选择对话及摘要 Job Object 子进程已删除。保留系统窗口闪烁、激活和用户主动切换主窗口。旧子进程参数只退出。保留原历史版权和来源记录。
- 微信通知通过 Windows UserNotificationListener 权限和精确 AppUserModelId 白名单筛选，正文默认关闭。微信客户端实际 AppUserModelId、NSIS 安装下授权、任务栏通知及重复通知合并仍需实机测试。未知身份不读取内容，窗口信号降级仅提示新消息。窗口闪烁不代表真实未读数量，不能恢复会话免打扰或 @ 语义。
- 邮箱域名规则及删除凭据流程重新实现，保持服务名、账号配置和重复删除成功行为。依据 RFC 1035/1123/1912、keyring-core API。旧版 Fly Island/岛仔相似来源保留在 THIRD_PARTY_NOTICES，岛仔 MIT 原文已收录。
- 保留音乐、文件图标等已明确登记的 GPL 复用及 Atrium MIT 技术来源。音乐后备适配仍使用网易云/QQ 音乐 UI Automation，真实服务条款适用情况未完成核实。本轮微信整改不代表第三方均已授权。
- 隐私说明补充 Windows 通知权限范围、本地事件、凭据清除、目录及卸载行为。
- 对照腾讯微信协议与 Windows Notification Listener 文档。仅采用操作系统接口有助于降低直接访问客户端数据的风险，仍需根据最新协议、适用法律及实际行为另行判断。QQ 当前协议完整官方版本未能完成独立核验。

## 相似度与素材
扫描 129 份 JS/TS/TSX/CSS/Rust/HTML 源文件，与本地 Fly Island 680 份和岛仔 221 份对应源码文件比较。以 40 个连续词法单元为候选，匹配数量为重叠窗口数，非复制行数。重复正常 API、数学及测试样板须人工判定。见 similarity-6.1.7.json。
- 已登记的六个音乐/文件图标匹配仍存在，按原许可分发。
- 邮箱删除凭据和域名校验未再达到本次候选阈值。不能据此证明历史独立创作。
- src/outline.ts 与 Fly Island src/features/appearance/floatingOutline.ts 存在 48 个符号的相似短段（对称五次平滑函数）。属于常见数学函数，历史来源未确认，列为补充来源核查项。保留 Fly Island GPL 原文。
- 手机互传 HTML 的常见 flex 对齐 CSS、Rust 临时路径、缺文件处理、图片限制存在短段对应；不据此认定复制。
- 继续使用 6.1.5/6.1.6 自绘软件与插件图标，生成脚本随源码。旧历史素材权利证据仍不完整。正式商标查询需要登录，尚未完成，普通搜索无法证明名称可注册。

## 验收
- 类型检查通过，108 项前端测试通过。原微信旧摘要测试改为窗口提醒规则测试。
- Rust 68 项通过，9 项原有实机测试跳过，原生包路径已传入，八插件初始化、签名包和新域名/通知来源单元测试通过。
- 静态扫描未发现常见私钥、GitHub token、DeepSeek key 或原个人路径命中；未扫描整个机器或历史版本的所有数据。
- 依赖锁定版本沿用 6.1.6，保留完整许可目录、MPL 链接及原生签名包 1.0.4 / 1.0.3。
- 仍需验证真实 Windows 首装、微信和 QQ 通知/授权、邮箱登录及清除、iPhone 传输、各项第三方服务真实协议和使用情况、正式商标检索。安装包仅供本地测试，当前无 Windows Authenticode 签名。

资料：
https://learn.microsoft.com/en-us/windows/uwp/design/shell/tiles-and-notifications/notification-listener
https://weixin.qq.com/cgi-bin/readtemplate?lang=zh_CN&t=weixin_agreement
https://www.rfc-editor.org/rfc/rfc1035.html
https://www.rfc-editor.org/info/rfc1123/
https://www.rfc-editor.org/info/rfc1912/
https://github.com/Renly1994/xiaotang-daozai
https://github.com/flyl1u/fly-island
https://www.cnipa.gov.cn/jact/front/mailpubdetail.do?sysid=13&transactId=502906
