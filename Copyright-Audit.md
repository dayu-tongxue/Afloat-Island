# Afloat Island 6.1.6 版权整改记录

以 6.1.5 为基线，完成 2026-12-18 审查中明确的发布许可及品牌整改。

## 许可证与对应源码

- Microsoft.Web.WebView2 SDK 1.0.3800.47 的官方 NuGet 包中 x64 三个加载库与 webview2-com-sys 0.39.1 构建缓存文件 SHA-256 全部一致。独立原始 LICENSE.txt、NOTICE.txt 和来源记录随源码及安装器提供。
- NSIS COPYING 来自本项目实际安装器工具缓存，保留压缩模块许可和相应链接例外。WebView2 Evergreen Runtime 由 Microsoft 引导安装，遵循其独立许可。
- 五个 MPL 依赖对应源码下载链接及原始归档校验记录在 licenses/MPL-SOURCE.md 与 MPL-SOURCE-INTEGRITY.json，安装后可直接查阅。301 项第三方 Rust 依赖、24 项前端依赖的许可清单继续保留。
- 主程序、音乐模块、文件图标、微信和折射技术的上游版权和来源继续保留。补充微信 Job Object API 相似来源记录，历史精确引入提交仍待核实。
- 发行源码说明位于 licenses/SOURCE-AVAILABILITY.md，GitHub CI 从同一提交归档源码并与 EXE 一起进入 Release 草稿。实际仓库地址及发布日需要在正式发布时确认。

## 品牌与插件

- 设置中的名称改为圆润实心风格，配置字段保留。AI 来源使用 Cx/CC/DS/WB 字母标识，移除本机官方图标提取命令。品牌声明随安装器提供。
- 软件名称 Afloat Island 保留，普通公开搜索没有得到确切同名软件及商标登记的证明，目标市场近似商标注册状态尚未通过正式数据库确认。中国查询需登录，WIPO 禁止自动查询；详见 docs/brand-review.md。历史素材的全部权利记录仍不能追溯。
- 手机互传 1.0.4、翻译 1.0.3 均从 6.1.6 锁定源码重新编译并用现有发布密钥签名，组件及签名包哈希由 docs/native-plugin-provenance.json 记录。旧签名验证仍兼容，覆盖安装保留已安装有效插件。链接收集 1.0.17、网速 1.1.1 和其他插件沿用 6.1.5。
- 原生插件开发指南已经修正页面路径。发布私钥继续留在本机原有 DPAPI 目录，不进入任何归档。

## 待完成的外部确认

商标正式检索及须使用账号的真实服务测试有环境限制；历史源码及参考素材的全部授权记录未完全核实。实际 GitHub 发布需要同版源码可下载并核对发布页。该记录是技术审查证据，无法保证不存在版权或商标争议。

## 自动化及发布资源检查

- pnpm check 通过，前端回归 109 项通过。
- Rust 68 项通过，9 项真实媒体测试跳过，包含旧版页面插件数据迁移和原生签名包验证。
- 两个新签名包以当前发布公钥独立验签、组件哈希匹配。
- 完整 NSIS 安装器构建成功，构建脚本确认 WebView2 LICENSE/NOTICE、NSIS COPYING、MPL-SOURCE/MPL-SOURCE-INTEGRITY、BRAND-NOTICES、SOURCE-AVAILABILITY 全部进入安装器。
- 常见密钥和机器专属路径扫描未发现命中。
- 真机安装尚未验证，商标正式查询尚未完成，未上传 GitHub。

## 独立源码重建验证

- 公开源码 ZIP 解压并校验 860 项，通过。
- 换机交接 ZIP 解压并校验 874 项，通过。
- 公开源码重新安装锁定依赖、类型检查和完整 NSIS 构建成功。
- 实际 NSIS 工具版本为 3.11，已核对 COPYING 原文。
- 301 个 Rust 第三方依赖和 24 个前端依赖的许可目录均存在。
- Microsoft SDK LICENSE.txt、NOTICE.txt 和 NSIS COPYING 与收集的原件哈希一致。
- 真实 Windows 安装及正式商标数据库查询仍未确认。
