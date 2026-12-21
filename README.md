# Rewind for YouTube

A zero-build Manifest V3 Chrome extension that saves YouTube Home feed videos as you scroll past them, so you can always find videos that disappeared when YouTube refreshed or reshuffled your feed.

Inspired by [yetone/rewind-for-x](https://github.com/yetone/rewind-for-x).

## Features

- **Home feed capture only**: Watches YouTube Home (`/`) via SPA route events (`yt-navigate-finish`, `popstate`, URL check) and ignores `/watch`, `/results`, channel pages, and other routes.
- **Seen-only recording**: Uses `IntersectionObserver` (≥ 50% visible, or 40% of viewport height for tall cards) so offscreen preloaded cards aren't recorded.
- **Modern & legacy DOM support**: Handles `ytd-rich-item-renderer` / `ytd-rich-grid-media`, modern `yt-lockup-view-model`, and Shorts shelves (`ytm-shorts-lockup-view-model`, `ytd-reel-item-renderer`), while skipping ads, sponsored badges, and skeleton placeholders.
- **Shadow DOM drawer**: Opens via the bottom-right floating button, toolbar icon, or `Alt+Shift+R`. Automatically follows YouTube's light/dark theme (`html[dark]`).
- **Session grouping & filters**: Groups cards by browsing session/refresh time with filters for **All**, **Videos**, **Shorts**, **Live**, and **Unclicked**, plus an **Opened** indicator.
- **Optional anti-refresh mode**: Toggle **Open Home videos in new tab** inside the drawer to intercept plain left-clicks on Home video cards and open them in a new tab so returning never reshuffles your feed.
- **Local thumbnail OCR**: Optional on-device OCR using bundled Tesseract.js v7 inside an MV3 `offscreen` document. Language data downloads once from jsDelivr with progress reporting and caches in IndexedDB. Search matches title, channel, metadata, and recognized thumbnail text (CJK space-insensitive).
- **100% local & private**: All records (up to 3,000 videos, newest first) and OCR results live only in `chrome.storage.local`. Evicted videos have their OCR cache cleaned up automatically.

## Install (Unpacked)

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select this repository folder (`rewind-for-youtube`).
4. Open [YouTube Home](https://www.youtube.com/) and scroll — click the bottom-right button or press `Alt+Shift+R` to open the drawer.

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
