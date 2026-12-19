# Island Rebuild 互传接口 v1

4.0.20 的原生功能包支持 `island.phone-transfer`。通用第三方页面还不能导入；旧版 `.island-plugin.json` 仍只声明宿主已经内建的页面。

- 功能包 `.island-plugin` 是 UTF-8 JSON，包含原始清单、ECDSA P-256 签名、Windows x64 Worker、独立电脑 HTML、Safari HTML，均用 Base64。签名覆盖域标识和原始清单；清单含三个 SHA-256、插件 ID、三段数字版本、架构和接口号。由发行者使用 `scripts/sign-phone-package.ps1` 生成。私钥不能进入源码或交付目录。
- 电脑页在无同源权限的 iframe 内运行，使用 `island-phone-v1` 消息频道。请求为 `{channel,id,method,args}`，回复为 `{channel,id,result}` 或 `{channel,id,error}`。宿主仅转接 `phone_transfer`（connect/status/approve/offer/stop）、`phone_pick_files`、`library_shelf`、`copy_pairing_link`；提交使用宿主条目 ID。参考 `plugin-dev/phone-desktop.tsx`。
- Worker 通过标准输入输出交换逐行 JSON。命令带 `api:1` 和请求编号，按同一编号返回。`probe` 返回插件 ID 和 CPU 架构；其余动作是 connect、status、approve、offer、stop。宿主控制原生文件选择和收件入库；Worker 本身以 Windows 用户身份运行，只能通过受信任发行者签发。
- 在项目根目录运行 `node plugin-dev/build-phone-page.mjs` 生成电脑 HTML；用 Cargo 的 `--features phone-worker --bin island-phone-transfer` 构建 Worker。主程序构建不启用该 feature。
