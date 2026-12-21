# Rewind for YouTube — 对话迁移上下文与需求规格

> 迁移自对话 `56ffcbb8-749a-46a4-9e57-9b58881f8a64`（2026-12-22）
> 参考开源项目：[yetone/rewind-for-x](https://github.com/yetone/rewind-for-x)

---

## 1. 背景与痛点
用户在 YouTube 网页端刷首页时，点进一个视频再返回，或者切标签页、点击左上角 Logo 回首页时，首页推荐流经常会刷新洗牌，刚刚看到想点但没来得及点的视频就找不回来了。

核心原因（前序对话已确认）：
1. YouTube 是单页应用（SPA），点返回不走浏览器 BFCache，由前端路由决定是否重载；
2. 播放页内存占用高，首页 `FEwhat_to_watch` 数据会缓存失效或被卸载重建；
3. 重新请求 `/youtubei/v1/browse` 时推荐算法会实时重排，并对刚才曝光未点的视频降权去重；
4. 点击左上角 YouTube Logo / 侧边栏「首页」会强制刷新，后台标签页内存休眠重载也会洗牌。

---

## 2. 参考架构（`yetone/rewind-for-x`）
- **Manifest V3 原生 Chrome 扩展**，零构建依赖，可直接通过 `chrome://extensions`「加载已解压的扩展程序」运行。
- 目录结构参考：
  - `manifest.json`（权限：`storage`、`offscreen`；快捷键 `Alt+Shift+R`；CSP 允许 `wasm-unsafe-eval` 以跑本地 Tesseract.js）
  - `background.js`（工具栏图标点击切换抽屉；后台队列调用 offscreen 对封面图做本地 OCR，增量持久化并汇报进度）
  - `content.js`（YouTube 首页观察与记录 + Shadow DOM 悬浮按钮与回看抽屉 UI）
  - `ocr/`（`offscreen.html`、`offscreen.js` + Tesseract.js 本地运行时，语言包从 jsDelivr 按需下载并缓存到 IndexedDB）
  - `_locales/en/messages.json`、`_locales/zh_CN/messages.json`（中英双语）
  - `icons/`（16/32/48/128 PNG 图标）

---

## 3. 已确认的 Rewind for YouTube 功能需求

### 3.1 首页视频捕获
- **仅记录首页**：监听 YouTube SPA 路由切换（`yt-navigate-finish`、`popstate`、URL 变化），只在 `/` 首页记录；跳过 `/watch`、`/results`、频道页等非首页路由。
- **只记看过的**：使用 `IntersectionObserver`（阈值 ≥ 50% 可见）记录真正滑到视野内的视频卡片，避免把屏幕外预加载的视频记入。
- **兼容新旧卡片结构**：
  - 传统卡片：`ytd-rich-item-renderer` / `ytd-rich-grid-media`
  - 新版锁屏卡片：`yt-lockup-view-model`
  - Shorts 货架卡片：`ytd-rich-shelf-renderer` / `ytm-shorts-lockup-view-model` / `ytd-reel-item-renderer`
- **过滤噪声**：跳过广告（`ytd-ad-slot-renderer`、`ytd-in-feed-ad-layout-renderer` 等）和骨架屏占位元素。
- **记录字段**：
  - `id`（YouTube 视频 ID，去重主键）
  - `url`（视频链接 `/watch?v=...` 或 `/shorts/...`）
  - `title`（标题）
  - `channel` / `channelUrl`（频道名与链接）
  - `thumb`（标准封面图 URL，如 `https://i.ytimg.com/vi/<id>/mqdefault.jpg`；OCR 可使用更清晰的 `hqdefault.jpg`）
  - `duration`（时长）
  - `meta`（观看次数、发布时间等副信息）
  - `kind`（`video` | `short` | `live` | `mix`）
  - `clicked`（是否曾点开过）
  - `seenAt`（看到时间戳）
  - `sessionId`（浏览批次 / 刷新时段，便于按时段分组）

### 3.2 本地存储
- 纯本地存入 `chrome.storage.local`，不上传任何数据。
- 上限 3000 条，按最新优先保留，支持一键清空。

### 3.3 回看抽屉与防刷新体验
- **入口**：右下角悬浮按钮 + 扩展栏图标 + 快捷键 `Alt+Shift+R`。
- **界面**：使用 Shadow DOM 样式隔离，自动跟随 YouTube 浅色 / 深色主题（`html[dark]`）。
- **展示与交互**：
  - 按浏览时段分组，最新看到的排在最上面；
  - 卡片展示封面图、时长角标、标题、频道名、观看/发布信息、类型标识及「已点开」状态；
  - 点击视频默认在**新标签页**打开，不打断当前首页；
  - **搜索**：支持关键词搜索标题、频道名以及**封面 OCR 识别出的文字**（兼容中英文）；
  - **筛选**：全部 / 视频 / Shorts / 直播 / 仅未点开；
  - **可选防刷新开关**：开启后，在 YouTube 首页左键点击视频卡片时改为新标签页打开，从源头避免点进视频再返回导致首页刷新。

### 3.4 封面图本地 OCR（已明确要求包含）
- 参考 `rewind-for-x` 的 `ocr/` 架构：使用 Manifest V3 `offscreen` 文档运行本地 Tesseract.js。
- 抽屉内提供 OCR 开关与状态显示（首次开启下载识别数据进度、后台识别剩余数量、就绪/错误重试）。
- OCR 结果保存在 `chrome.storage.local` 的 `ocr` 映射中（`videoId` 或 `thumbUrl -> text`），自动清理已被淘汰视频对应的 OCR 缓存。
- 封面图优先拉取较高清晰度（如 `hqdefault.jpg` / `sddefault.jpg`），并按浏览器语言自动选择识别语言（简体中文/繁体中文/日/韩 + 英文）。

---

## 4. 下一步
等待用户在新工作区对话中下达开始开发指令。
