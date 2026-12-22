# Rewind for YouTube

[English](./README.md) | 简体中文

一个纯本地的 Chrome 扩展，在你刷 YouTube 首页时自动记下看过的视频。当推荐流刷新洗牌后，随时打开抽屉找回刚刚没来得及点开的视频。

[![Rewind for YouTube 演示视频](./docs/demo-poster.jpg)](./docs/demo.mp4)

> ▶ [观看完整 1080p 演示视频（45s，含音效）](./docs/demo.mp4)

## 核心能力

- **只记看过的首页视频**：仅记录滑入视野的首页推荐（视频、音乐、合辑、播放列表、Shorts、直播），自动过滤广告与占位内容；新一轮刷新再刷到的视频会顶到当前时段顶部。
- **侧边回看抽屉**：通过右下角悬浮按钮、工具栏图标或 `Alt + Shift + R` 打开，按浏览时段分组，自动跟随 YouTube 浅色 / 深色主题。
- **搜索高亮与封面文字识别（OCR）**：支持搜索标题、频道和副信息并高亮命中词；可选开启本地封面文字识别，直接搜索图片上的文字（兼容中英文）。
- **筛选、星标与频道屏蔽**：支持按 **全部 / 已星标 / 视频 / 音乐 / 合辑 / 播放列表 / Shorts / 直播 / 仅未点开** 筛选；星标收藏不受 3,000 条滚动淘汰影响，清空时自动保护已星标内容；可屏蔽不想记录的频道并随时恢复。
- **防刷新模式**：开启「首页左键新标签页打开」后，在首页普通左键点击视频（包括悬停预览封面）会改用新标签页打开，避免返回时首页被洗牌。
- **快捷操作与键盘导航**：支持点击频道直达、复制链接、单条删除，以及 `↑` / `↓` 选卡片、`Enter` 打开、`/` 聚焦搜索、`Esc` 关闭。
- **纯本地与隐私安全**：全部记录与识别缓存仅保存在浏览器本地（`chrome.storage.local`），不上传任何数据。

## 安装使用

1. 克隆或下载本仓库：`git clone https://github.com/loveRyujin/rewind-for-youtube.git`
2. 打开 `chrome://extensions`（Edge / ego lite 等 Chromium 内核浏览器同理），开启右上角 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选择 `rewind-for-youtube` 文件夹。
4. 打开 [YouTube 首页](https://www.youtube.com/) 浏览，点击右下角按钮或按 `Alt + Shift + R` 即可使用。

## 致谢与说明

- 灵感参考：[yetone/rewind-for-x](https://github.com/yetone/rewind-for-x)
- 本项目与 Google LLC 或 YouTube 无任何关联。
