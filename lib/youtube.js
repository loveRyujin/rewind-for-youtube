(function (root) {
  'use strict';

  const MAX_ITEMS = 3000;
  const SESSION_GAP = 10 * 60 * 1000; // 10 minutes starts a new divider

  const CARD_SELECTOR = [
    'ytd-rich-item-renderer',
    'ytd-reel-item-renderer',
    'ytm-shorts-lockup-view-model',
    'ytm-shorts-lockup-view-model-v2',
    'ytm-rich-item-renderer',
  ].join(', ');

  const AD_SELECTOR = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-display-ad-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-statement-banner-renderer',
    'ytd-brand-video-shelf-renderer',
    'ytd-banner-promo-renderer',
    'ad-slot-renderer',
    'ytd-inline-survey-renderer',
    'ytd-backstage-post-thread-renderer',
  ].join(', ');

  const SKELETON_SELECTOR = [
    'ytd-ghost-grid-renderer',
    '#home-page-skeleton',
    '.rich-grid-media-skeleton',
    '[id*="skeleton"]',
  ].join(', ');

  const PREVIEW_SELECTOR = 'ytd-video-preview';

  const INTERACTIVE_SKIP_SELECTOR = [
    'button',
    'ytd-menu-renderer',
    'yt-icon-button',
    'ytd-thumbnail-overlay-toggle-button-renderer',
    'tp-yt-paper-dialog',
    'ytd-popup-container',
    '.ytp-chrome-bottom',
    '.ytp-progress-bar-container',
    '.ytp-inline-preview-controls',
    '.ytp-mute-button',
    '.ytp-subtitles-button',
    'a[href^="/@"]',
    'a[href^="/channel/"]',
    'a[href^="/c/"]',
    'a[href^="/user/"]',
  ].join(', ');

  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const DURATION_RE = /^\d{1,2}:\d{2}(:\d{2})?$/;
  const AD_TEXT_RE = /^(Ad|Sponsored|广告|廣告|赞助|贊助|スポンサー|광고)$/i;
  const LIVE_TEXT_RE = /^(LIVE|直播|ライブ|실시간)$/i;
  const MIX_TEXT_RE = /^(Mix|合辑|合輯|ミックス)$/i;
  const PLAYLIST_COUNT_RE = /^(\d+\s*(个视频|部影片|videos?|本の動画|개\s*동영상)|播放列表|playlist)$/i;
  const PLAYLIST_CTA_RE = /^(查看完整播放列表|view full playlist)$/i;
  const MIX_TITLE_RE = /^(Mix|合辑|合輯)\s*[-–—]/i;
  const MUSIC_TITLE_RE = /(\[(?:MV|M\/V|Official\s+Audio|Audio)\]|(?:^|\s)(?:Official\s+(?:Music\s+)?Video|Official\s+MV|M\/V|OST)(?:\b|$)|官方\s*MV|音乐录影带)/i;
  const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{8,}$/;
  const TRANSLATION_SELECTOR = '[class*="immersive-translate"]';
  const CJK = '\\u2e80-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uffef';
  const NEAR_CJK = new RegExp(`(?<=[${CJK}])\\s+|\\s+(?=[${CJK}])`, 'g');
  const YOUTUBE_ORIGIN = 'https://www.youtube.com';

  function isYouTubeHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    return h === 'www.youtube.com' || h === 'youtube.com' || h === 'm.youtube.com' || h === 'youtu.be';
  }

  function isHomeUrl(locOrUrl) {
    if (!locOrUrl) return false;
    try {
      let pathname = '';
      if (typeof locOrUrl === 'string') {
        if (locOrUrl.startsWith('/')) {
          pathname = new URL(locOrUrl, YOUTUBE_ORIGIN).pathname;
        } else {
          const u = new URL(locOrUrl);
          if (!isYouTubeHost(u.hostname) || u.hostname === 'youtu.be') return false;
          pathname = u.pathname;
        }
      } else {
        if (locOrUrl.hostname && !isYouTubeHost(locOrUrl.hostname)) return false;
        if (locOrUrl.hostname && String(locOrUrl.hostname).toLowerCase() === 'youtu.be') return false;
        pathname = locOrUrl.pathname || '';
      }
      return pathname === '/' || pathname === '';
    } catch {
      return false;
    }
  }

  function parseVideoUrl(href) {
    if (!href || typeof href !== 'string') return null;
    const raw = href.trim();
    if (!raw || raw.startsWith('javascript:') || raw.startsWith('#')) return null;

    if (/googleadservices\.com|doubleclick\.net/i.test(raw)) return null;

    let u;
    try {
      u = new URL(raw, YOUTUBE_ORIGIN);
    } catch {
      return null;
    }

    const host = u.hostname.toLowerCase();
    if (!isYouTubeHost(host)) return null;
    if (/^\/aclk\b/i.test(u.pathname)) return null;

    let id = '';
    let kind = 'video';
    let list = '';

    if (host === 'youtu.be') {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (!VIDEO_ID_RE.test(seg)) return null;
      id = seg;
    } else if (u.pathname === '/watch') {
      const v = u.searchParams.get('v') || '';
      if (!VIDEO_ID_RE.test(v)) return null;
      id = v;
      list = u.searchParams.get('list') || '';
      if (list.startsWith('RD')) kind = 'mix';
      else if (list) kind = 'playlist';
    } else if (u.pathname === '/playlist') {
      list = u.searchParams.get('list') || '';
      if (!PLAYLIST_ID_RE.test(list)) return null;
      id = `pl:${list}`;
      kind = 'playlist';
    } else if (u.pathname.startsWith('/shorts/')) {
      const seg = u.pathname.slice('/shorts/'.length).split('/')[0];
      if (!VIDEO_ID_RE.test(seg)) return null;
      id = seg;
      kind = 'short';
    } else if (u.pathname.startsWith('/live/')) {
      const seg = u.pathname.slice('/live/'.length).split('/')[0];
      if (!VIDEO_ID_RE.test(seg)) return null;
      id = seg;
      kind = 'live';
    } else {
      return null;
    }

    let url;
    if (kind === 'short') {
      url = `${YOUTUBE_ORIGIN}/shorts/${id}`;
    } else if (id.startsWith('pl:') && list) {
      url = `${YOUTUBE_ORIGIN}/playlist?list=${encodeURIComponent(list)}`;
    } else if ((kind === 'mix' || kind === 'playlist') && list) {
      url = `${YOUTUBE_ORIGIN}/watch?v=${id}&list=${encodeURIComponent(list)}`;
    } else {
      url = `${YOUTUBE_ORIGIN}/watch?v=${id}`;
    }

    return { id, url, kind, list };
  }

  function safeMatches(el, selector) {
    try {
      return Boolean(el && typeof el.matches === 'function' && el.matches(selector));
    } catch {
      return false;
    }
  }

  function safeClosest(el, selector) {
    try {
      return el && typeof el.closest === 'function' ? el.closest(selector) : null;
    } catch {
      return null;
    }
  }

  function safeQuery(el, selector) {
    try {
      return el && typeof el.querySelector === 'function' ? el.querySelector(selector) : null;
    } catch {
      return null;
    }
  }

  function safeQueryAll(el, selector) {
    try {
      return el && typeof el.querySelectorAll === 'function' ? [...el.querySelectorAll(selector)] : [];
    } catch {
      return [];
    }
  }

  function textOf(el) {
    if (!el) return '';
    let out = '';
    (function walk(node) {
      const kids = node.childNodes || [];
      for (const c of kids) {
        if (c.nodeType === 3) {
          out += c.nodeValue || '';
        } else if (c.nodeType === 1) {
          if (safeMatches(c, TRANSLATION_SELECTOR)) continue;
          const tag = String(c.tagName || '').toUpperCase();
          if (tag === 'BR') {
            out += ' ';
          } else if (tag === 'SCRIPT' || tag === 'STYLE') {
            continue;
          } else {
            walk(c);
          }
        }
      }
    })(el);
    return out.replace(/\s+/g, ' ').trim();
  }

  function isNoiseCard(el) {
    if (!el || el.nodeType !== 1) return true;
    if (safeMatches(el, AD_SELECTOR) || safeMatches(el, SKELETON_SELECTOR)) return true;
    if (safeClosest(el, AD_SELECTOR) || safeClosest(el, SKELETON_SELECTOR)) return true;
    if (safeQuery(el, AD_SELECTOR) || safeQuery(el, SKELETON_SELECTOR)) return true;
    if (safeClosest(el, '[hidden]')) return true;
    if (safeQuery(el, '.yt-badge-shape--ad, .badge-shape-wiz--ad, .ytBadgeShapeAd')) return true;

    const badges = safeQueryAll(
      el,
      'badge-shape, .yt-badge-shape__text, .badge-shape-wiz__text, .ytBadgeShapeText, ytd-badge-supported-renderer .badge-style-type-ad, span.ytd-ad-inline-playback-meta-block'
    );
    for (const b of badges) {
      if (AD_TEXT_RE.test(textOf(b))) return true;
    }
    return false;
  }

  function findPrimaryAnchor(el) {
    const anchors = safeQueryAll(el, 'a[href*="/watch"], a[href*="/shorts/"], a[href*="/live/"]');
    for (const a of anchors) {
      const href = a.getAttribute('href') || '';
      const parsed = parseVideoUrl(href);
      if (parsed) return { anchor: a, parsed };
    }
    const playlistAnchors = safeQueryAll(el, 'a[href*="/playlist"]');
    for (const a of playlistAnchors) {
      const href = a.getAttribute('href') || '';
      const parsed = parseVideoUrl(href);
      if (parsed) return { anchor: a, parsed };
    }
    return null;
  }

  function isShortsCard(el, parsed) {
    if (parsed.kind === 'short') return true;
    if (safeMatches(el, 'ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytd-reel-item-renderer, [is-slim-media]')) {
      return true;
    }
    if (safeQuery(el, 'ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytd-reel-item-renderer')) {
      return true;
    }
    if (safeClosest(el, 'ytd-rich-shelf-renderer[is-shorts]')) return true;
    return false;
  }

  function extractDurationAndBadges(el) {
    let duration = '';
    let isLive = false;
    let isMixBadge = false;
    let isPlaylistBadge = false;
    let isMusicBadge = false;

    if (
      safeQuery(
        el,
        '[overlay-style="LIVE"], .badge-style-type-live-now, .badge-style-type-live-now-alternate, .yt-badge-shape--thumbnail-live, .badge-shape-wiz--thumbnail-live, .ytBadgeShapeThumbnailLive'
      )
    ) {
      isLive = true;
    }

    const hasCollectionStack = Boolean(
      safeQuery(el, 'yt-collection-thumbnail-view-model, yt-collections-stack')
    );
    if (safeQuery(el, 'ytd-radio-renderer')) {
      isMixBadge = true;
    }
    if (
      safeQuery(
        el,
        '.badge-style-type-verified-artist, [aria-label*="Official Artist Channel"], [aria-label*="官方音乐人"]'
      )
    ) {
      isMusicBadge = true;
    }

    const badgeEls = safeQueryAll(
      el,
      [
        'ytd-thumbnail-overlay-time-status-renderer #text',
        'span.ytd-thumbnail-overlay-time-status-renderer',
        'yt-thumbnail-badge-view-model .yt-badge-shape__text',
        'yt-thumbnail-badge-view-model .ytBadgeShapeText',
        'thumbnail-overlay-badge-view-model .yt-badge-shape__text',
        'thumbnail-overlay-badge-view-model .ytBadgeShapeText',
        'badge-shape .badge-shape-wiz__text',
        'badge-shape .yt-badge-shape__text',
        'badge-shape .ytBadgeShapeText',
      ].join(', ')
    );

    for (const b of badgeEls) {
      const txt = textOf(b);
      if (!txt) continue;
      let cleanTxt = txt;
      if (/^♪/.test(txt)) {
        isMusicBadge = true;
        cleanTxt = txt.replace(/^♪\s*/, '').trim();
      }
      if (LIVE_TEXT_RE.test(cleanTxt)) {
        isLive = true;
      } else if (MIX_TEXT_RE.test(cleanTxt)) {
        isMixBadge = true;
      } else if (PLAYLIST_COUNT_RE.test(cleanTxt)) {
        isPlaylistBadge = true;
      } else if (!duration && DURATION_RE.test(cleanTxt)) {
        duration = cleanTxt;
      }
    }

    return { duration, isLive, isMixBadge, hasCollectionStack, isPlaylistBadge, isMusicBadge };
  }

  function extractTitle(el, anchor) {
    const selectors = [
      '#video-title',
      '#video-title-link',
      '.yt-lockup-metadata-view-model__title',
      '.yt-lockup-metadata-view-model-wiz__title',
      '.shortsLockupViewModelHostMetadataTitle',
      '.shortsLockupViewModelHostOutsideMetadataTitle',
      'h3 a',
      'h3 span.yt-core-attributed-string',
      'h3 span',
    ];
    for (const sel of selectors) {
      const node = safeQuery(el, sel);
      if (!node) continue;
      const t = textOf(node) || (node.getAttribute('title') || '').trim();
      if (t) return t;
    }
    const attr = (anchor?.getAttribute('title') || anchor?.getAttribute('aria-label') || '').trim();
    return attr;
  }

  function absoluteChannelUrl(href) {
    if (!href) return '';
    try {
      const u = new URL(href, YOUTUBE_ORIGIN);
      if (!isYouTubeHost(u.hostname)) return '';
      return u.href;
    } catch {
      return '';
    }
  }

  function extractChannel(el) {
    const linkSelectors = [
      'ytd-channel-name a[href]',
      '#channel-name a[href]',
      'yt-content-metadata-view-model a[href^="/@"]',
      'yt-content-metadata-view-model a[href^="/channel/"]',
      'yt-content-metadata-view-model a[href^="/c/"]',
      'a[href^="/@"]',
      'a[href^="/channel/"]',
      'a[href^="/c/"]',
    ];
    for (const sel of linkSelectors) {
      const a = safeQuery(el, sel);
      if (!a) continue;
      const name = textOf(a);
      if (name) {
        return { channel: name, channelUrl: absoluteChannelUrl(a.getAttribute('href') || '') };
      }
    }

    const textSelectors = [
      '#channel-name yt-formatted-string',
      'ytd-channel-name yt-formatted-string',
      'yt-content-metadata-view-model .ytContentMetadataViewModelMetadataText',
      'yt-content-metadata-view-model .yt-content-metadata-view-model__metadata-text',
      'yt-content-metadata-view-model .yt-content-metadata-view-model-wiz__metadata-text',
      '.yt-content-metadata-view-model__metadata-row',
      '.yt-content-metadata-view-model-wiz__metadata-row',
      '.ytContentMetadataViewModelMetadataRow',
    ];
    for (const sel of textSelectors) {
      const node = safeQuery(el, sel);
      if (!node) continue;
      const name = textOf(node);
      if (name) return { channel: name, channelUrl: '' };
    }

    return { channel: '', channelUrl: '' };
  }

  function extractMeta(el, channelName) {
    const parts = [];
    const seen = new Set();
    const chanNorm = norm(channelName);
    const push = (raw) => {
      const cleaned = String(raw || '')
        .replace(/\s*[•·]\s*/g, ' · ')
        .trim();
      if (!cleaned) return;
      for (const seg of cleaned.split(' · ')) {
        const s = seg.trim();
        if (!s || PLAYLIST_CTA_RE.test(s)) continue;
        const sNorm = norm(s);
        if (chanNorm && (sNorm === chanNorm || (sNorm.length >= 4 && chanNorm.includes(sNorm)))) continue;
        if (!seen.has(sNorm)) {
          seen.add(sNorm);
          parts.push(s);
        }
      }
    };

    const legacySpans = safeQueryAll(el, '#metadata-line span.inline-metadata-item');
    for (const s of legacySpans) push(textOf(s));

    if (!parts.length) {
      const metaTextNodes = safeQueryAll(
        el,
        'yt-content-metadata-view-model .ytContentMetadataViewModelMetadataText, yt-content-metadata-view-model .yt-content-metadata-view-model__metadata-text, yt-content-metadata-view-model .yt-content-metadata-view-model-wiz__metadata-text'
      );
      for (const n of metaTextNodes) {
        const rawText = textOf(n);
        if (!rawText) continue;
        if (channelName && rawText === channelName) continue;
        // Prefer aria-label when YouTube abbreviates view count (e.g., "60万" -> "60万次观看")
        const aria = (n.getAttribute && n.getAttribute('aria-label')) || '';
        const chosen = aria && aria.length >= rawText.length && aria.includes(rawText) ? aria : rawText;
        push(chosen);
      }
    }

    if (!parts.length) {
      const rows = safeQueryAll(
        el,
        '.yt-content-metadata-view-model__metadata-row, .yt-content-metadata-view-model-wiz__metadata-row, .ytContentMetadataViewModelMetadataRow'
      );
      for (let i = 0; i < rows.length; i++) {
        const t = textOf(rows[i]);
        if (!t) continue;
        // First row is typically the channel name when present
        if (i === 0 && channelName && t === channelName) continue;
        if (i === 0 && !channelName && rows.length > 1) continue;
        push(t);
      }
    }

    if (!parts.length) {
      const shortsMeta = safeQueryAll(
        el,
        '.shortsLockupViewModelHostMetadataSubhead, .shortsLockupViewModelHostOutsideMetadataSubhead'
      );
      for (const s of shortsMeta) push(textOf(s));
    }

    return parts.join(' · ');
  }

  function extractThumb(el, id, kind) {
    if (kind === 'short' || !VIDEO_ID_RE.test(id)) {
      const imgs = safeQueryAll(el, 'img');
      for (const img of imgs) {
        const src = (img.currentSrc || img.getAttribute('src') || img.src || '').trim();
        if (!src || src.startsWith('data:') || src.startsWith('blob:')) continue;
        if (/yt3\.ggpht\.com/i.test(src)) continue;
        if (/i\.ytimg\.com/i.test(src)) return src;
      }
      return VIDEO_ID_RE.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
    }
    return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  }

  function findInPath(path, selector) {
    if (!Array.isArray(path)) return null;
    for (const node of path) {
      if (node && node.nodeType === 1 && safeMatches(node, selector)) {
        return node;
      }
    }
    return null;
  }

  function resolveHomeVideoClick(path) {
    const cardEl = findInPath(path, CARD_SELECTOR);
    const previewEl = findInPath(path, PREVIEW_SELECTOR);
    if (!cardEl && !previewEl) return null;

    let anchor = findInPath(path, 'a[href]');
    const skipNode = findInPath(path, INTERACTIVE_SKIP_SELECTOR);
    if (skipNode && skipNode !== anchor) return null;

    if (!anchor && previewEl) {
      anchor = safeQuery(previewEl, 'a[href*="/watch"], a[href*="/shorts/"], a[href*="/live/"], a[href*="/playlist"]');
    }
    if (!anchor) return null;

    const parsed = parseVideoUrl(anchor.getAttribute('href') || '');
    if (!parsed) return null;

    return { parsed, cardEl, previewEl, anchor };
  }

  function extractCard(el) {
    if (isNoiseCard(el)) return null;

    const found = findPrimaryAnchor(el);
    if (!found) return null;
    const { anchor, parsed } = found;

    const title = extractTitle(el, anchor);
    if (!title) return null;

    const { duration, isLive, isMixBadge, hasCollectionStack, isPlaylistBadge, isMusicBadge } = extractDurationAndBadges(el);

    let kind = 'video';
    let finalUrl = parsed.url;
    if (isShortsCard(el, parsed)) {
      kind = 'short';
    } else if (parsed.kind === 'live' || isLive) {
      kind = 'live';
    } else if (
      isMixBadge ||
      (hasCollectionStack && (parsed.list.startsWith('RD') || MIX_TITLE_RE.test(title)))
    ) {
      kind = 'mix';
    } else if (
      parsed.id.startsWith('pl:') ||
      hasCollectionStack ||
      isPlaylistBadge
    ) {
      kind = 'playlist';
    } else if (isMusicBadge || parsed.list.startsWith('RD') || MUSIC_TITLE_RE.test(title)) {
      kind = 'music';
      if (VIDEO_ID_RE.test(parsed.id)) {
        finalUrl = `${YOUTUBE_ORIGIN}/watch?v=${parsed.id}`;
      }
    } else {
      kind = 'video';
      if (parsed.kind === 'playlist' && VIDEO_ID_RE.test(parsed.id)) {
        finalUrl = `${YOUTUBE_ORIGIN}/watch?v=${parsed.id}`;
      }
    }

    const { channel, channelUrl } = extractChannel(el);
    const meta = extractMeta(el, channel);
    const thumb = extractThumb(el, parsed.id, kind);

    return {
      id: parsed.id,
      url: finalUrl,
      title,
      channel,
      channelUrl,
      thumb,
      duration: kind === 'live' ? '' : duration,
      meta,
      kind,
      clicked: false,
    };
  }

  function ocrSourcesFor(item) {
    if (!item) return [];
    const list = [];
    if (item.id && VIDEO_ID_RE.test(item.id)) {
      list.push(`https://i.ytimg.com/vi/${item.id}/sddefault.jpg`);
      list.push(`https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`);
    }
    if (item.thumb) list.push(item.thumb);
    return [...new Set(list.filter(Boolean))];
  }

  function norm(str) {
    return String(str || '').toLowerCase().replace(NEAR_CJK, '');
  }

  function channelKey(channel, channelUrl) {
    if (channelUrl) {
      try {
        const u = new URL(channelUrl, YOUTUBE_ORIGIN);
        if (isYouTubeHost(u.hostname)) {
          const p = u.pathname.replace(/\/+$/, '').toLowerCase();
          if (p && p !== '/') return `url:${p}`;
        }
      } catch {
        // Fall through to name-based key
      }
    }
    const name = String(channel || '').trim().toLowerCase();
    return name ? `name:${name}` : '';
  }

  function isChannelBlocked(item, blockedList) {
    if (!item || !Array.isArray(blockedList) || !blockedList.length) return false;
    const itemKey = channelKey(item.channel, item.channelUrl);
    const itemName = String(item.channel || '').trim().toLowerCase();
    if (!itemKey && !itemName) return false;

    for (const entry of blockedList) {
      if (!entry) continue;
      if (typeof entry === 'string') {
        const e = entry.trim().toLowerCase();
        if (!e) continue;
        if (itemKey && (e === itemKey || e === itemName)) return true;
        if (itemName && e === itemName) return true;
        continue;
      }
      const entryKey = entry.key || channelKey(entry.name, entry.url);
      const entryName = String(entry.name || '').trim().toLowerCase();
      if (itemKey && entryKey && itemKey === entryKey) return true;
      if (itemName && entryName && itemName === entryName) return true;
    }
    return false;
  }

  function trimItems(sortedList, maxItems) {
    const cap = typeof maxItems === 'number' ? maxItems : MAX_ITEMS;
    const list = Array.isArray(sortedList) ? sortedList : [];
    let pinnedCount = 0;
    for (const it of list) {
      if (it && it.pinned) pinnedCount++;
    }
    let unpinnedBudget = Math.max(0, cap - pinnedCount);
    const out = [];
    for (const it of list) {
      if (!it) continue;
      if (it.pinned) {
        out.push(it);
      } else if (unpinnedBudget > 0) {
        out.push(it);
        unpinnedBudget--;
      }
    }
    return out;
  }

  function highlightRanges(text, queryNorm) {
    if (!text || !queryNorm) return [];
    const str = String(text);
    const lower = str.toLowerCase();

    // Mark whitespace indices that norm() strips via NEAR_CJK.
    const skip = new Uint8Array(lower.length);
    NEAR_CJK.lastIndex = 0;
    let m;
    while ((m = NEAR_CJK.exec(lower))) {
      for (let i = m.index; i < m.index + m[0].length; i++) {
        skip[i] = 1;
      }
      if (m[0].length === 0) NEAR_CJK.lastIndex++;
    }

    let normStr = '';
    const origIdx = [];
    for (let i = 0; i < lower.length; i++) {
      if (skip[i]) continue;
      normStr += lower[i];
      origIdx.push(i);
    }

    const q = String(queryNorm);
    const ranges = [];
    let from = 0;
    while (from <= normStr.length - q.length) {
      const pos = normStr.indexOf(q, from);
      if (pos === -1) break;
      const start = origIdx[pos];
      const end = origIdx[pos + q.length - 1] + 1;
      ranges.push([start, end]);
      from = pos + q.length;
    }
    return ranges;
  }

  function upsertItem(map, data, opts) {
    if (!data || !data.id) return false;
    const now = (opts && opts.now) || Date.now();
    const sessionId = (opts && opts.sessionId) || String(now);
    const prev = map.get(data.id);

    if (!prev) {
      map.set(data.id, {
        ...data,
        clicked: Boolean(data.clicked),
        pinned: Boolean(data.pinned),
        seenAt: data.seenAt || now,
        sessionId: data.sessionId || sessionId,
      });
      return true;
    }

    let changed = false;
    const next = { ...prev };

    const mergedClicked = Boolean(prev.clicked || data.clicked);
    if (mergedClicked !== Boolean(prev.clicked)) {
      next.clicked = mergedClicked;
      changed = true;
    }

    const mergedPinned = Boolean(prev.pinned || data.pinned);
    if (mergedPinned !== Boolean(prev.pinned)) {
      next.pinned = mergedPinned;
      changed = true;
    }

    if (
      sessionId &&
      prev.sessionId !== sessionId &&
      (now > (prev.seenAt || 0) || now - (prev.seenAt || 0) > SESSION_GAP)
    ) {
      next.seenAt = now;
      next.sessionId = sessionId;
      changed = true;
    }

    for (const field of ['title', 'channel', 'channelUrl', 'duration', 'meta', 'thumb', 'url']) {
      if (data[field] && !prev[field]) {
        next[field] = data[field];
        changed = true;
      }
    }

    if (
      data.channel &&
      prev.channel &&
      /\s*(播放列表|playlist)$/i.test(prev.channel) &&
      !/\s*(播放列表|playlist)$/i.test(data.channel)
    ) {
      next.channel = data.channel;
      changed = true;
    }

    if (
      data.meta &&
      prev.meta &&
      ((prev.channel && norm(prev.meta).includes(norm(prev.channel)) && !norm(data.meta).includes(norm(data.channel || prev.channel))) ||
        (/(查看完整播放列表|view full playlist)/i.test(prev.meta) && !/(查看完整播放列表|view full playlist)/i.test(data.meta)))
    ) {
      next.meta = data.meta;
      changed = true;
    }

    if (data.kind && data.kind !== prev.kind) {
      const keepPrev = data.kind === 'video' && (prev.kind === 'live' || prev.kind === 'short');
      if (!keepPrev) {
        next.kind = data.kind;
        changed = true;
      }
    }

    if (data.url && data.url !== prev.url && (data.kind !== 'video' || (prev.kind === 'playlist' && next.kind === 'video'))) {
      next.url = data.url;
      changed = true;
    }

    if (changed) map.set(data.id, next);
    return changed;
  }

  function mergeItems(map, list) {
    let changed = false;
    for (const it of list || []) {
      if (!it || !it.id) continue;
      const prev = map.get(it.id);
      if (!prev) {
        map.set(it.id, { ...it, clicked: Boolean(it.clicked), pinned: Boolean(it.pinned) });
        changed = true;
        continue;
      }
      const next = { ...prev };
      let dirty = false;

      if (typeof it.seenAt === 'number' && (!prev.seenAt || it.seenAt > prev.seenAt)) {
        next.seenAt = it.seenAt;
        if (it.sessionId) next.sessionId = it.sessionId;
        dirty = true;
      }
      if (it.clicked && !prev.clicked) {
        next.clicked = true;
        dirty = true;
      }
      if (it.pinned && !prev.pinned) {
        next.pinned = true;
        dirty = true;
      }
      for (const field of ['title', 'channel', 'channelUrl', 'duration', 'meta', 'thumb', 'url']) {
        if (it[field] && !prev[field]) {
          next[field] = it[field];
          dirty = true;
        }
      }
      if (it.kind && it.kind !== prev.kind) {
        const keepPrev = it.kind === 'video' && (prev.kind === 'live' || prev.kind === 'short');
        if (!keepPrev) {
          next.kind = it.kind;
          dirty = true;
        }
      }
      if (dirty) {
        map.set(it.id, next);
        changed = true;
      }
    }
    return changed;
  }

  function matchesFilter(item, filterId) {
    if (!item) return false;
    switch (filterId) {
      case 'pinned':
        return Boolean(item.pinned);
      case 'video':
        return !item.kind || item.kind === 'video';
      case 'music':
        return item.kind === 'music';
      case 'mix':
        return item.kind === 'mix';
      case 'playlist':
        return item.kind === 'playlist';
      case 'short':
        return item.kind === 'short';
      case 'live':
        return item.kind === 'live';
      case 'unclicked':
        return !item.clicked;
      case 'all':
      default:
        return true;
    }
  }

  function matchItem(item, queryNorm, ocrMap, ocrOn) {
    if (!queryNorm) return { matched: true, viaOcr: false, ocrText: '' };
    const base = norm(`${item.title || ''}\n${item.channel || ''}\n${item.meta || ''}`);
    if (base.includes(queryNorm)) {
      return { matched: true, viaOcr: false, ocrText: '' };
    }
    if (ocrOn && ocrMap && item.id) {
      const ocrText = ocrMap[item.id] || '';
      if (ocrText && norm(ocrText).includes(queryNorm)) {
        return { matched: true, viaOcr: true, ocrText };
      }
    }
    return { matched: false, viaOcr: false, ocrText: '' };
  }

  function shouldStartNewDivider(prevItem, currItem) {
    if (!prevItem) return true;
    if (!currItem) return false;
    if (prevItem.sessionId && currItem.sessionId && prevItem.sessionId !== currItem.sessionId) {
      return true;
    }
    return (prevItem.seenAt || 0) - (currItem.seenAt || 0) > SESSION_GAP;
  }

  function ocrTextFromBlocks(data, minConfidence) {
    const threshold = typeof minConfidence === 'number' ? minConfidence : 60;
    const betweenCjk = new RegExp(`(?<=[${CJK}])\\s+(?=[${CJK}])`, 'g');
    const wordlike = /[\p{L}\p{N}]{2,}/u;
    const lines = [];
    for (const b of (data && data.blocks) || []) {
      for (const p of b.paragraphs || []) {
        for (const l of p.lines || []) {
          const words = (l.words || [])
            .filter((w) => w.confidence >= threshold)
            .map((w) => String(w.text || '').trim())
            .filter(Boolean);
          const line = words.join(' ').replace(betweenCjk, '');
          if (wordlike.test(line)) lines.push(line);
        }
      }
    }
    return lines.join('\n');
  }

  const api = {
    MAX_ITEMS,
    SESSION_GAP,
    CARD_SELECTOR,
    AD_SELECTOR,
    SKELETON_SELECTOR,
    PREVIEW_SELECTOR,
    INTERACTIVE_SKIP_SELECTOR,
    isHomeUrl,
    parseVideoUrl,
    resolveHomeVideoClick,
    textOf,
    isNoiseCard,
    extractCard,
    ocrSourcesFor,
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
    ocrTextFromBlocks,
  };

  if (root) root.__REWIND_YT__ = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
