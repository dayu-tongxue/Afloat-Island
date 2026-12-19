# 安装及构建

从仓库 Release 下载 Windows x64 Full 安装器，退出正在运行的旧版后安装。首次启动检查小岛设置中的八个插件。插件实际分类数可能与插件数量不同。

源码构建：pnpm install --frozen-lockfile，pnpm check，node --test *.test.mjs，pnpm installer。
完整环境见 CONTRIBUTING.md。原生插件签名见 docs/native-plugin-development.md。
