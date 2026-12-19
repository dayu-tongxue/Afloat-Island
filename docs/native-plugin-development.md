# Afloat Island 原生插件开发

使用 PowerShell 7、Rust MSVC 和 Windows SDK。运行 scripts/new-developer-key.ps1 -OutputDirectory <独立私有目录> 生成当前 Windows 用户保护的 P-256 密钥和公钥。请将密钥目录放在源码仓库外。

构建原生 worker：cargo build --locked --manifest-path src-tauri/Cargo.toml --features phone-worker --release --bin island-phone-transfer --bin island-translation

使用 scripts/sign-phone-package.ps1，传入 Worker、Desktop、Safari、Version、SigningKey、Output、PluginId。页面和配置位于源码 plugins/island.phone-transfer 与 plugins/island.translation 目录。脚本生成签名包并输出公钥。

测试宿主构建前将 ISLAND_PHONE_RELEASE_PUBLIC_KEY 设为 developer-public.txt 的内容，并使用独立测试数据目录。该构建仅信任相应测试公钥，随附正式签名资源需要替换为对应测试签名包才能验证。正式构建清除该环境变量，使用内置发布公钥。构建后按验收报告核实签名资源。

不要分发 developer.dpapi、PEM、凭据或个人运行数据。
