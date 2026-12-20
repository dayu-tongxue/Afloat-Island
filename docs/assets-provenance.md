# 素材来源与许可

项目自有部分采用 GPL-3.0-only。Copyright (c) 2026 dayu-tongxue。

| 素材 | 来源及处理 |
|---|---|
| src-tauri/icons/logo.png、icon.ico、tray.png、tray.rgba | 6.1.5 用本项目生成脚本重新绘制，以此前用户提供的蓝色胶囊设计为风格参考；使用原创几何坐标、渐变和透明背景，无外部位图或字体输入。 |
| plugins/afloat-tools.link-collector/icon.png、afloat-tools.network-traffic/icon.png | 6.1.5 生成的通用链条、上下箭头几何图形；随附包分别更新到 1.0.17、1.1.1。 |
| plugin-dev/ 下四个图标 | 同一脚本生成；历史测试包 1.0.14 / 1.0.15 使用新图标，HTML 保持原样以测试升级。 |
| MacNavigationGlyph.tsx 和其他内置导航 SVG | 项目内手工路径与基本几何组合，历史会话包含用户选择和图标重绘要求。与 Fly Island 3.5.0 的长 SVG 路径精确匹配没有发现命中；不能据此证明所有历史参考图的版权。保留本项目手绘图形。 |
| AI 服务来源 | 6.1.6 起全部来源使用本项目字母标记，包括 Codex 的 Cx；移除读取本机官方图标的逻辑。服务名称和商标属于对应权利人。 |
| 字体 | 使用系统字体栈，没有随源码交付外部字体文件。 |
| 声音 | 查验项目文件及代码；没有独立 MP3/WAV 分发资源，系统提示和程序生成音频遵循相应实现。 |

重新生成命令（Windows PowerShell 5.1）：`powershell -NoProfile -File scripts/generate-original-icons.ps1`，然后 `node scripts/update-plugin-icons.mjs`。生成脚本和坐标作为素材可修改源码一并交付。

历史源文件及原始创作提交未全部可追溯，重绘位图是本次整改采用的处理方式。用户现有第三方自装插件及其图标由用户原设置保留。

## 2026-12-20 导航图标来源补充

开发者说明导航图标由本人使用 AI 生成。此为本人来源声明，现有 SVG 及图形实现作为可编辑源码保留。AI 生成服务具体名称、生成时的授权条款及原始生成记录未提供，尚无独立核验证据。

## 6.1.18 导航图标来源

据开发者声明，dayu-tongxue 使用 AI 生成导航图标并进行适配，现行 SVG 实现见 src/MacNavigationGlyph.tsx。macOS 仅描述视觉风格，项目与 Apple 无官方关联。生成工具、原始记录和适用条款尚待核实。经典导航图标已移除，历史记录保留。自定义插件图标由插件作者提供。微信、QQ、网易云音乐和 QQ 音乐的接入许可单独见 docs/service-permission-review-6.1.16.md。
