# Afloat Island 6.1.11 源码版权专项审计

核查日期：2026-12-19，中国标准时间。基线为已构建的 6.1.11 完整安装器及其对应源码。本轮检查代码来源、开源许可证和对应源码，修正版权材料中的事实与索引。功能代码、版本和既有正式候选 EXE 保持原样。这里的风险与优先级是技术审计判断，不能替代权利人授权或具体争议中的法律判断。

## 一、审计结论

| 状态 | 内容 | 处理 |
|---|---|---|
| 已确认引用 | Fly Island 音乐进度、样式、时间格式、播放锚点、时间轴以及播放位置计算，共六个文件。 | 现有 GPL-3.0-only 项目许可、原作者署名和源码保留；按发布条件提供对应源码。 |
| 来源记录需补正 | 轮廓动画的五次平滑式、尺寸约束和采样结构与本地 Fly Island Custom 历史快照相似。公开三个历史标签未发现所记路径。 | 纠正此前将该文件归于 v3.5.0 的记录。已追溯至 GPL 许可的本地 Custom 3.0.29 快照，原始引入提交和具体作者仍待确认。 |
| 已记录技术参考 | Atrium Desktop 圆形透镜折射公式，当前 WebGL 实现为不同的轮廓距离及采样结构。 | 核对 MIT 全文及作者，保留来源，不宣称完全独立创作。 |
| 暂无足够复制证据 | 岛仔与本项目若干 Rust API 调用、图片尺寸限制、路径测试及删除不存在文件的处理相似。 | 人工检查为短片段和常见 API，保留对照及 MIT 记录。 |
| 历史代码 | 微信未读解析及辅助进程、邮箱凭据/名称校验、Shell 文件图标旧实现。 | 当前版本已替换或移除相关实现，保留历史来源记录；本轮对照仍识别到少量公共 Win32 调用。 |
| 许可清单 | 302 项 Windows Rust 包含本项目自身，301 项第三方及 24 项前端包。 | 实际许可证文件齐备；七项 Rust 许可文件索引之前为 null，本轮已补齐索引。 |
| 尚需核实 | 历史精确引入提交、初次修改日期、未知外部片段与目标市场权利、正式分发的对应源码可获得性。 | 未完成确认的项目继续保留在待查清单，不标记为正式发布通过。 |

依据已核对的依赖清单与公开许可，尚未发现明确的许可证互相冲突或新增的长段未登记复制证据。此结论限于已检查的代码、选定的上游版本和已取得的许可材料。

## 二、扫描范围和证据

176 个项目源码文件，覆盖 `src`、`src-tauri/src`、`src-tauri/tests`、NSIS、插件及模板、构建脚本、项目根测试文件和 SVG 源。排除依赖目录、编译产物和历史 Git 对象。八个随附入口中，番茄钟、消息、邮箱、速记由宿主源码提供，手机互传与翻译含签名原生资源，链接收集与网速含独立页面源码；成品包单独验证。

