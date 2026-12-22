(() => {
  'use strict';

  const YT = globalThis.__REWIND_YT__;
  if (!YT) return;

  const {
    MAX_ITEMS,
    SESSION_GAP,
    CARD_SELECTOR,
    isHomeUrl,
    resolveHomeVideoClick,
    extractCard,
    norm,
    channelKey,
    isChannelBlocked,
    trimItems,
    highlightRanges,
    upsertItem,
    mergeItems,
    matchesFilter,
    matchItem,
    shouldStartNewDivider,
  } = YT;

  const PAGE = 80;
  const alive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };
  const msgCache = new Map();
  const t = (k, ...subs) => {
    if (!subs.length && msgCache.has(k)) return msgCache.get(k);
    if (!alive()) return k;
    try {
      const msg = chrome.i18n.getMessage(k, subs.map(String)) || k;
      if (!subs.length) msgCache.set(k, msg);
      return msg;
    } catch {
      return k;
    }
  };
  const isHome = () => isHomeUrl(location);

  let tornDown = false;
  let pollTimer = 0;
  let saveTimer = 0;
  let renderTimer = 0;
  let armTimer = 0;
  function teardown() {
    if (tornDown) return;
    tornDown = true;
    clearInterval(pollTimer);
    clearTimeout(saveTimer);
    clearTimeout(renderTimer);
    clearTimeout(armTimer);
    pollTimer = saveTimer = renderTimer = armTimer = 0;
    try { mo.disconnect(); } catch {}
    try { themeMo.disconnect(); } catch {}
    try { io.disconnect(); } catch {}
    observed.clear();
    window.removeEventListener('click', handlePageClick, true);
    window.removeEventListener('auxclick', handlePageClick, true);
    window.removeEventListener('yt-navigate-finish', onRouteChange);
    window.removeEventListener('popstate', onRouteChange);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onWinKeyDown);
  }

  /** id -> item */
  const items = new Map();
  let blockedChannels = [];
  let currentSessionId = String(Date.now());
  let lastRecordedAt = 0;

  // ------------------------------------------------------------------ storage

  function sorted() {
    return [...items.values()].sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
  }
  function save() {
    if (!alive()) {
      teardown();
      return;
    }
    clearTimeout(saveTimer);
    saveTimer = 0;
    const arr = trimItems(sorted(), MAX_ITEMS);
    if (arr.length < items.size) {
      items.clear();
      for (const it of arr) items.set(it.id, it);
    }
    chrome.storage.local.set({ items: arr }).catch(() => {});
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 800);
  }
  function saveNow(extra) {
    if (!alive()) {
      teardown();
      return;
    }
    clearTimeout(saveTimer);
    saveTimer = 0;
    const arr = trimItems(sorted(), MAX_ITEMS);
    if (arr.length < items.size) {
      items.clear();
      for (const it of arr) items.set(it.id, it);
    }
    chrome.storage.local.set({ items: arr, ...(extra || {}) }).catch(() => {});
  }

  function ensureSession(now) {
    if (lastRecordedAt && now - lastRecordedAt > SESSION_GAP) {
      currentSessionId = String(now);
    }
    return currentSessionId;
  }

  function startNewSession() {
    currentSessionId = String(Date.now());
  }

  function recordCard(el, opts) {
    if (!alive()) {
      teardown();
      return null;
    }
    const data = extractCard(el);
    if (!data) return null;
    if (isChannelBlocked(data, blockedChannels)) return null;
    const now = Date.now();
    const sessionId = ensureSession(now);
    if (opts?.clicked) data.clicked = true;
    const changed = upsertItem(items, data, { sessionId, now });
    if (changed) {
      lastRecordedAt = now;
      scheduleSave();
      if (open) scheduleRender();
    }
    return items.get(data.id) || data;
  }

  function markClickedById(id, fallbackData) {
    if (!alive()) {
      teardown();
      return;
    }
    if (!id) return;
    const now = Date.now();
    const prev = items.get(id);
    if (prev) {
      if (prev.clicked) return;
      items.set(id, { ...prev, clicked: true });
    } else if (fallbackData) {
      const sessionId = ensureSession(now);
      upsertItem(items, { ...fallbackData, clicked: true }, { sessionId, now });
    } else {
      return;
    }
    scheduleSave();
    if (open) scheduleRender();
  }

  // ----------------------------------------------------------------- watching

  const io = new IntersectionObserver(
    (entries) => {
      if (!alive()) {
        teardown();
        return;
      }
      if (!isHome()) return;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const shownH = e.intersectionRect.height;
        const targetH = e.boundingClientRect.height;
        if (targetH <= 0) continue;
        if (shownH >= Math.min(targetH * 0.5, window.innerHeight * 0.4)) {
          const el = e.target;
          recordCard(el);
          // Re-extract after a short delay to catch lazy-loaded duration/meta/channel.
          setTimeout(() => {
            if (el.isConnected && isHome()) recordCard(el);
          }, 1500);
        }
      }
    },
    { threshold: [0, 0.25, 0.5, 0.75, 1] }
  );

  const observed = new Set();
  let scanQueued = false;

  function scanRoot() {
    const activeHomeBrowse = document.querySelector('ytd-browse[page-subtype="home"]:not([hidden])');
    if (activeHomeBrowse) return activeHomeBrowse;
    return document;
  }

  function scan() {
    scanQueued = false;
    for (const el of observed) {
      if (!el.isConnected) {
        io.unobserve(el);
        observed.delete(el);
      }
    }
    if (!isHome()) return;
    const scope = scanRoot();
    for (const el of scope.querySelectorAll(CARD_SELECTOR)) {
      if (observed.has(el)) continue;
      // Skip nested matched cards (e.g., ytm-shorts-lockup-view-model inside ytd-rich-item-renderer)
      if (el.parentElement?.closest(CARD_SELECTOR)) continue;
      if (el.closest('[hidden]')) continue;
      observed.add(el);
      io.observe(el);
    }
  }

  const mo = new MutationObserver(() => {
    if (!alive()) {
      teardown();
      return;
    }
    if (!scanQueued) {
      scanQueued = true;
      requestAnimationFrame(scan);
    }
  });

  // ------------------------------------------------ click & anti-refresh hook

  let preventRefresh = false;
  const HOME_NAV_SELECTOR = 'a#logo, ytd-guide-entry-renderer a[href="/"], ytd-mini-guide-entry-renderer a[href="/"]';

  function findInPath(path, selector) {
    for (const node of path) {
      if (node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(selector)) {
        return node;
      }
    }
    return null;
  }

  function reobserveAll() {
    io.disconnect();
    observed.clear();
    scan();
  }

  function handlePageClick(e) {
    if (!alive()) {
      teardown();
      return;
    }
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (path.includes(host)) return;

    // Clicking Home logo or Guide Home link while already on Home starts a new session.
    if (e.type === 'click' && e.button === 0 && isHome() && findInPath(path, HOME_NAV_SELECTOR)) {
      startNewSession();
      setTimeout(() => {
        if (alive() && isHome()) reobserveAll();
      }, 600);
      return;
    }

    if (!isHome()) return;

    const hit = resolveHomeVideoClick(path);
    if (!hit) return;

    // Ensure the video is recorded and marked as clicked.
    if (hit.cardEl) {
      const rec = recordCard(hit.cardEl, { clicked: true });
      if (!rec) markClickedById(hit.parsed.id);
    } else {
      const scope = scanRoot();
      const matchingLink = scope.querySelector(`a[href*="${hit.parsed.id}"]`);
      const underlyingCard = matchingLink?.closest(CARD_SELECTOR) || null;
      const rec = underlyingCard ? recordCard(underlyingCard, { clicked: true }) : null;
      if (!rec) markClickedById(hit.parsed.id);
    }

    const isPlainLeftClick =
      e.type === 'click' &&
      e.button === 0 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey &&
      !e.defaultPrevented;

    if (preventRefresh && isPlainLeftClick) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      window.open(hit.parsed.url, '_blank', 'noopener');
    }
  }

  window.addEventListener('click', handlePageClick, true);
  window.addEventListener('auxclick', handlePageClick, true);

  // ---------------------------------------------------------------------- UI

  const svg = (d, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON_REWIND = svg(
    'M12 3.5a8.5 8.5 0 1 1-8.3 10.3h2.06A6.5 6.5 0 1 0 7.4 7.4L10 10H3.5V3.5l2.5 2.5A8.47 8.47 0 0 1 12 3.5Zm-1 4.25h1.75v4.27l3.13 1.8-.88 1.52-4-2.31V7.75Z'
  );
  const ICON_CLOSE = svg('M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4Z');
  const ICON_SEARCH = svg(
    'M10.25 3.75a6.5 6.5 0 1 0 3.96 11.65l4.32 4.32 1.41-1.41-4.32-4.32A6.5 6.5 0 0 0 10.25 3.75Zm-4.5 6.5a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0Z',
    'lead'
  );
  const ICON_TRASH = svg(
    'M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h2l.8 10h6.4L16 9h2l-.95 12H6.95L6 9Zm4 1.5h1.5V17H10v-6.5Zm2.5 0H14V17h-1.5v-6.5Z'
  );
  const ICON_OCR = svg(
    'M3.5 3.5h5v2h-3v3h-2v-5Zm12 0h5v5h-2v-3h-3v-2Zm-12 12h2v3h3v2h-5v-5Zm15 0h2v5h-5v-2h3v-3ZM8 8h8v2h-3v6h-2v-6H8V8Z',
    'glyph'
  );
  const ICON_STAR_OUTLINE = svg(
    'm12 17.27 6.18 3.73-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27Zm0-2.34-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 5.63l1.7 4.03 4.38.38-3.32 2.88 1 4.28L12 14.93Z'
  );
  const ICON_STAR_FILL = svg(
    'm12 17.27 6.18 3.73-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27Z'
  );
  const ICON_LINK = svg(
    'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1ZM8 13h8v-2H8v2Zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5Z'
  );
  const ICON_CHECK = svg('M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z');
  const ICON_BLOCK = svg(
    'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2ZM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.9 7.9 0 0 1 4 12Zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.9 7.9 0 0 1 20 12c0 4.42-3.58 8-8 8Z'
  );
  const ICON_REMOVE = svg(
    'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41Z'
  );

  const CSS = `
    :host { all: initial; }
    :host {
      --bg: #ffffff;
      --fg: #0f0f0f;
      --muted: #606060;
      --line: rgba(0, 0, 0, 0.08);
      --edge: rgba(0, 0, 0, 0.14);
      --hover: rgba(0, 0, 0, 0.05);
      --press: rgba(0, 0, 0, 0.1);
      --field: #f2f2f2;
      --chip-bg: rgba(0, 0, 0, 0.05);
      --accent: #e62117;
      --accent-soft: rgba(230, 33, 23, 0.1);
      --ok: #065fd4;
      --ok-soft: rgba(6, 95, 212, 0.1);
      --star: #c98a00;
      --star-soft: rgba(245, 180, 0, 0.16);
      --hl-bg: rgba(255, 212, 59, 0.55);
      --hl-fg: #0f0f0f;
      --danger: #cc0000;
      --sheet-edge: transparent;
      --sheet-shadow: -8px 0 32px rgba(0, 0, 0, 0.16), -1px 0 4px rgba(0, 0, 0, 0.06);
      --dock-bg: rgba(255, 255, 255, 0.9);
      --dock-glow: 0 4px 18px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.06);
      font: 14px/20px Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      color: var(--fg);
      -webkit-font-smoothing: antialiased;
    }
    :host([data-theme="dark"]) {
      --bg: #0f0f0f;
      --fg: #f1f1f1;
      --muted: #aaaaaa;
      --line: rgba(255, 255, 255, 0.1);
      --edge: rgba(255, 255, 255, 0.18);
      --hover: rgba(255, 255, 255, 0.08);
      --press: rgba(255, 255, 255, 0.15);
      --field: #222222;
      --chip-bg: rgba(255, 255, 255, 0.1);
      --accent: #ff4e45;
      --accent-soft: rgba(255, 78, 69, 0.16);
      --ok: #3ea6ff;
      --ok-soft: rgba(62, 166, 255, 0.15);
      --star: #f5b400;
      --star-soft: rgba(245, 180, 0, 0.16);
      --hl-bg: rgba(245, 180, 0, 0.35);
      --hl-fg: #ffffff;
      --danger: #ff6b6b;
      --sheet-edge: rgba(255, 255, 255, 0.12);
      --sheet-shadow: -8px 0 32px rgba(0, 0, 0, 0.55);
      --dock-bg: rgba(28, 28, 28, 0.88);
      --dock-glow: 0 4px 20px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.12);
    }
    * { box-sizing: border-box; }
    svg { width: 20px; height: 20px; fill: currentColor; display: block; flex: none; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
    :focus { outline: none; }
    :focus-visible { outline: 2px solid var(--ok); outline-offset: 2px; }

    .fab {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483000;
      width: 52px;
      height: 52px;
      border-radius: 16px;
      display: grid;
      place-items: center;
      background: var(--dock-bg);
      color: var(--fg);
      box-shadow: var(--dock-glow);
      -webkit-backdrop-filter: blur(12px);
      backdrop-filter: blur(12px);
      transition: background-color 0.2s ease, transform 0.12s cubic-bezier(0.23, 1, 0.32, 1), bottom 0.2s ease;
    }
    .fab svg { width: 26px; height: 26px; }
    .fab:active { transform: scale(0.95); }
    .fab[hidden] { display: none; }
    @media (hover: hover) and (pointer: fine) {
      .fab:hover { background: var(--field); }
    }

    .panel {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      z-index: 2147483001;
      width: min(440px, 100vw);
      display: flex;
      flex-direction: column;
      background: var(--bg);
      border-left: 1px solid var(--sheet-edge);
      box-shadow: var(--sheet-shadow);
      transform: translateX(100%);
      visibility: hidden;
      transition: transform 0.18s cubic-bezier(0.23, 1, 0.32, 1), visibility 0s linear 0.18s;
    }
    .panel.open {
      transform: none;
      visibility: visible;
      transition: transform 0.26s cubic-bezier(0.23, 1, 0.32, 1), visibility 0s;
    }
    @media (prefers-reduced-motion: reduce) {
      .panel { transform: none; opacity: 0; transition: opacity 0.18s ease, visibility 0s linear 0.18s; }
      .panel.open { opacity: 1; transition: opacity 0.18s ease, visibility 0s; }
    }

    header {
      padding: env(safe-area-inset-top, 0px) 16px 10px;
      border-bottom: 1px solid var(--line);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 4px;
      height: 52px;
    }
    .brand-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
      margin-right: 4px;
      flex: none;
    }
    h2 {
      margin: 0;
      font-size: 18px;
      line-height: 24px;
      font-weight: 700;
    }
    .count {
      margin-left: 6px;
      color: var(--muted);
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
    .spacer { flex: 1; }
    .icon {
      height: 36px;
      min-width: 36px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      color: var(--fg);
      transition: background-color 0.2s ease, color 0.2s ease;
    }
    .icon:active { background: var(--press); }
    .clear { color: var(--muted); }
    .clear .label { display: none; font-size: 13px; font-weight: 600; }
    .clear.armed { color: var(--danger); padding: 0 12px 0 10px; background: var(--accent-soft); }
    .clear.armed .label { display: inline; }
    @media (hover: hover) and (pointer: fine) {
      .icon:hover { background: var(--hover); }
      .clear:hover { color: var(--danger); background: var(--accent-soft); }
    }

    .field { position: relative; }
    .field .lead {
      position: absolute;
      left: 14px;
      top: 11px;
      width: 18px;
      height: 18px;
      color: var(--muted);
      pointer-events: none;
    }
    .search {
      width: 100%;
      height: 40px;
      padding: 0 46px 0 42px;
      border-radius: 999px;
      border: 1px solid transparent;
      background: var(--field);
      color: var(--fg);
      font: inherit;
      outline: none;
    }
    .search:focus { border-color: var(--ok); background: var(--bg); }
    .search:focus + .lead { color: var(--ok); }
    .search::placeholder { color: var(--muted); }
    .search::-webkit-search-cancel-button { display: none; }

    .ocr {
      position: absolute;
      right: 2px;
      top: 2px;
      width: 36px;
      height: 36px;
      border-radius: 999px;
      display: grid;
      place-items: center;
      color: var(--muted);
      transition: background-color 0.2s ease, color 0.2s ease;
    }
    .ocr svg { grid-area: 1 / 1; }
    .ocr .glyph { width: 18px; height: 18px; }
    .ocr[aria-pressed="true"] { color: var(--ok); }
    .ocr.error { color: var(--danger); }
    .ocr:active { background: var(--press); }
    .ring { width: 32px; height: 32px; transform: rotate(-90deg); opacity: 0; transition: opacity 0.2s ease; }
    .ring circle { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
    .ring .track { opacity: 0.2; }
    .ring .bar { stroke-dasharray: 100; transition: stroke-dashoffset 0.2s linear; }
    .ocr.loading .ring { opacity: 1; }
    @media (hover: hover) and (pointer: fine) {
      .ocr:hover { background: var(--hover); }
    }

    .chips {
      display: flex;
      gap: 8px;
      margin: 10px -16px 0;
      padding: 0 16px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .chips::-webkit-scrollbar { display: none; }
    .chip {
      flex: none;
      height: 30px;
      padding: 0 12px;
      border-radius: 8px;
      background: var(--chip-bg);
      font-size: 13px;
      line-height: 30px;
      font-weight: 500;
      color: var(--fg);
      transition: background-color 0.12s ease, color 0.12s ease;
    }
    .chip[aria-pressed="true"] {
      background: var(--fg);
      color: var(--bg);
    }
    @media (hover: hover) and (pointer: fine) {
      .chip[aria-pressed="false"]:hover { background: var(--press); }
    }

    .subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 10px;
      min-height: 24px;
    }
    .toggle {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
      cursor: pointer;
      user-select: none;
      min-width: 0;
    }
    .toggle .switch {
      position: relative;
      width: 30px;
      height: 17px;
      border-radius: 999px;
      background: var(--edge);
      flex: none;
      transition: background-color 0.18s ease;
    }
    .toggle .switch::after {
      content: '';
      position: absolute;
      left: 2px;
      top: 2px;
      width: 13px;
      height: 13px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
      transition: transform 0.18s cubic-bezier(0.23, 1, 0.32, 1);
    }
    .toggle[aria-checked="true"] .switch { background: var(--accent); }
    .toggle[aria-checked="true"] .switch::after { transform: translateX(13px); }
    .toggle[aria-checked="true"] { color: var(--fg); }
    .toggle .tlabel { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .subbar-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: none;
      max-width: 55%;
      min-width: 0;
    }
    .ocr-pill, .blocked-pill {
      font-size: 11px;
      line-height: 16px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ok-soft);
      color: var(--ok);
      white-space: nowrap;
      flex: 0 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ocr-pill[hidden], .blocked-pill[hidden] { display: none; }
    .ocr-pill.error {
      background: var(--accent-soft);
      color: var(--danger);
      cursor: pointer;
    }
    .ocr-pill.ready {
      background: var(--chip-bg);
      color: var(--muted);
    }
    .blocked-pill {
      background: var(--chip-bg);
      color: var(--muted);
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .blocked-pill[aria-expanded="true"] {
      background: var(--fg);
      color: var(--bg);
    }
    @media (hover: hover) and (pointer: fine) {
      .blocked-pill:hover { color: var(--fg); background: var(--press); }
    }
    .blocked-panel {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed var(--line);
    }
    .blocked-panel[hidden] { display: none; }
    .blocked-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 24px;
      padding: 0 4px 0 9px;
      border-radius: 999px;
      background: var(--chip-bg);
      color: var(--fg);
      font-size: 11.5px;
      max-width: 100%;
    }
    .blocked-chip span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 180px;
    }
    .unblock-btn {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: var(--muted);
    }
    .unblock-btn svg { width: 12px; height: 12px; }
    @media (hover: hover) and (pointer: fine) {
      .unblock-btn:hover { background: var(--press); color: var(--fg); }
    }

    .list {
      flex: 1;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      padding-bottom: env(safe-area-inset-bottom, 0px);
    }
    .sep {
      position: sticky;
      top: 0;
      z-index: 2;
      padding: 8px 16px 6px;
      font-size: 12px;
      line-height: 16px;
      font-weight: 600;
      color: var(--muted);
      background: var(--bg);
      border-bottom: 1px solid var(--line);
    }
    .card {
      position: relative;
      display: flex;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--line);
      color: inherit;
      transition: background-color 0.16s ease, box-shadow 0.16s ease;
    }
    .card.active {
      background: var(--hover);
      box-shadow: inset 3px 0 0 var(--ok);
    }
    .card:focus-visible { outline-offset: -2px; }
    @media (hover: hover) and (pointer: fine) {
      .card:hover { background: var(--hover); }
    }
    .thumb-wrap {
      position: relative;
      display: block;
      width: 148px;
      aspect-ratio: 16 / 9;
      flex: none;
      border-radius: 8px;
      overflow: hidden;
      background: var(--field);
      text-decoration: none;
    }
    .thumb-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .thumb-badge {
      position: absolute;
      right: 4px;
      bottom: 4px;
      padding: 1px 5px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.82);
      color: #fff;
      font-size: 11px;
      line-height: 14px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.01em;
    }
    .thumb-badge.live { background: #cc0000; }
    .thumb-badge.short { background: rgba(230, 33, 23, 0.92); }
    .thumb-badge.mix { background: rgba(15, 15, 15, 0.9); }
    .thumb-badge.music { background: rgba(124, 58, 237, 0.92); }
    .thumb-badge.playlist { background: rgba(3, 105, 161, 0.92); }

    .body {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .vtitle {
      font-size: 13.5px;
      line-height: 18px;
      font-weight: 600;
      color: inherit;
      text-decoration: none;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    .vchannel {
      font-size: 12px;
      line-height: 16px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      align-self: flex-start;
      max-width: 100%;
    }
    .vchannel-link {
      color: var(--muted);
      text-decoration: none;
    }
    @media (hover: hover) and (pointer: fine) {
      .vchannel-link:hover { color: var(--fg); text-decoration: underline; }
    }
    .vmeta-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .vmeta {
      font-size: 11.5px;
      line-height: 15px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 0 1 auto;
    }
    .clicked-pill {
      flex: none;
      font-size: 10.5px;
      line-height: 14px;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--chip-bg);
      color: var(--muted);
      font-weight: 500;
    }
    .card.clicked .vtitle { color: var(--muted); }
    .ocr-hit {
      margin-top: 2px;
      font-size: 11px;
      line-height: 15px;
      color: var(--ok);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ocr-hit b {
      font-weight: 600;
      margin-right: 4px;
    }
    mark.hl {
      background: var(--hl-bg);
      color: var(--hl-fg);
      border-radius: 2px;
      padding: 0 1px;
    }
    .card-actions {
      position: absolute;
      top: 6px;
      right: 8px;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      background: var(--bg);
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.14), 0 0 0 1px var(--line);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.14s ease;
    }
    .card:hover .card-actions,
    .card:focus-within .card-actions,
    .card.active .card-actions {
      opacity: 1;
      pointer-events: auto;
    }
    .card.pinned .card-actions {
      opacity: 1;
      pointer-events: auto;
    }
    .card.pinned:not(:hover):not(:focus-within):not(.active) .card-actions .act:not(.act-pin) {
      display: none;
    }
    .act {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: var(--muted);
      transition: background-color 0.14s ease, color 0.14s ease;
    }
    .act svg { width: 15px; height: 15px; }
    .act-pin[aria-pressed="true"] { color: var(--star); }
    .act-copy.copied { color: var(--ok); }
    @media (hover: hover) and (pointer: fine) {
      .act:hover { background: var(--hover); color: var(--fg); }
      .act-pin[aria-pressed="true"]:hover { background: var(--star-soft); color: var(--star); }
      .act-block:hover, .act-del:hover { background: var(--accent-soft); color: var(--danger); }
    }
    .kbd-bar {
      padding: 6px 14px;
      border-top: 1px solid var(--line);
      font-size: 11px;
      line-height: 16px;
      color: var(--muted);
      text-align: center;
      background: var(--bg);
      user-select: none;
    }

    .note { padding: 56px 32px; text-align: center; color: var(--muted); }
    .note svg { width: 40px; height: 40px; margin: 0 auto 12px; opacity: 0.55; }
    .note p { margin: 0; }
    .note .reset {
      margin-top: 16px;
      height: 34px;
      padding: 0 16px;
      border-radius: 999px;
      border: 1px solid var(--edge);
      color: var(--fg);
      font-size: 13px;
      font-weight: 600;
    }

    @media (max-width: 500px) {
      .panel { border-left: 0; box-shadow: none; }
      .thumb-wrap { width: 128px; }
    }
    @media (pointer: coarse) {
      .icon { height: 44px; min-width: 44px; }
      .search { height: 44px; font-size: 16px; }
      .field .lead { top: 13px; }
      .ocr { top: 4px; }
      .chip { height: 34px; line-height: 34px; }
      .card-actions { opacity: 1; pointer-events: auto; }
      .card.pinned:not(:hover):not(:focus-within):not(.active) .card-actions .act:not(.act-pin) { display: grid; }
      .kbd-bar { display: none; }
      .fab, .card, .chip, .icon, .reset, .ocr, .toggle, .act, .blocked-pill, .unblock-btn { -webkit-tap-highlight-color: transparent; }
    }
  `;

  const FILTERS = [
    ['all', 'filterAll'],
    ['pinned', 'filterPinned'],
    ['video', 'filterVideos'],
    ['music', 'filterMusic'],
    ['mix', 'filterMix'],
    ['playlist', 'filterPlaylist'],
    ['short', 'filterShorts'],
    ['live', 'filterLive'],
    ['unclicked', 'filterUnclicked'],
  ];

  const host = document.createElement('div');
  host.id = 'yt-rewind';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>
    <button class="fab" hidden aria-label="${t('title')}" title="${t('title')}">${ICON_REWIND}</button>
    <aside class="panel" role="dialog" aria-label="${t('title')}">
      <header>
        <div class="row">
          <span class="brand-dot" aria-hidden="true"></span>
          <h2>${t('title')}</h2><span class="count"></span><span class="spacer"></span>
          <button class="icon clear" aria-label="${t('clear')}" title="${t('clear')}">${ICON_TRASH}<span class="label">${t('confirmClear')}</span></button>
          <button class="icon close" aria-label="${t('close')}" title="${t('close')}">${ICON_CLOSE}</button>
        </div>
        <div class="field">
          <input class="search" type="search" placeholder="${t('search')}" autocomplete="off" spellcheck="false">${ICON_SEARCH}
          <button class="ocr" aria-pressed="false" aria-label="${t('ocr')}" title="${t('ocr')}">${ICON_OCR}<svg class="ring" viewBox="0 0 32 32" aria-hidden="true"><circle class="track" cx="16" cy="16" r="15"/><circle class="bar" cx="16" cy="16" r="15" pathLength="100" stroke-dashoffset="100"/></svg></button>
        </div>
        <div class="chips" role="group" aria-label="${t('filter')}">${FILTERS.map(
          ([id, key]) => `<button class="chip" data-f="${id}" aria-pressed="false">${t(key)}</button>`
        ).join('')}</div>
        <div class="subbar">
          <button class="toggle prevent-refresh" role="switch" aria-checked="false" title="${t('preventRefreshTitle')}">
            <span class="switch" aria-hidden="true"></span>
            <span class="tlabel">${t('preventRefresh')}</span>
          </button>
          <div class="subbar-right">
            <button class="blocked-pill" hidden type="button" aria-expanded="false"></button>
            <button class="ocr-pill" hidden type="button"></button>
          </div>
        </div>
        <div class="blocked-panel" hidden></div>
      </header>
      <div class="list"></div>
      <div class="kbd-bar">${t('kbdHint')}</div>
    </aside>`;

  const $ = (s) => root.querySelector(s);
  const fab = $('.fab');
  const panel = $('.panel');
  const list = $('.list');
  const search = $('.search');
  const count = $('.count');
  const clearBtn = $('.clear');
  const clearLabel = $('.clear .label');
  const chips = $('.chips');
  const ocrBtn = $('.ocr');
  const ocrPill = $('.ocr-pill');
  const blockedPill = $('.blocked-pill');
  const blockedPanel = $('.blocked-panel');
  const ring = $('.ring .bar');
  const preventRefreshBtn = $('.prevent-refresh');

  let filter = 'all';
  function setFilter(id, persist) {
    if (!FILTERS.some(([f]) => f === id)) id = 'all';
    filter = id;
    for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.f === id));
    if (persist && alive()) chrome.storage.local.set({ filter: id }).catch(() => {});
  }

  function showPreventRefresh() {
    preventRefreshBtn.setAttribute('aria-checked', String(preventRefresh));
  }

  let ocr = {};
  let ocrOn = false;
  let ocrState = null;

  function showOcr() {
    const phase = ocrOn ? ocrState?.phase : '';
    const loading = phase === 'download';
    const working = phase === 'working' && Number(ocrState?.left) > 0;
    const isError = phase === 'error';
    const isReady = phase === 'ready';

    ocrBtn.setAttribute('aria-pressed', String(ocrOn));
    ocrBtn.classList.toggle('loading', loading);
    ocrBtn.classList.toggle('error', isError);

    const pct = loading ? Math.round((ocrState.progress || 0) * 100) : 0;
    if (loading) ring.setAttribute('stroke-dashoffset', String(100 - pct));

    const label = loading
      ? t('ocrDownloading', pct)
      : working
        ? t('ocrWorking', ocrState.left)
        : isError
          ? t('ocrError')
          : isReady
            ? t('ocrReady')
            : t('ocr');
    ocrBtn.title = label;

    ocrPill.classList.toggle('error', isError);
    ocrPill.classList.toggle('ready', isReady);
    if (ocrOn && (loading || working || isError || isReady)) {
      ocrPill.hidden = false;
      ocrPill.textContent = label;
    } else {
      ocrPill.hidden = true;
      ocrPill.textContent = '';
    }
  }

  function triggerOcrRetry() {
    if (!alive()) return;
    ocrState = { phase: 'download', progress: 0 };
    showOcr();
    chrome.storage.local.set({ ocrRetry: Date.now() }).catch(() => {});
  }

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, String(v));
    }
    for (const k of kids) if (k) el.append(k);
    return el;
  }

  let lang = 'en';
  try {
    lang = chrome.i18n.getUILanguage() || 'en';
  } catch {}
  const clock = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' });

  function sessionLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = d >= today ? t('today') : d >= today - 86400000 ? t('yesterday') : dayFmt.format(d);
    return `${day} ${clock.format(d)}`;
  }

  function showBlocked() {
    const n = blockedChannels.length;
    if (!n) {
      blockedPill.hidden = true;
      blockedPill.setAttribute('aria-expanded', 'false');
      blockedPanel.hidden = true;
      blockedPanel.replaceChildren();
      return;
    }
    blockedPill.hidden = false;
    blockedPill.textContent = t('blockedChannels', n);
    const frag = document.createDocumentFragment();
    for (const ch of blockedChannels) {
      const key = ch.key || channelKey(ch.name, ch.url);
      const label = ch.name || key;
      const chip = h(
        'span',
        { class: 'blocked-chip' },
        h('span', { text: label, title: label }),
        h('button', {
          class: 'unblock-btn',
          type: 'button',
          'data-key': key,
          'aria-label': t('unblock'),
          title: t('unblock'),
          html: ICON_REMOVE,
        })
      );
      frag.append(chip);
    }
    blockedPanel.replaceChildren(frag);
  }

  function renderHighlighted(text, queryNorm) {
    const str = String(text || '');
    const ranges = queryNorm ? highlightRanges(str, queryNorm) : [];
    if (!ranges.length) return document.createTextNode(str);
    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const [start, end] of ranges) {
      if (start > cursor) frag.append(document.createTextNode(str.slice(cursor, start)));
      frag.append(h('mark', { class: 'hl', text: str.slice(start, end) }));
      cursor = end;
    }
    if (cursor < str.length) frag.append(document.createTextNode(str.slice(cursor)));
    return frag;
  }

  function copyText(str) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(() => fallbackCopy(str));
    }
    fallbackCopy(str);
    return Promise.resolve();
  }

  function fallbackCopy(str) {
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
      root.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch {
      // Ignore copy failure in restricted contexts
    }
  }

  function togglePinById(id) {
    const prev = items.get(id);
    if (!prev) return;
    items.set(id, { ...prev, pinned: !prev.pinned });
    saveNow();
    render();
  }

  function deleteById(id) {
    if (!items.has(id)) return;
    items.delete(id);
    const nextOcr = { ...ocr };
    if (id in nextOcr) {
      delete nextOcr[id];
      ocr = nextOcr;
      saveNow({ ocr: nextOcr });
    } else {
      saveNow();
    }
    render();
  }

  function blockChannelForItem(id) {
    const it = items.get(id);
    if (!it || !it.channel) return;
    const key = channelKey(it.channel, it.channelUrl);
    if (!key) return;
    const exists = blockedChannels.some((c) => (c.key || channelKey(c.name, c.url)) === key);
    if (!exists) {
      blockedChannels = [...blockedChannels, { key, name: it.channel, url: it.channelUrl || '' }];
    }
    const nextOcr = { ...ocr };
    let ocrDirty = false;
    for (const [vid, item] of items) {
      if (isChannelBlocked(item, blockedChannels)) {
        items.delete(vid);
        if (vid in nextOcr) {
          delete nextOcr[vid];
          ocrDirty = true;
        }
      }
    }
    if (ocrDirty) ocr = nextOcr;
    saveNow(ocrDirty ? { blockedChannels, ocr: nextOcr } : { blockedChannels });
    showBlocked();
    render();
  }

  function card(it, ocrHitText, queryNorm, isActive) {
    const img = h('img', {
      src: it.thumb || `https://i.ytimg.com/vi/${it.id}/mqdefault.jpg`,
      loading: 'lazy',
      alt: '',
      referrerpolicy: 'no-referrer',
    });
    img.addEventListener(
      'error',
      () => {
        const fallback = `https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`;
        if (img.src !== fallback) img.src = fallback;
      },
      { once: true }
    );

    let badge = null;
    if (it.kind === 'live') {
      badge = h('span', { class: 'thumb-badge live', text: t('badgeLive') });
    } else if (it.kind === 'short') {
      badge = h('span', { class: 'thumb-badge short', text: t('badgeShort') });
    } else if (it.kind === 'mix') {
      badge = h('span', { class: 'thumb-badge mix', text: t('badgeMix') });
    } else if (it.kind === 'playlist') {
      badge = h('span', { class: 'thumb-badge playlist', text: t('badgePlaylist') });
    } else if (it.kind === 'music') {
      badge = h('span', { class: 'thumb-badge music', text: it.duration ? `♪ ${it.duration}` : t('badgeMusic') });
    } else if (it.duration) {
      badge = h('span', { class: 'thumb-badge', text: it.duration });
    }

    const snippet = ocrHitText ? ocrHitText.replace(/\s+/g, ' ').trim() : '';
    const isPinned = Boolean(it.pinned);

    const channelEl = it.channel
      ? it.channelUrl
        ? h(
            'a',
            {
              class: 'vchannel vchannel-link',
              href: it.channelUrl,
              target: '_blank',
              rel: 'noopener',
              title: t('openChannel'),
            },
            renderHighlighted(it.channel, queryNorm)
          )
        : h('div', { class: 'vchannel' }, renderHighlighted(it.channel, queryNorm))
      : null;

    const actions = h(
      'div',
      { class: 'card-actions' },
      h('button', {
        class: 'act act-pin',
        type: 'button',
        'aria-pressed': String(isPinned),
        'aria-label': isPinned ? t('unpin') : t('pin'),
        title: isPinned ? t('unpin') : t('pin'),
        html: isPinned ? ICON_STAR_FILL : ICON_STAR_OUTLINE,
      }),
      h('button', {
        class: 'act act-copy',
        type: 'button',
        'aria-label': t('copyLink'),
        title: t('copyLink'),
        html: ICON_LINK,
      }),
      it.channel
        ? h('button', {
            class: 'act act-block',
            type: 'button',
            'aria-label': t('blockChannel'),
            title: t('blockChannel'),
            html: ICON_BLOCK,
          })
        : null,
      h('button', {
        class: 'act act-del',
        type: 'button',
        'aria-label': t('deleteItem'),
        title: t('deleteItem'),
        html: ICON_REMOVE,
      })
    );

    const cardEl = h(
      'div',
      {
        class: `card${it.clicked ? ' clicked' : ''}${isPinned ? ' pinned' : ''}${isActive ? ' active' : ''}`,
        'data-id': it.id,
        'data-url': it.url,
      },
      h(
        'a',
        {
          class: 'thumb-wrap',
          href: it.url,
          target: '_blank',
          rel: 'noopener',
          'data-open': '1',
        },
        img,
        badge
      ),
      h(
        'div',
        { class: 'body' },
        h(
          'a',
          {
            class: 'vtitle',
            href: it.url,
            target: '_blank',
            rel: 'noopener',
            'data-open': '1',
          },
          renderHighlighted(it.title, queryNorm)
        ),
        channelEl,
        it.meta || it.clicked
          ? h(
              'div',
              { class: 'vmeta-row' },
              it.meta ? h('span', { class: 'vmeta' }, renderHighlighted(it.meta, queryNorm)) : null,
              it.clicked ? h('span', { class: 'clicked-pill', text: t('clickedBadge') }) : null
            )
          : null,
        snippet
          ? h(
              'div',
              { class: 'ocr-hit' },
              h('b', { text: `${t('ocrMatchPrefix')}:` }),
              renderHighlighted(snippet, queryNorm)
            )
          : null
      ),
      actions
    );
    return cardEl;
  }

  let open = false;
  let pages = 1;
  let shown = [];
  let activeIndex = -1;

  function syncActiveCard() {
    const cards = list.querySelectorAll('.card');
    cards.forEach((c, idx) => c.classList.toggle('active', idx === activeIndex));
    if (activeIndex >= 0 && cards[activeIndex]) {
      cards[activeIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function render() {
    const q = norm(search.value.trim());
    const entries = [];
    for (const it of sorted()) {
      if (filter !== 'all' && !matchesFilter(it, filter)) continue;
      const m = matchItem(it, q, ocr, ocrOn);
      if (!m.matched) continue;
      entries.push({ it, ocrText: m.viaOcr ? m.ocrText : '' });
    }
    shown = entries;
    count.textContent = shown.length ? String(shown.length) : '';

    const visibleEntries = shown.slice(0, pages * PAGE);
    if (activeIndex >= visibleEntries.length) activeIndex = visibleEntries.length - 1;

    const top = list.scrollTop;
    const before = list.scrollHeight;
    const frag = document.createDocumentFragment();
    let prevItem = null;

    for (let i = 0; i < visibleEntries.length; i++) {
      const { it, ocrText } = visibleEntries[i];
      if (shouldStartNewDivider(prevItem, it)) {
        frag.append(h('div', { class: 'sep', text: sessionLabel(it.seenAt) }));
      }
      prevItem = it;
      frag.append(card(it, ocrText, q, i === activeIndex));
    }

    if (!shown.length) {
      activeIndex = -1;
      frag.append(
        h(
          'div',
          { class: 'note', html: items.size ? ICON_SEARCH.replace(' class="lead"', '') : ICON_REWIND },
          h('p', { text: items.size ? t('noMatch') : t('empty') }),
          items.size && (filter !== 'all' || q) ? h('button', { class: 'reset', text: t('showAll') }) : null
        )
      );
    }

    list.replaceChildren(frag);
    if (top > 0) list.scrollTop = top + (list.scrollHeight - before);
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 250);
  }

  function parseOpaqueRgb(bg) {
    const m = String(bg || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) return null;
    const alpha = m[4] === undefined ? 1 : Number(m[4]);
    if (alpha <= 0) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function syncTheme() {
    if (document.documentElement.hasAttribute('dark')) {
      host.dataset.theme = 'dark';
      return;
    }
    const rgb =
      parseOpaqueRgb(getComputedStyle(document.documentElement).backgroundColor) ||
      parseOpaqueRgb(getComputedStyle(document.body).backgroundColor);
    host.dataset.theme = rgb && rgb[0] + rgb[1] + rgb[2] < 384 ? 'dark' : 'light';
  }

  const themeMo = new MutationObserver(syncTheme);

  function place() {
    const mini = document.querySelector('ytd-miniplayer[active]');
    let bottom = 20;
    if (mini) {
      const r = mini.getBoundingClientRect();
      if (r.height > 0 && r.top > 100 && r.right > window.innerWidth / 2) {
        bottom = Math.round(window.innerHeight - r.top + 16);
      }
    }
    const val = `${bottom}px`;
    if (fab.style.bottom !== val) fab.style.bottom = val;
  }

  function setOpen(v) {
    if (!alive()) {
      teardown();
      return;
    }
    open = Boolean(v);
    if (open) {
      syncTheme();
      pages = 1;
      activeIndex = -1;
      list.scrollTop = 0;
      showBlocked();
      render();
    }
    panel.classList.toggle('open', open);
    disarm();
  }

  function onPointerDown(e) {
    if (!alive()) {
      teardown();
      return;
    }
    if (open && !e.composedPath().includes(host)) setOpen(false);
  }

  fab.addEventListener('click', () => setOpen(!open));
  $('.close').addEventListener('click', () => setOpen(false));
  window.addEventListener('pointerdown', onPointerDown, true);

  search.addEventListener('input', () => {
    pages = 1;
    activeIndex = -1;
    list.scrollTop = 0;
    render();
  });

  chips.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c || c.dataset.f === filter) return;
    setFilter(c.dataset.f, true);
    pages = 1;
    activeIndex = -1;
    list.scrollTop = 0;
    render();
  });

  chips.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && chips.scrollWidth > chips.clientWidth) {
        chips.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    },
    { passive: false }
  );

  preventRefreshBtn.addEventListener('click', () => {
    if (!alive()) return;
    preventRefresh = !preventRefresh;
    showPreventRefresh();
    chrome.storage.local.set({ preventRefresh }).catch(() => {});
  });

  blockedPill.addEventListener('click', () => {
    const nextOpen = blockedPanel.hidden;
    blockedPanel.hidden = !nextOpen;
    blockedPill.setAttribute('aria-expanded', String(nextOpen));
  });

  blockedPanel.addEventListener('click', (e) => {
    const btn = e.target.closest('.unblock-btn[data-key]');
    if (!btn) return;
    const key = btn.dataset.key;
    blockedChannels = blockedChannels.filter((c) => (c.key || channelKey(c.name, c.url)) !== key);
    if (alive()) chrome.storage.local.set({ blockedChannels }).catch(() => {});
    showBlocked();
  });

  ocrBtn.addEventListener('click', () => {
    if (!alive()) return;
    if (ocrOn && ocrState?.phase === 'error') {
      triggerOcrRetry();
      return;
    }
    ocrOn = !ocrOn;
    showOcr();
    chrome.storage.local.set({ ocrOn }).catch(() => {});
    if (search.value.trim()) render();
  });

  ocrPill.addEventListener('click', () => {
    if (ocrOn && ocrState?.phase === 'error') triggerOcrRetry();
  });

  list.addEventListener('click', (e) => {
    if (e.target.closest('.reset')) {
      search.value = '';
      setFilter('all', true);
      activeIndex = -1;
      render();
      return;
    }
    const cardEl = e.target.closest('.card[data-id]');
    if (!cardEl) return;
    const id = cardEl.dataset.id;

    if (e.target.closest('.act-pin')) {
      e.preventDefault();
      e.stopPropagation();
      togglePinById(id);
      return;
    }
    const copyBtn = e.target.closest('.act-copy');
    if (copyBtn) {
      e.preventDefault();
      e.stopPropagation();
      const url = cardEl.dataset.url || '';
      if (!url) return;
      copyText(url).then(() => {
        copyBtn.classList.add('copied');
        copyBtn.innerHTML = ICON_CHECK;
        copyBtn.title = t('copied');
        setTimeout(() => {
          if (!copyBtn.isConnected) return;
          copyBtn.classList.remove('copied');
          copyBtn.innerHTML = ICON_LINK;
          copyBtn.title = t('copyLink');
        }, 1200);
      });
      return;
    }
    if (e.target.closest('.act-block')) {
      e.preventDefault();
      e.stopPropagation();
      blockChannelForItem(id);
      return;
    }
    if (e.target.closest('.act-del')) {
      e.preventDefault();
      e.stopPropagation();
      deleteById(id);
      return;
    }
    if (e.target.closest('a[data-open="1"]')) {
      markClickedById(id);
    }
  });

  list.addEventListener(
    'scroll',
    () => {
      if (shown.length > pages * PAGE && list.scrollTop + list.clientHeight > list.scrollHeight - 600) {
        pages++;
        render();
      }
    },
    { passive: true }
  );

  // Two-click clear that protects pinned videos when both pinned and unpinned exist.
  function disarm() {
    clearTimeout(armTimer);
    clearBtn.classList.remove('armed');
    clearLabel.textContent = t('confirmClear');
  }
  clearBtn.addEventListener('click', () => {
    let hasPinned = false;
    let hasUnpinned = false;
    for (const it of items.values()) {
      if (it.pinned) hasPinned = true;
      else hasUnpinned = true;
    }
    const clearUnpinnedOnly = hasPinned && hasUnpinned;

    if (!clearBtn.classList.contains('armed')) {
      clearLabel.textContent = clearUnpinnedOnly ? t('confirmClearUnpinned') : t('confirmClear');
      clearBtn.classList.add('armed');
      armTimer = setTimeout(disarm, 3000);
      return;
    }
    disarm();
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (clearUnpinnedOnly) {
      const nextOcr = { ...ocr };
      for (const [id, it] of items) {
        if (!it.pinned) {
          items.delete(id);
          delete nextOcr[id];
        }
      }
      ocr = nextOcr;
      saveNow({ ocr: nextOcr });
    } else {
      items.clear();
      ocr = {};
      if (alive()) chrome.storage.local.set({ items: [], ocr: {} }).catch(() => {});
    }
    activeIndex = -1;
    render();
  });

  // Isolate YouTube shortcuts and handle drawer keyboard navigation.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    root.addEventListener(type, (e) => {
      if (type === 'keydown') {
        const target = e.target;
        const inSearch = target === search;
        const isInteractive =
          target && typeof target.matches === 'function' && target.matches('button, a[href], input');

        if (e.key === 'Escape') {
          setOpen(false);
        } else if (open && e.key === '/' && !inSearch) {
          e.preventDefault();
          search.focus();
          search.select();
        } else if (open && e.key === 'ArrowDown') {
          e.preventDefault();
          const renderedCount = list.querySelectorAll('.card').length;
          if (!shown.length) return;
          if (activeIndex < renderedCount - 1) {
            activeIndex++;
            syncActiveCard();
          } else if (shown.length > pages * PAGE) {
            pages++;
            activeIndex = renderedCount;
            render();
            syncActiveCard();
          }
        } else if (open && e.key === 'ArrowUp') {
          e.preventDefault();
          if (activeIndex > 0) {
            activeIndex--;
            syncActiveCard();
          } else if (activeIndex === 0) {
            activeIndex = -1;
            syncActiveCard();
            search.focus();
          }
        } else if (open && e.key === 'Enter' && activeIndex >= 0 && !isInteractive) {
          const activeCard = list.querySelectorAll('.card')[activeIndex];
          const url = activeCard?.dataset?.url;
          const id = activeCard?.dataset?.id;
          if (url) {
            e.preventDefault();
            window.open(url, '_blank', 'noopener');
            if (id) markClickedById(id);
          }
        } else if (open && e.key === 'Enter' && inSearch && activeIndex >= 0) {
          const activeCard = list.querySelectorAll('.card')[activeIndex];
          const url = activeCard?.dataset?.url;
          const id = activeCard?.dataset?.id;
          if (url) {
            e.preventDefault();
            window.open(url, '_blank', 'noopener');
            if (id) markClickedById(id);
          }
        }
      }
      e.stopPropagation();
    });
  }
  function onWinKeyDown(e) {
    if (!alive()) {
      teardown();
      return;
    }
    if (open && e.key === 'Escape') setOpen(false);
  }
  window.addEventListener('keydown', onWinKeyDown);

  // ------------------------------------------------------------- SPA routing

  let lastPath = location.pathname;
  let wasHome = isHome();

  function onRouteChange() {
    if (!alive()) {
      teardown();
      return;
    }
    const nowHome = isHome();
    let isReturnHome = false;
    if (location.pathname !== lastPath) {
      if (nowHome && !wasHome) {
        startNewSession();
        isReturnHome = true;
      }
      lastPath = location.pathname;
      wasHome = nowHome;
    }
    fab.hidden = !nowHome;
    if (nowHome) {
      syncTheme();
      place();
      if (isReturnHome) reobserveAll();
      else scan();
    }
  }

  function onResize() {
    if (!alive()) {
      teardown();
      return;
    }
    if (isHome()) place();
  }

  window.addEventListener('yt-navigate-finish', onRouteChange);
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('resize', onResize, { passive: true });
  pollTimer = setInterval(() => {
    if (!alive()) {
      teardown();
      return;
    }
    if (isHome()) place();
    if (location.pathname !== lastPath) onRouteChange();
  }, 500);

  // ------------------------------------------------------------------- start

  chrome.runtime.onMessage.addListener((m) => {
    if (!alive()) {
      teardown();
      return;
    }
    if (m?.type === 'toggle') setOpen(!open);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (!alive()) {
      teardown();
      return;
    }
    if (area !== 'local') return;
    if (changes.ocrOn) ocrOn = Boolean(changes.ocrOn.newValue);
    if (changes.ocrState) ocrState = changes.ocrState.newValue || null;
    if (changes.ocr) ocr = changes.ocr.newValue || {};
    if (changes.preventRefresh) {
      preventRefresh = Boolean(changes.preventRefresh.newValue);
      showPreventRefresh();
    }
    if (changes.filter) {
      setFilter(changes.filter.newValue || 'all', false);
      if (open) scheduleRender();
    }
    if (changes.blockedChannels) {
      blockedChannels = Array.isArray(changes.blockedChannels.newValue) ? changes.blockedChannels.newValue : [];
      showBlocked();
    }
    if (changes.ocrOn || changes.ocrState) showOcr();
    if ((changes.ocr || changes.ocrOn) && open && search.value.trim()) scheduleRender();
    if (changes.items) {
      const next = changes.items.newValue || [];
      if (!saveTimer) {
        // Reconcile directly when no local write is pending so cross-tab deletes/unpins sync cleanly.
        items.clear();
        for (const it of next) {
          if (it && it.id) items.set(it.id, { ...it, clicked: Boolean(it.clicked), pinned: Boolean(it.pinned) });
        }
        if (open) scheduleRender();
      } else if (mergeItems(items, next)) {
        if (open) scheduleRender();
      }
    }
  });

  chrome.storage.local
    .get(['items', 'filter', 'ocr', 'ocrOn', 'ocrState', 'preventRefresh', 'blockedChannels'])
    .then((s) => {
      blockedChannels = Array.isArray(s.blockedChannels) ? s.blockedChannels : [];
      mergeItems(items, s.items);
      if (s.items?.length) {
        lastRecordedAt = Math.max(...s.items.map((x) => x.seenAt || 0));
      }
      setFilter(s.filter || 'all', false);
      ocr = s.ocr || {};
      ocrOn = Boolean(s.ocrOn);
      ocrState = s.ocrState || null;
      preventRefresh = Boolean(s.preventRefresh);
      showOcr();
      showPreventRefresh();
      showBlocked();
      document.documentElement.append(host);
      lastPath = location.pathname;
      wasHome = isHome();
      fab.hidden = !wasHome;
      syncTheme();
      place();
      themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
      mo.observe(document.body, { childList: true, subtree: true });
      scan();
    });
})();
