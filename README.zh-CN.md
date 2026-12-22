# Rewind for YouTube

[English](./README.md) | 简体中文

一个零构建依赖的 Manifest V3 Chrome 扩展，在你浏览 YouTube 首页时自动把**真正滑到视野内的视频**保存在本地。当推荐流因为返回、点 Logo 或标签页休眠重载而刷新洗牌时，随时一键回看刚才没来得及点开的视频。

灵感与架构参考：[yetone/rewind-for-x](https://github.com/yetone/rewind-for-x)。

## 为什么做这个？

在 YouTube 网页端刷首页时，点进视频再返回、切标签页休眠重载或点击左上角 Logo 回首页，推荐流经常会重新请求并洗牌，刚刚看到想点但还没点的视频就再也找不回来了。Rewind for YouTube 默默记下你在首页刷过的卡片，并在侧边抽屉里随时供你回看和搜索。

## 核心特性

- **仅在首页捕获**：监听 YouTube SPA 路由切换（`yt-navigate-finish`、`popstate` 及 URL 变化），只在 `/` 首页记录，跳过 `/watch`、`/results`、频道页等非首页路由。
- **只记录真正看过的内容**：使用 `IntersectionObserver`（卡片至少 50% 可见，长卡片至少占视口高度 40%），避免把屏幕外预加载的视频记入；并在 1.5 秒后自动补抓懒加载的时长、频道与副信息。
- **兼容新旧卡片结构**：支持传统 `ytd-rich-item-renderer` / `ytd-rich-grid-media`、新版及 2026 驼峰类名 `yt-lockup-view-model`，以及 Shorts 货架（`ytm-shorts-lockup-view-model`、`ytm-shorts-lockup-view-model-v2`、`ytd-reel-item-renderer`）。
- **噪声过滤**：自动跳过广告槽位、赞助角标（`Ad` / `Sponsored` / `广告` / `廣告` / `赞助` / `贊助` 等）和骨架屏占位元素，并剔除沉浸式翻译等插件注入的译文节点。
- **独立 Shadow DOM 抽屉**：样式完全隔离，自动跟随 YouTube 浅色 / 深色主题（`html[dark]`），避让右下角迷你播放器，并隔离 YouTube 全局快捷键（如 `k`/`j`/`l`/`/`/`f`/`Space`）。
- **时段分组与筛选**：按浏览 / 刷新批次自动分组，提供 **全部 / 已星标 / 视频 / Shorts / 直播 / 仅未点开** 筛选，并显示「已点开」状态标记。
- **星标暂存与智能清空**：点击星标钉住想看的视频，**不受 3,000 条滚动淘汰影响**；当列表中同时存在已星标与未星标视频时，两步清空会自动改为 **「清空未星标」** 以保护你的收藏。
- **搜索关键词高亮**：搜索时自动在标题、频道、副信息及封面 OCR 命中片段中高亮显示匹配词段（兼容中日文空格无关匹配）。
- **卡片快捷操作与频道屏蔽**：点击频道名直达频道页；悬停或选中卡片可一键星标、复制链接、删除单条记录或 **「不再记录该频道」**（抽屉内提供已屏蔽频道管理面板，随时取消屏蔽）。
- **纯键盘浏览**：抽屉内支持 `↑` / `↓` 选择卡片、`Enter` 新标签页打开、`/` 快速聚焦搜索框、`Esc` 关闭抽屉。
- **可选防刷新模式**：在抽屉内开启「首页左键新标签页打开」后，在 YouTube 首页普通左键点击视频卡片会改用新标签页打开，从源头避免点进视频再返回导致首页洗牌（不影响 3 点菜单、稍后再看、频道链接及 `Cmd`/`Ctrl` 组合点击）。
- **本地封面文字 OCR 检索**：内置 Tesseract.js v7，运行在 MV3 `offscreen` 文档中。开启后按浏览器语言自动选择识别语言（简体中文 / 繁体中文 / 日文 / 韩文 + 英文），首次从 jsDelivr 下载语言包并缓存至 IndexedDB，实时显示下载进度与剩余识别数量；搜索支持标题、频道、副信息及封面 OCR 文字（兼容中日文空格无关匹配），并高亮展示命中片段。
- **纯本地与隐私安全**：最多保留最近 3,000 条记录，所有视频记录和 OCR 缓存仅存储在 `chrome.storage.local`，自动清理已淘汰视频对应的 OCR 缓存，不上传任何数据。

## 安装与使用

### 加载已解压的扩展程序

支持 Chrome、Edge、ego lite 等基于 Chromium 的浏览器：

1. 克隆或下载本仓库到本地：
   ```bash
   git clone https://github.com/loveRyujin/rewind-for-youtube.git
   ```
2. 打开浏览器访问 `chrome://extensions`（Edge 为 `edge://extensions`）。
3. 开启右上角的 **「开发者模式」**。
4. 点击左上角 **「加载已解压的扩展程序」**，选择 `rewind-for-youtube` 目录。
5. 打开 [YouTube 首页](https://www.youtube.com/) 滑动浏览即可自动记录。

### 打开抽屉的 3 种方式

- 点击 YouTube 首页右下角的悬浮回退按钮
- 点击浏览器工具栏上的 **Rewind for YouTube** 图标（在非 YouTube 标签页点击会直接打开首页）
- 使用默认快捷键 **`Alt + Shift + R`**

### 常用功能说明

- **防刷新开关**：打开抽屉后勾选 **「首页左键新标签页打开」**，之后在首页左键点击视频不会覆盖当前首页。
- **封面文字 OCR**：点击搜索框右侧的扫描图标即可开启。首次开启会下载语言包（约几 MB，有圆形进度环与状态提示），识别完成后即可直接搜索封面上的文字。
- **清空记录**：点击顶部垃圾桶图标两次（防误触两步确认）即可清空全部记录与 OCR 缓存。

## 权限与隐私说明

| 权限 | 用途 |
| --- | --- |
| `storage` | 在本地 `chrome.storage.local` 中保存视频记录、筛选状态与 OCR 缓存 |
| `offscreen` | 创建本地后台文档运行 Tesseract.js WASM，避免阻塞页面或 Service Worker |

本扩展**不申请任何额外的 `host_permissions`**（封面图 CDN `i.ytimg.com` 与语言包 CDN `cdn.jsdelivr.net` 均直接支持 CORS），**不包含任何统计、埋点或远程上报**。

## 项目结构

```text
rewind-for-youtube/
├── manifest.json            # MV3 扩展清单与权限配置
├── background.js            # 工具栏点击响应、OCR 任务队列与缓存清理
├── content.js               # 首页观察、防刷新拦截与 Shadow DOM 抽屉 UI
├── lib/
│   └── youtube.js           # 卡片提取、过滤、合并与搜索归一化纯函数（浏览器/Node 共用）
├── ocr/
│   ├── offscreen.html       # Offscreen OCR 宿主页面
│   ├── offscreen.js         # 语言包下载、IndexedDB 缓存与 Tesseract.js 识别逻辑
│   └── tesseract*.{js,wasm} # 本地内置 Tesseract.js v7 运行时与许可证
├── _locales/
│   ├── en/messages.json     # 英文文案
│   └── zh_CN/messages.json  # 简体中文文案
├── icons/                   # 16 / 32 / 48 / 128 PNG 扩展图标
├── tools/
│   └── icons.py             # 纯 Python 标准库图标生成脚本
└── test/
    └── youtube.test.mjs     # 基于 node:test 的单元测试
```

## 开发与验证

本项目无需安装 `npm` 依赖或执行打包构建，可直接使用 Node.js 验证：

```bash
node --check lib/youtube.js content.js background.js ocr/offscreen.js
node --test test/youtube.test.mjs
```

如需重新生成扩展图标（仅依赖 Python 3 标准库）：

```bash
python3 tools/icons.py
```

修改代码后，在 `chrome://extensions` 中点击本扩展的刷新图标，并刷新 YouTube 标签页即可生效。

## 致谢与免责声明

- 致谢 [yetone/rewind-for-x](https://github.com/yetone/rewind-for-x) 提供优秀的架构与交互参考。
- 本项目与 Google LLC 或 YouTube 无任何关联。
