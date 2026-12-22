# Rewind for YouTube

English | [简体中文](./README.zh-CN.md)

A zero-build Manifest V3 Chrome extension that saves YouTube Home feed videos as you scroll past them, so you can always find videos that disappeared when YouTube refreshed or reshuffled your feed.

Inspired by [yetone/rewind-for-x](https://github.com/yetone/rewind-for-x).

## Features

- **Home feed capture only**: Watches YouTube Home (`/`) via SPA route events (`yt-navigate-finish`, `popstate`, URL check) and ignores `/watch`, `/results`, channel pages, and other routes.
- **Seen-only recording**: Uses `IntersectionObserver` (≥ 50% visible, or 40% of viewport height for tall cards) so offscreen preloaded cards aren't recorded.
- **Modern & legacy DOM support**: Handles `ytd-rich-item-renderer` / `ytd-rich-grid-media`, modern `yt-lockup-view-model`, and Shorts shelves (`ytm-shorts-lockup-view-model`, `ytd-reel-item-renderer`), while skipping ads, sponsored badges, and skeleton placeholders.
- **Shadow DOM drawer**: Opens via the bottom-right floating button, toolbar icon, or `Alt+Shift+R`. Automatically follows YouTube's light/dark theme (`html[dark]`).
- **Session grouping & filters**: Groups cards by browsing session/refresh time with filters for **All**, **Pinned**, **Videos**, **Shorts**, **Live**, and **Unclicked**, plus an **Opened** indicator.
- **Pinned bookmarks & smart clear**: Star videos you want to keep — pinned items are never evicted by the 3,000-item rolling cap, and two-click Clear offers **Clear unpinned** when both pinned and unpinned items exist.
- **Keyword highlighting**: Highlights matches across titles, channels, metadata, and OCR snippets (including CJK space-insensitive matches).
- **Quick actions & channel blocklist**: Click channel names to open the channel page; hover or select cards to pin, copy link, remove a single entry, or stop recording a channel (with an inline **Blocked** panel to unblock anytime).
- **Keyboard navigation**: Inside the drawer, use `↑` / `↓` to select cards, `Enter` to open in a new tab, `/` to focus search, and `Esc` to close.
- **Optional anti-refresh mode**: Toggle **Open Home videos in new tab** inside the drawer to intercept plain left-clicks on Home video cards and open them in a new tab so returning never reshuffles your feed.
- **Local thumbnail OCR**: Optional on-device OCR using bundled Tesseract.js v7 inside an MV3 `offscreen` document. Language data downloads once from jsDelivr with progress reporting and caches in IndexedDB. Search matches title, channel, metadata, and recognized thumbnail text (CJK space-insensitive).
- **100% local & private**: All records (up to 3,000 videos, newest first) and OCR results live only in `chrome.storage.local`. Evicted videos have their OCR cache cleaned up automatically.

## Install (Unpacked)

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select this repository folder (`rewind-for-youtube`).
4. Open [YouTube Home](https://www.youtube.com/) and scroll — click the bottom-right button or press `Alt+Shift+R` to open the drawer.

## Permissions & Privacy

| Permission | Purpose |
| --- | --- |
| `storage` | Store video history, filter preferences, and OCR cache in `chrome.storage.local` |
| `offscreen` | Run Tesseract.js WASM locally in an offscreen document without blocking the page |

No extra `host_permissions` are requested, and no data is ever uploaded.

## Project Structure

```text
rewind-for-youtube/
├── manifest.json            # MV3 manifest and permissions
├── background.js            # Toolbar toggle, OCR queue, and cache cleanup
├── content.js               # Home feed observer, anti-refresh hook, and Shadow DOM drawer
├── lib/youtube.js           # Pure extraction, filtering, merging, and search helpers
├── ocr/                     # Offscreen page, Tesseract.js v7 runtime, and licenses
├── _locales/                # English and Simplified Chinese messages
├── icons/                   # 16 / 32 / 48 / 128 PNG icons
├── tools/icons.py           # Pure Python stdlib icon generator
└── test/youtube.test.mjs    # Zero-dependency node:test unit tests
```

## Development & Verification

Zero build step required. Run checks with Node.js:

```bash
node --check lib/youtube.js content.js background.js ocr/offscreen.js
node --test test/youtube.test.mjs
```

Regenerate extension icons (requires Python 3 stdlib only):

```bash
python3 tools/icons.py
```

## Disclaimer

Not affiliated with Google LLC or YouTube.
