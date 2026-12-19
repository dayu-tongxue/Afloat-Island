# UI 维护说明

第三阶段使用统一分类栏和现有玻璃材质。页面中的列表、按钮、输入框和滚动条复用 src/style.css 的公共类。分类栏图标由 MacNavigationGlyph.tsx 及插件图标组件负责。

阶段形变、轮廓与位置参数由 motion.ts、outline.ts、panelSize.ts、position.ts 和 settings.ts 管理。液态玻璃由 GlassMaterial.tsx 和 LiquidBackdrop.tsx 绘制，玻璃图层显示由 glassLayers.ts 管理，波形由 waves.ts 管理。调整视觉参数后，使用相同桌面背景和缩放比例对比五条阶段路径。

测试页面至少覆盖 100%、150% 缩放，窄胶囊、长标题、多分类和高圆角。界面颜色、字号及间距以当前样式源文件为准，修改时同步检查插件页面。
