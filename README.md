# Rewind for YouTube

English | [简体中文](./README.zh-CN.md)

A local-first Chrome extension that saves YouTube Home feed videos you scroll past, so you can always find them again after the feed refreshes or reshuffles.

[![Rewind for YouTube Demo Video](./docs/demo-poster.jpg)](./docs/demo.mp4)

> ▶ [Watch the full 1080p demo video (45s, with audio)](./docs/demo.mp4)

## Capabilities

- **Seen-only Home capture**: Records only items scrolled into view on YouTube Home (videos, music, mixes, playlists, Shorts, and live streams), skipping ads and placeholders. Items seen again in a new session bump to the top.
- **Side drawer**: Open via the bottom-right button, toolbar icon, or `Alt+Shift+R`. Groups items by browsing session and follows YouTube's light/dark theme.
- **Search highlights & local thumbnail OCR**: Searches titles, channels, and metadata with keyword highlighting. Optional on-device OCR lets you search text inside thumbnails (CJK & English).
- **Filters, pins & channel blocklist**: Filter by **All**, **Pinned**, **Videos**, **Music**, **Mixes**, **Playlists**, **Shorts**, **Live**, and **Unclicked**. Pinned videos survive the 3,000-item cap and smart clear; blocked channels can be restored anytime.
- **Anti-refresh mode**: Optionally open Home video left-clicks (including hovered inline previews) in a new tab so your feed never reshuffles when returning.
- **Quick actions & keyboard navigation**: Open channel pages, copy links, remove individual entries, and navigate with `↑` / `↓`, `Enter`, `/`, and `Esc`.
- **100% local & private**: All history and OCR cache stay in `chrome.storage.local` with zero data uploaded.

## Install

1. Clone or download this repo: `git clone https://github.com/loveRyujin/rewind-for-youtube.git`
2. Open `chrome://extensions` (works on Chrome, Edge, ego lite, and other Chromium browsers) and enable **Developer mode**.
3. Click **Load unpacked** and select the `rewind-for-youtube` folder.
4. Visit [YouTube Home](https://www.youtube.com/), scroll, then click the bottom-right button or press `Alt+Shift+R`.

## Credits & Disclaimer

- Inspired by [yetone/rewind-for-x](https://github.com/yetone/rewind-for-x).
- Not affiliated with Google LLC or YouTube.
