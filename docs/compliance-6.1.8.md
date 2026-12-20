# Afloat Island 6.1.8 本地整改验收（2026-12-19）

## 源码与版权
- 文件图标沿用 Shell 系统图像列表大小与调用方缓存，使用 DrawIconEx 渲染至两个顶向下的 32 位 DIB，以黑白背景颜色差恢复覆盖率。普通类型使用 SHGFI_USEFILEATTRIBUTES。还原 DC 选中对象并释放 bitmap、DC、icon 和 COM。透明覆盖率和 Explorer EXE、虚拟 TXT/PNG/快捷方式类型、中文路径，以及连续 60 次取图的 GDI 数量测试通过。真正的桌面快捷方式目标、复杂旧式 XOR 图标、100%/125% 视觉效果及拖到资源管理器待实测。旧式反相像素无法用单一 RGBA 完整表达，使用近似覆盖率。
- 重新扫描 130 个源码文件，对照本地 Fly Island 680 文件与岛仔 221 文件。以 40 个连续词法单元作为候选，重叠匹配窗口仅用于定位，非复制行数。原 shelf_icon.rs 的长段候选消失。音乐六个文件的历史复用仍保留 GPL 版权，轮廓短数学式、通用 CSS/API 候选继续登记。不能由扫描证明独立创作。
- 五次平滑多项式可见 Perlin 2002 改进噪声资料和大学课程资料，保留历史 Fly Island 相关记录及曲线。Atrium 官方仓库当前声明 MIT，沿用已有液态玻璃来源，不调整折射。
- Windows SMTC 读取媒体属性、进度及能力并使用会话控制函数；网易云和 QQ 音乐后备路径读取窗口标题与公开辅助功能元素，网易云通过辅助功能执行播放控制。按用户确认保留。尝试获取网易云与 QQ 音乐官方服务协议未取得可核实的完整正文，平台许可、真实播放器实测仍待确认。操作系统公共接口并不证明服务提供者授权。
- 依赖锁定版本沿用 6.1.7，许可证目录和 MPL 源码链接保留。原生翻译 1.0.3 保持既有签名包，手机互传新 1.0.5 使用现有可信发布密钥签名，文件哈希和清单见 native-plugin-provenance.json。签名密钥未进入源码或归档。
- 正式商标检索仍依赖目标市场官方数据库，继续列为待确认。

## 权限和隐私
- QQ 正文预览独立开关默认关闭，原生通知筛选在提取标题/正文前执行。切换开关或关闭入口清除 QQ 快照缓存，前端真实记录重新建立基线；通知事件订阅仅保存有限的通知 ID 变更。撤销通知权限后清除真实记录，再授权静默建立基线。真实 Windows 通知授权和关闭时的界面需实测。
- Codex/Claude 断开及清除仅操作自身钩子和指定事件目录。跨进程共享锁串行化钩子写入和清除，校验缓存目录与文件为非重解析点，仅删除匹配自身事件、等待状态和诊断标记的文件。WorkBuddy 停用后清理前端状态。第三方原始会话仍在客户端，重新开启可重新读取。模拟缓存清除保留其他文件、钩子编辑保留其他条目测试通过。实际客户端仍待测。
- 邮箱继续现有 IMAP/TLS 和 Windows 凭据清理队列，设置可查看待清理数量和重试结果。原有失败重试、重新添加账号保护已回归，真实账号及凭据存储的实机清理待测。
- 互传二维码 180 秒、会话自生成起最多 3600 秒，手机和电脑都显示说明与剩余时间。HTTP 未加密，仅用于可信局域网。连接中止和过期拒绝新请求，活跃收发检查会话、关闭 socket，临时文件清理。真实 iPhone 待测。已安装 1.0.4 的用户需要结束会话，从设置导入随包的 1.0.5 签名功能包；干净安装预置 1.0.5。
- 翻译卸载可保留或清除密钥，清理后重新查询凭据。撤销授权持久化到本地标记，原生修订号拒绝迟到结果，界面还检查当前授权。已发往服务器的请求无法撤回。真实 API 与 Windows 凭据交互待测。
- 历史 6.1.7 微信系统通知方案继续使用；新版本未恢复直接微信会话读取。

## 回归
前端 108 项通过、类型检查通过。Rust 72 项通过、9 项原真实环境测试跳过；含 60 次取图资源、事件缓存选择删除、邮箱失败重试、互传回环/并行/取消/过期、八插件初始化及签名校验。静态检查未发现常见密钥/个人路径匹配。真实 Windows 独立首次安装、微信/QQ 通知、媒体、AIRUNTIME、邮箱、iPhone、DeepSeek 均未作完整真机验证。安装器无 Authenticode 签名。仅本地交付，正式分发待确认。

参考资料：
https://learn.microsoft.com/en-us/windows/desktop/api/Winuser/nf-winuser-drawiconex
https://learn.microsoft.com/en-us/windows/win32/api/wingdi/nf-wingdi-createdibsection
https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssession
https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-uiautomationoverview
https://www.cs.umd.edu/class/spring2018/cmsc425/Lects/lect13-2d-perlin.pdf
https://github.com/wynter-yaxley/atrium-desktop
https://github.com/flyl1u/fly-island