| 对照对象 | 核对版本或提交 | 源码文件数 | 匹配文件对数 |
|---|---|---:|---:|
| Fly Island | [v3.0.9](https://github.com/flyl1u/fly-island/tree/e2a43a4bc969d64f5887ecd9bc4f8ade3c3ad1e1) | 819 | 8 |
| Fly Island | [v3.2.7](https://github.com/flyl1u/fly-island/tree/379e3b61764482092ad161788046c8d1a10d8755) | 1068 | 8 |
| Fly Island | [v3.5.0](https://github.com/flyl1u/fly-island/tree/874091b8fd50b2931b589cf16dc79181fd3a7c11) | 1717 | 15 |
| 岛仔 | [1dfb829a11cad007fb1f6ae86f68c64437a10826](https://github.com/Renly1994/xiaotang-daozai/tree/1dfb829a11cad007fb1f6ae86f68c64437a10826) | 225 | 17 |
| Atrium Desktop | [e073e05ef761daae4f08b5fa793e96140f8f6da8](https://github.com/wynter-yaxley/atrium-desktop/tree/e073e05ef761daae4f08b5fa793e96140f8f6da8) | 761 | 7 |
| 本地 Fly 快照 | `fly-island-main`，package.json 声明 3.0.9，无 Git 提交元数据。 | 835 | 9 |
| 历史 Atrium 桥接代码 | 本地 Custom 3.0.29 的 C++、Rust、TS 三个桥接文件。 | 3 | 0 |

扫描采用忽略空白的连续 40 个精确词法单元窗口，保留字符串、注释标点及重复符号；针对匹配候选扩展最长连续序列并记录双方行号。不同上游版本会重复出现同一段共享代码。匹配文件对数和重叠窗口数不能当作复制行数、版权占比或侵权标准。完整匹配列表、最长连续单元及最多八个代表位置见 [copyright-overlap-6.1.11.json](copyright-overlap-6.1.11.json)。所有通过阈值的文件对按最长匹配进行人工归类，另检查已知短公式及改写的历史接口。变量改名、翻译、不同语言转写及无公开源的片段可能逃过精确扫描。

中国《计算机软件保护条例》第六条区分受保护的软件表达与思想、处理过程、操作方法和数学概念。因此重复调用公共 API 或相同数学公式需结合具体表达与来源判断；公开仓库的许可也必须按其条件使用。[最高人民法院知识产权法庭公布的条例](https://ipc.court.gov.cn/zh-cn/news/view-6245.html)。

## 三、逐项人工复核

### 1. Fly Island 六个明确引用文件

以下位置以 6.1.11 当前源码及 v3.2.7 精确标签为准，最长连续匹配也可在 v3.0.9、v3.5.0 中看到。当前头部已有 flyl1u 及贡献者版权声明。

| 本项目 | 本项目行号 | 上游文件及行号 | 判定 |
|---|---:|---|---|
| `src-tauri/src/media_timeline.rs` | 156–238 | [timeline.rs 153–235](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src-tauri/src/media_control/timeline.rs#L153-L235) | 最长 1217 单元；本地快照最长 2417 单元。GPL 复用。 |
| `src/MusicProgress.tsx` | 32–123 | [MusicProgress.tsx 30–121](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src/features/media/MusicProgress.tsx#L30-L121) | 最长 974 单元；GPL 复用。 |
| `src/MusicProgress.css` | 21–96 | [MusicProgress.css 17–92](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src/features/media/MusicProgress.css#L17-L92) | 最长 544 单元；GPL 复用。 |
| `src/musicPositionAnchor.ts` | 21–51 | [positionAnchor.ts 18–48](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src/features/media/positionAnchor.ts#L18-L48) | 最长 416 单元；GPL 复用。 |
| `src/musicTrackTime.ts` | 4–11 | [trackTime.ts 1–8](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src/features/media/trackTime.ts#L1-L8) | 最长 145 单元；GPL 复用。 |
| `src/musicProgressState.ts` | 9–15 | [lrc.ts 102–109](https://github.com/flyl1u/fly-island/blob/379e3b61764482092ad161788046c8d1a10d8755/src/features/media/lyrics/lrc.ts#L102-L109) | 位置计算函数的参数类型和适配有变化，人工确认引用，现有 GPL 来源已登记。 |

三份公开标签的 LICENSE 为 GPLv3；本项目 GPL 文本与上游文本统一换行后相同。已知历史说明记录在 3.0.3 进行适配，于 6.1.4 补充署名；最早实际引入的完整提交和具体修改日期仍待取得。当前审计日期不能替代不明的历史修改日期。继续保留原作者和 GPL 许可，公开分发时按 GPLv3 第 5、6 条核对修改声明及对应源码。[GPLv3 完整文本](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/appendix_gpl.html)。

### 2. 轮廓、折射与重写文件

- `src/outline.ts` 24–27 行的圆角尺度、边缘偏移比例及五次平滑式，与本地快照 `fly-island-main/src/features/appearance/floatingOutline.ts` 2–17 行存在相似结构；其中第 27 行与该文件 14–17 行最长 48 个精确单元。采样点数量及角度也存在共同设计参数，当前角部采用不同的 Bézier 计算。公开 v3.0.9、v3.2.7、v3.5.0 均未找到这个确切文件路径或达到阈值的轮廓文件相似片段，故此前直接归于 v3.5.0 的描述缺少证据。进一步查明相同 `floatingOutline.ts` 也存在于本地 `Fly-Island-Custom-3.0.29-source` 和 `.fly-island-3.0.29-atrium`，三者文件 SHA-256 均为 `58F621B2F83E24825F891BAF953C0E1B1D9AB61657B7DB1F48942406F2CFAEB1`，历史自定义版根许可证为 GPLv3。因此可以追溯至本地 GPL 历史派生快照，数学平滑式已有通用数学来源，而最早引入提交与该局部实现作者仍未确定。保留 GPL 及该来源证据，具体作者依据历史记录核实。
- `src/LiquidBackdrop.tsx` 1–4 行保留 Atrium MIT 技术来源，63 行的圆形透镜剖面与 [Atrium glass.hlsl 254–255](https://github.com/wynter-yaxley/atrium-desktop/blob/e073e05ef761daae4f08b5fa793e96140f8f6da8/native/core/render/shaders/glass.hlsl#L254-L255) 和本地历史 `atrium_glass.cpp` 39–40 行相似。现版使用 WebGL 轮廓线段距离和同心折射，扫描没有发现与 Atrium 原版或旧桥接文件达到阈值的长段着色器匹配。保存原作者 MIT 声明及技术参考；确切原始引入提交仍待确认。当前 Atrium LICENSE 与项目内 `Atrium-MIT.txt` SHA-256 完全相同。
- `src-tauri/src/shelf_icon.rs` 2–5、61–64 行与 Fly Island 的 `win32/icon.rs`、`win32/gdi_capture.rs` 存在 40、41 单元的短匹配，分别位于 Win32 导入与 `BITMAPINFOHEADER` 初始化，属于调用系统 API 的常用表达。6.1.8 重新实现的 GDI 双背景透明度恢复保持当前状态；旧图标实现的 GPL 来源保留。无新增长段算法复制证据。
- 微信旧 `unread` 聊天解析与历史 `wechat_summary.rs` 辅助进程已经不在现行代码。`messages.rs` 当前仅处理通知来源、ID 与时间，精确对照未出现旧微信会话代码长段匹配。`wechat_signals.rs` 11–15 行与岛仔 `src/player_seek.rs` 21–24 行共享 42 单元的 HWND→PID→查询进程映像结构，参数及目的有区别。这是 Windows 公共调用的短片段，尚无足够证据确认直接复制。继续记录岛仔来源及 MIT 文本。
- 邮箱旧凭据删除和域名校验已重新组织。现行 `mail.rs`、`mail/reader.rs` 未达到本轮 40 单元精确阈值；历史 Fly Island/岛仔线索仍在 THIRD_PARTY_NOTICES.md 中记录。

### 3. 其他匹配候选的处理

| 本项目位置 | 主要上游位置 | 人工复核 |
|---|---|---|
| `src-tauri/src/library.rs` 646–655 | 岛仔 `smtc.rs` 198–200、Fly Island `screenshot/capture.rs` 244–246 | 图片解码上限 4096、64 MiB 及 PNG 编码。共同参数值得保留来源记录；公共 image API 使用不能单独支持复制判定。 |
| `src-tauri/src/library.rs` 1130–1131 | Fly Island 测试、岛仔 `model.rs`、`doubao_quota_tests.rs`、`icons.rs`、`local_calendar.rs`、`theme.rs`、`claude_quota.rs`、`quota.rs` | 临时目录、进程 ID、时间戳及创建目录的测试代码；多个不相关文件均出现，短公共样式。 |
| `src-tauri/src/library.rs` 652–654 | 岛仔 `plugin_canvas_live_tests.rs` 313–315 | 图像读写、内存 Cursor 及输出 PNG 的惯用调用。 |
| `src-tauri/src/diagnostics.rs` 80、`phone_package.rs` 295–298、`translation_plugin.rs` 62–63 | Fly Island `config_transfer/transaction.rs` 40–44，岛仔 `api_quota.rs` 72 | 删除文件成功、文件不存在视作已完成、其他错误返回的 Rust 模式，最长 67 单元。 |
| `src-tauri/src/phone_package.rs` 184–187 | Fly Island `plugins/minimax/src/hooks.rs` 154–157 | `File::open`、`NotFound` 返回空值的错误处理。 |
| `plugins/island.phone-transfer/desktop.html` 148 | 三方若干文件 | 连字符注释分隔线导致 54 单元高重复匹配，属于非业务表达的误匹配。 |

匹配记录只归类证据强度，没有据此删除版权声明或更改程序。另对 10 个本项目图片和媒体文件与 Fly Island v3.2.7（57 个）、v3.5.0（90 个）及 Atrium（142 个）对应扩展名资源做 SHA-256 核对，未发现字节相同文件；岛仔本地快照没有这些扩展名的可比较文件。图像变形、历史设计参考及生成素材的完整创作过程仍不能据此认定。现有素材来源见 [assets-provenance.md](assets-provenance.md)。

## 四、依赖许可证及分发条件

1. Rust `cargo metadata --locked --offline --filter-platform x86_64-pc-windows-msvc --features phone-worker` 解析到 302 个活动包，包括本项目自身。名称、版本、许可与 `rust-dependencies.json` 全部相符；301 个第三方依赖有许可目录。549 份许可文件与本机实际构建依赖原文 SHA-256 相同。此前 `rust-license-files.json` 中 alloc-stdlib、clipboard-win、imap-proto、selectors、webview2-com、webview2-com-macros、webview2-com-sys 七项有空文件名，而目录的实际许可已存在。八份通过固定上游提交补充的许可或 README 已重新下载字节校验，全部相同；selectors 的 MPL 文本与 cssparser 自带全文哈希相同。本轮把这些实际文件与来源记录补入索引，复核无空值/缺文件。
2. 前端 24 项锁定依赖的实际安装清单许可字段均匹配。22 份许可文件与安装依赖原文相同；四个平台包中五份继承父包的许可证与父包文件相同，四份 PROVENANCE.txt 明确这一继承关系。未发现缺失许可目录。
3. 五项 MPL-2.0 包 cssparser 0.37.0、cssparser-macros 0.7.1、dtoa-short 0.3.5、option-ext 0.2.0、selectors 0.38.0 的实际锁定归档校验均匹配 Cargo.lock；逐文件对比为 24、6、6、8、22 个文件，未发现本地修改及被核查源码中的 Exhibit B 不兼容标记。现有 MPL-SOURCE.md 提供精确版本源码获取链接，保留原文及版权。分发义务依据 [MPL 2.0 第 3 条](https://www.mozilla.org/en-US/MPL/2.0/) 和 [Mozilla GPL 合并说明](https://www.mozilla.org/en-US/MPL/2.0/combining-mpl-and-gpl/)。
4. Microsoft WebView2 SDK 1.0.3800.47 重新从官方 NuGet 获取，所附 LICENSE.txt、NOTICE.txt，以及实际 x64 DLL、导入库和静态加载库均与缓存中的构建资源逐字节一致。[官方 NuGet 版本](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47)。WebView2 Runtime 仍遵守其独立许可。NSIS 实际构建工具 COPYING 与分发文本哈希一致。
5. [Fly Island](https://github.com/flyl1u/fly-island) 采用 GPLv3，[岛仔](https://github.com/Renly1994/xiaotang-daozai) 和 [Atrium Desktop](https://github.com/wynter-yaxley/atrium-desktop) 原创代码采用 MIT。两个 MIT 文本与对应审查提交 SHA-256 相同。Rust/前端实际清单中的 MIT、Apache-2.0、BSD、ISC、Unicode-3.0、Zlib、BSL、Unlicense、0BSD、CC0 等条款均已记录，按具体择一或组合条件保留许可证及通知。未发现明确不兼容的已登记许可证，源码内嵌第三方代码及服务许可仍有前述待确认范围。[MIT 许可文本](https://opensource.org/license/mit)。

## 五、八个插件和对应源码

| 插件 | 核验结果 |
|---|---|
| 番茄钟、消息、邮箱、速记 | `bundled_plugins.rs` 27–35 行的稳定 ID 和官方清单指向宿主实现。随主程序源码及许可分发，已包含于本轮扫描。 |
| 链接收集 1.0.17、网络流量 1.1.1 | 成品包清单、HTML 和图标与 `plugins/` 下对应可编辑源文件完全匹配。 |
| 手机互传 1.0.5 | 清单、包 SHA-256、P-256 签名及三个组件摘要验证通过。电脑与 Safari 页面与当前源文件字节相同；worker 入口、四个模块及嵌入的 Safari HTML 与 6.1.8 原始源码快照逐字节匹配。 |
| DeepSeek 翻译 1.0.3 | 清单、包 SHA-256、P-256 签名及三个组件摘要验证通过。两份 JSON 资源与当前源文件字节相同；worker 入口与 6.1.6 原始源码快照逐字节匹配。 |

两份原生包的 Cargo.toml、Cargo.lock 和 build.rs 与其原始版本对照，除宿主版本字段外一致。版本来源见 [native-plugin-provenance.json](native-plugin-provenance.json)。签名及源码对照证明所核内容一致，但本轮未对历史 worker 执行逐字节可重现构建，不能据此证明产物与源文件精确的编译因果关系。发布时应确保对应原始构建快照也可获取（互传 6.1.8、翻译 6.1.6），同时提供开发者签名说明和公开构建脚本。[原生插件开发规范](native-plugin-development.md)。发行私钥不是本轮交付内容；开发者可以使用自己的密钥及宿主公钥配置进行重新构建和运行。GPLv3 第 6 条在符合 User Product 等条件时的安装信息要求另需结合分发模式评估。

交付目录 `test-fixtures` 中的更旧签名互传/翻译包仅用于本地回归，在公开源码压缩包中不存在。若未来向第三方单独分发旧二进制，需要一并提供各自对应源码和许可，而不能以当前 worker 源码替代所有历史版本。

## 六、实际候选安装器及发布条件

- 候选 `Afloat-Island-6.1.11-Full-x64-Setup.exe` 的 SHA-256 为 `949CCF2BA160761997D3F8D0CBE70AB84D94AC6330FA749463864B44549E8ED9`，与生成的 `nsis-startup.exe` 相同。生成的 6.1.11 NSIS 脚本 985 行起含 GPL、MIT、第三方声明、WebView2 LICENSE/NOTICE、NSIS COPYING、MPL 源码链接及对应源码说明等明确复制条目；全部依赖文件位于源码内 `licenses/`。本机可用 tar 工具无法直接解包 NSIS，本轮用经过哈希确认的生成脚本、原始源码包与安装器资源清单复核，未进行完整 EXE 解包或真实安装。
- 已重新校验原 6.1.11 开发包的 900 项文件；GitHub 对应源码 ZIP 内 881 项校验通过，13 项关键源码/许可文件存在。源码 ZIP 无命中 data、test-fixtures、私钥文件等敏感路径。原安装器、原源码 ZIP 与既有校验值未更改。本轮新报告和修正后的版权材料在当前开发目录，待下次构建时纳入正式候选包。
- GPLv3 对公开分发的修改版要求保留原版权和许可、标明修改并在相应条件下提供对应源码及获取方式；MIT 要求保留作者及许可全文。已有本地对应源码与声明可以作为发布准备基础。公开发行时应在实际 EXE 下载处提供同版源码，并核对真实安装器内的最新声明、历史签名包对应源码、MPL 获取方式和许可证内容。仅存在本地源码或公开旧版本不能证明对所有收件人履行了对应源码提供义务。

### 发布前待办

1. **高优先级：** 查明 `outline.ts` 与无 Git 历史的本地 Fly 快照 `floatingOutline.ts` 的真实来源，确认相似实现的许可与修改记录。若无法证实授权，进一步评估按可确认的技术文档独立实现并留存来源证据的方案。
2. **高优先级：** 公开发布时使 6.1.11 实际分发二进制与对应源码、已签名 worker 的原始构建快照、许可及 SHA-256 一同可获得。历史修改日期、精确引入提交的缺项如实记录。
3. **中优先级：** 核实仍有短段共同 Win32/图像参数及历史 AI 生成代码的来源；目前没有新增长段未登记复制证据，不能仅靠相似度扫描排除未公开来源。
4. **另行处理：** 平台专项许可和商标近似检索仍见 [6.1.11 服务许可核查](service-permission-review-6.1.11.md) 与 [品牌核查](brand-review.md)。

本轮仅本地版权审计，未对功能作改动，未上传 GitHub。下一次正式分发应以完整核验结果与当时许可条件为准。
