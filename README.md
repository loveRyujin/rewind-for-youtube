# Rewind for YouTube

English | [简体中文](./README.zh-CN.md)

A local-first Chrome extension that saves YouTube Home feed videos you scroll past, so you can always find them again after the feed refreshes or reshuffles.

https://github.com/user-attachments/assets/631ff154-01e0-41be-aa71-0920ef26efa5

## Capabilities

- **Seen-only Home capture**: Records only items scrolled into view on YouTube Home (videos, music, mixes, playlists, Shorts, and live streams), skipping ads and placeholders. Items seen again in a new session bump to the top.
- **Side drawer**: Open via the bottom-right button, toolbar icon, or `Alt+Shift+R`. Groups items by browsing session and follows YouTube's light/dark theme.
- **Search highlights & local thumbnail OCR**: Searches titles, channels, and metadata with keyword highlighting. Optional on-device OCR lets you search text inside thumbnails (CJK & English).
- **Filters, pins & channel blocklist**: Filter by **All**, **Pinned**, **Videos**, **Music**, **Mixes**, **Playlists**, **Shorts**, **Live**, and **Unclicked**. Pinned videos survive the 3,000-item cap and smart clear; blocked channels can be restored anytime.
- **Anti-refresh mode**: Optionally open Home video left-clicks (including hovered inline previews) in a new tab so your feed never reshuffles when returning.
- **Quick actions & keyboard navigation**: Open channel pages, copy links, remove individual entries, and navigate with `↑` / `↓`, `Enter`, `/`, and `Esc`.
- **100% local & private**: All history and OCR cache stay in `chrome.storage.local` with zero data uploaded.

## Install

### Option 1: Install with an AI Agent

Copy and paste this prompt into Antigravity, Claude Code, Cursor, Codex, etc.:

```text
Help me install the Rewind for YouTube Chrome extension:
1. Clone https://github.com/loveRyujin/rewind-for-youtube.git into a permanent local folder (e.g. ~/Extensions/rewind-for-youtube — not a temp folder, since unpacked Chrome extensions must stay on disk).
2. Verify manifest.json is present (and run `node --test test/youtube.test.mjs` if Node.js is available).
3. Show me the exact folder path and guide me step by step to open chrome://extensions (or edge://extensions), enable Developer mode, click "Load unpacked", select the folder, and open https://www.youtube.com/ to confirm the bottom-right Rewind button appears.
4. Explain how to update later via `git pull` and clicking Reload on chrome://extensions.
```

### Option 2: Manual Install

1. Clone or download this repo: `git clone https://github.com/loveRyujin/rewind-for-youtube.git`
2. Open `chrome://extensions` (works on Chrome, Edge, ego lite, and other Chromium browsers) and enable **Developer mode**.
3. Click **Load unpacked** and select the `rewind-for-youtube` folder.
4. Visit [YouTube Home](https://www.youtube.com/), scroll, then click the bottom-right button or press `Alt+Shift+R`.

## Credits & Disclaimer

- Inspired by [yetone/rewind-for-x](https://github.com/yetone/rewind-for-x).
- Not affiliated with Google LLC or YouTube.
