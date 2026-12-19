# Island Rebuild 第三方页面插件 v1

复制 page-template，更换 manifest.json 里的 ID（例如 creator.clock）、名称、作者、简介、版本、推荐宽度，以及 index.html 和 icon.png。PNG 最大 128 × 128 / 64 KiB。页面 HTML 最大 1 MiB，CSS 和 JS 内联，不引用外部资源。用 Node 运行：

    node pack-page.mjs page-template MyPlugin.island-plugin

在 SDK 解压目录执行。若从源码根目录运行，脚本和模板路径前加 plugin-dev/。

在 设置 → 插件 → 导入插件 预览、确认。相同 ID 的更高版本会保留设置、推荐宽度覆盖和导航位置。宽度档 1/2/3 对应 480/560/640 逻辑像素；高度档仍由宿主设置。页面尺寸以容器为准，长内容在内部滚动。

页面可用 window.island.context() 获取 {theme, width, height}，也可监听 island-context 事件。设置通过 await island.loadSettings() / await island.saveSettings(value) 读写；最大 16 KiB JSON，仅限本插件自己的 ID。无设置时返回 null。异常以 Promise 拒绝报告。

插件运行在不具同源权限的 iframe，禁止远程资源、网络请求、表单、弹窗和外部页面导航；不开放系统文件、通用 Tauri 命令和原生程序。手机互传属于另一类签名原生插件，权限不共享。

提交示例时附作者、源码、真实小岛操作录屏、三档宽度和长内容测试结果。不要包含账号或密钥。

旧 .island-page 继续兼容。新版页面包声明 kind: page 和 settings.local 能力，只可保存自己的设置。

原生插件同样通过 .island-plugin 导入，但须发行方签名。签名清单声明 kind: native、插件标识、版本、宿主 API、架构、资源 SHA-256 与能力。宿主仅开放 phone-transfer.lan 和 translation.online 对应的既有接口。原生包不会因为改扩展名或声明能力而获得权限；第三方原生插件须提交源码、依赖和联网／文件权限说明，审核后再签发。旧 .island-translation 可直接导入。
