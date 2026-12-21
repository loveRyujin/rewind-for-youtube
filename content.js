(() => {
  'use strict';

  const YT = globalThis.__REWIND_YT__;
  if (!YT) return;

  const {
    MAX_ITEMS,
    SESSION_GAP,
    CARD_SELECTOR,
    isHomeUrl,
    parseVideoUrl,
    extractCard,
    norm,
    upsertItem,
    mergeItems,
    matchesFilter,
    matchItem,
    shouldStartNewDivider,
  } = YT;

  const PAGE = 80;
  const t = (k, ...subs) => chrome.i18n.getMessage(k, subs.map(String)) || k;
  const alive = () => {
    try {
      return Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  };
  const isHome = () => isHomeUrl(location);

  /** id -> item */
  const items = new Map();
  let currentSessionId = String(Date.now());
  let lastRecordedAt = 0;

  // ------------------------------------------------------------------ storage

  let saveTimer = 0;
  function sorted() {
    return [...items.values()].sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
  }
  function save() {
    if (!alive()) return;
    const arr = sorted().slice(0, MAX_ITEMS);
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
    if (!alive()) return null;
    const data = extractCard(el);
    if (!data) return null;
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
    if (!alive() || !id) return;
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
      mo.disconnect();
      themeMo.disconnect();
      io.disconnect();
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
  const INTERACTIVE_SKIP_SELECTOR =
    'button, ytd-menu-renderer, yt-icon-button, tp-yt-paper-dialog, ytd-popup-container, a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]';

  function findInPath(path, selector) {
    for (const node of path) {
      if (node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(selector)) {
        return node;
      }
    }
    return null;
  }

  function handlePageClick(e) {
    if (!alive()) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (path.includes(host)) return;

    // Clicking Home logo or Guide Home link while already on Home starts a new session.
    if (e.type === 'click' && e.button === 0 && isHome() && findInPath(path, HOME_NAV_SELECTOR)) {
      startNewSession();
      return;
    }

    if (!isHome()) return;

    const anchor = findInPath(path, 'a[href]');
    if (!anchor) return;

    const cardEl = findInPath(path, CARD_SELECTOR);
    if (!cardEl) return;

    // Ignore Watch Later / 3-dot menu / channel link clicks inside the card.
    const skipNode = findInPath(path, INTERACTIVE_SKIP_SELECTOR);
    if (skipNode && skipNode !== anchor) return;

    const parsed = parseVideoUrl(anchor.getAttribute('href') || '');
    if (!parsed) return;

    // Ensure the video is recorded and marked as clicked.
    const rec = recordCard(cardEl, { clicked: true });
    if (!rec) markClickedById(parsed.id);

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
      window.open(parsed.url, '_blank', 'noopener');
    }
  }

  document.addEventListener('click', handlePageClick, true);
  document.addEventListener('auxclick', handlePageClick, true);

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

    .ocr-pill {
      font-size: 11px;
      line-height: 16px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ok-soft);
      color: var(--ok);
      white-space: nowrap;
      flex: none;
      max-width: 50%;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ocr-pill[hidden] { display: none; }
    .ocr-pill.error {
      background: var(--accent-soft);
      color: var(--danger);
      cursor: pointer;
    }
    .ocr-pill.ready {
      background: var(--chip-bg);
      color: var(--muted);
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
      display: flex;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--line);
      color: inherit;
      text-decoration: none;
      transition: background-color 0.16s ease;
    }
    .card:focus-visible { outline-offset: -2px; }
    @media (hover: hover) and (pointer: fine) {
      .card:hover { background: var(--hover); }
    }
    .thumb-wrap {
      position: relative;
      width: 148px;
      aspect-ratio: 16 / 9;
      flex: none;
      border-radius: 8px;
      overflow: hidden;
      background: var(--field);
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
      .fab, .card, .chip, .icon, .reset, .ocr, .toggle { -webkit-tap-highlight-color: transparent; }
    }
  `;

  const FILTERS = [
    ['all', 'filterAll'],
    ['video', 'filterVideos'],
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
          <button class="ocr-pill" hidden type="button"></button>
        </div>
      </header>
      <div class="list"></div>
    </aside>`;

  const $ = (s) => root.querySelector(s);
  const fab = $('.fab');
  const panel = $('.panel');
  const list = $('.list');
  const search = $('.search');
  const count = $('.count');
  const clearBtn = $('.clear');
  const chips = $('.chips');
  const ocrBtn = $('.ocr');
  const ocrPill = $('.ocr-pill');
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

  const lang = chrome.i18n.getUILanguage();
  const clock = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' });

  function sessionLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = d >= today ? t('today') : d >= today - 86400000 ? t('yesterday') : dayFmt.format(d);
    return `${day} ${clock.format(d)}`;
  }

  function card(it, ocrHitText) {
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
    } else if (it.duration) {
      badge = h('span', { class: 'thumb-badge', text: it.duration });
    }

    const snippet = ocrHitText ? ocrHitText.replace(/\s+/g, ' ').trim() : '';

    const a = h(
      'a',
      {
        class: `card${it.clicked ? ' clicked' : ''}`,
        href: it.url,
        target: '_blank',
        rel: 'noopener',
        'data-id': it.id,
      },
      h('div', { class: 'thumb-wrap' }, img, badge),
      h(
        'div',
        { class: 'body' },
        h('div', { class: 'vtitle', text: it.title }),
        it.channel ? h('div', { class: 'vchannel', text: it.channel }) : null,
        it.meta || it.clicked
          ? h(
              'div',
              { class: 'vmeta-row' },
              it.meta ? h('span', { class: 'vmeta', text: it.meta }) : null,
              it.clicked ? h('span', { class: 'clicked-pill', text: t('clickedBadge') }) : null
            )
          : null,
        snippet
          ? h('div', { class: 'ocr-hit' }, h('b', { text: `${t('ocrMatchPrefix')}:` }), document.createTextNode(snippet))
          : null
      )
    );
    return a;
  }

  let open = false;
  let pages = 1;
  let shown = [];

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

    const top = list.scrollTop;
    const before = list.scrollHeight;
    const frag = document.createDocumentFragment();
    let prevItem = null;

    for (const { it, ocrText } of shown.slice(0, pages * PAGE)) {
      if (shouldStartNewDivider(prevItem, it)) {
        frag.append(h('div', { class: 'sep', text: sessionLabel(it.seenAt) }));
      }
      prevItem = it;
      frag.append(card(it, ocrText));
    }

    if (!shown.length) {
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

  let renderTimer = 0;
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
    open = Boolean(v);
    if (open) {
      syncTheme();
      pages = 1;
      list.scrollTop = 0;
      render();
    }
    panel.classList.toggle('open', open);
    disarm();
  }

  fab.addEventListener('click', () => setOpen(!open));
  $('.close').addEventListener('click', () => setOpen(false));
  addEventListener(
    'pointerdown',
    (e) => {
      if (open && !e.composedPath().includes(host)) setOpen(false);
    },
    true
  );

  search.addEventListener('input', () => {
    pages = 1;
    list.scrollTop = 0;
    render();
  });

  chips.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c || c.dataset.f === filter) return;
    setFilter(c.dataset.f, true);
    pages = 1;
    list.scrollTop = 0;
    render();
  });

  preventRefreshBtn.addEventListener('click', () => {
    if (!alive()) return;
    preventRefresh = !preventRefresh;
    showPreventRefresh();
    chrome.storage.local.set({ preventRefresh }).catch(() => {});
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
      render();
      return;
    }
    const cardLink = e.target.closest('a.card[data-id]');
    if (cardLink) markClickedById(cardLink.dataset.id);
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

  // Two-click clear instead of confirm()
  let armTimer = 0;
  function disarm() {
    clearTimeout(armTimer);
    clearBtn.classList.remove('armed');
  }
  clearBtn.addEventListener('click', () => {
    if (!clearBtn.classList.contains('armed')) {
      clearBtn.classList.add('armed');
      armTimer = setTimeout(disarm, 3000);
      return;
    }
    disarm();
    items.clear();
    clearTimeout(saveTimer);
    if (alive()) chrome.storage.local.set({ items: [], ocr: {} }).catch(() => {});
    render();
  });

  // Isolate YouTube shortcuts (k, j, l, f, /, space, etc.) from the drawer
  for (const type of ['keydown', 'keyup', 'keypress']) {
    root.addEventListener(type, (e) => {
      if (e.key === 'Escape' && type === 'keydown') setOpen(false);
      e.stopPropagation();
    });
  }
  addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') setOpen(false);
  });

  // ------------------------------------------------------------- SPA routing

  let lastPath = location.pathname;
  let wasHome = isHome();

  function onRouteChange() {
    const nowHome = isHome();
    if (location.pathname !== lastPath) {
      if (nowHome && !wasHome) startNewSession();
      lastPath = location.pathname;
      wasHome = nowHome;
    }
    fab.hidden = !nowHome;
    if (nowHome) {
      syncTheme();
      place();
      scan();
    }
  }

  window.addEventListener('yt-navigate-finish', onRouteChange);
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('resize', () => isHome() && place(), { passive: true });
  setInterval(() => {
    if (!alive()) return;
    if (isHome()) place();
    if (location.pathname !== lastPath) onRouteChange();
  }, 500);

  // ------------------------------------------------------------------- start

  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === 'toggle') setOpen(!open);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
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
    if (changes.ocrOn || changes.ocrState) showOcr();
    if ((changes.ocr || changes.ocrOn) && open && search.value.trim()) scheduleRender();
    if (changes.items) {
      const next = changes.items.newValue || [];
      if (!next.length && items.size) items.clear();
      if (mergeItems(items, next) || !next.length) {
        if (open) scheduleRender();
      }
    }
  });

  chrome.storage.local
    .get(['items', 'filter', 'ocr', 'ocrOn', 'ocrState', 'preventRefresh'])
    .then((s) => {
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
