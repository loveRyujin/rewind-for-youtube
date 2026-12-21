import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const YT = require('../lib/youtube.js');

// Minimal mock DOM matching the selectors used in lib/youtube.js
class El {
  constructor(tag, attrs = {}, children = []) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') this.attrs.class = v;
      else this.attrs[k] = String(v);
    }
    this.parentElement = null;
    this.childNodes = [];
    for (const c of children) {
      if (typeof c === 'string') {
        this.childNodes.push({ nodeType: 3, nodeValue: c, parentElement: this });
      } else if (c) {
        c.parentElement = this;
        this.childNodes.push(c);
      }
    }
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }
  get src() {
    return this.attrs.src || '';
  }
  get currentSrc() {
    return this.attrs.currentSrc || this.attrs.src || '';
  }
  get classList() {
    return new Set((this.attrs.class || '').split(/\s+/).filter(Boolean));
  }
  matches(selectorList) {
    return selectorList.split(',').some((sel) => matchCompound(this, sel.trim()));
  }
  closest(selectorList) {
    let cur = this;
    while (cur) {
      if (cur.matches(selectorList)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selectorList) {
    const out = [];
    const seen = new Set();
    const walk = (node) => {
      for (const c of node.childNodes || []) {
        if (c.nodeType !== 1) continue;
        if (!seen.has(c) && c.matches(selectorList)) {
          seen.add(c);
          out.push(c);
        }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selectorList) {
    return this.querySelectorAll(selectorList)[0] || null;
  }
}

function matchSimple(el, part) {
  let rem = part;
  // Attribute selectors
  const attrRe = /\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g;
  let m;
  while ((m = attrRe.exec(rem))) {
    const [, name, op, val] = m;
    const actual = el.getAttribute(name);
    if (!op) {
      if (actual === null) return false;
    } else if (op === '=') {
      if (actual !== val) return false;
    } else if (op === '*=') {
      if (actual === null || !actual.includes(val)) return false;
    } else if (op === '^=') {
      if (actual === null || !actual.startsWith(val)) return false;
    } else if (op === '$=') {
      if (actual === null || !actual.endsWith(val)) return false;
    }
  }
  rem = rem.replace(attrRe, '');

  // ID
  const idMatch = rem.match(/#([A-Za-z0-9_-]+)/);
  if (idMatch) {
    if (el.getAttribute('id') !== idMatch[1]) return false;
    rem = rem.replace(idMatch[0], '');
  }

  // Classes
  const clsRe = /\.([A-Za-z0-9_-]+)/g;
  const classes = el.classList;
  while ((m = clsRe.exec(rem))) {
    if (!classes.has(m[1])) return false;
  }
  rem = rem.replace(clsRe, '').trim();

  // Tag
  if (rem && rem !== '*') {
    if (el.tagName !== rem.toUpperCase()) return false;
  }
  return true;
}

function matchCompound(el, selector) {
  const parts = selector.trim().split(/\s+/);
  if (!matchSimple(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchSimple(cur, parts[i])) {
        cur = cur.parentElement;
        found = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

const el = (tag, attrs, children) => new El(tag, attrs, children);

test('isHomeUrl accepts only YouTube home root', () => {
  assert.equal(YT.isHomeUrl({ hostname: 'www.youtube.com', pathname: '/' }), true);
  assert.equal(YT.isHomeUrl({ hostname: 'm.youtube.com', pathname: '/' }), true);
  assert.equal(YT.isHomeUrl('https://www.youtube.com/'), true);
  assert.equal(YT.isHomeUrl('/'), true);

  assert.equal(YT.isHomeUrl({ hostname: 'www.youtube.com', pathname: '/watch' }), false);
  assert.equal(YT.isHomeUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), false);
  assert.equal(YT.isHomeUrl('https://www.youtube.com/results?search_query=test'), false);
  assert.equal(YT.isHomeUrl('https://www.youtube.com/feed/subscriptions'), false);
  assert.equal(YT.isHomeUrl('https://www.youtube.com/@mkbhd'), false);
  assert.equal(YT.isHomeUrl('https://example.com/'), false);
});

test('parseVideoUrl handles watch, shorts, live, mix, youtu.be, and rejects ads/invalid', () => {
  assert.deepEqual(YT.parseVideoUrl('/watch?v=dQw4w9WgXcQ&pp=ygU'), {
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    kind: 'video',
    list: '',
  });
  assert.deepEqual(YT.parseVideoUrl('/shorts/abcDEF12345'), {
    id: 'abcDEF12345',
    url: 'https://www.youtube.com/shorts/abcDEF12345',
    kind: 'short',
    list: '',
  });
  assert.deepEqual(YT.parseVideoUrl('/live/xyz_987-654?feature=share'), {
    id: 'xyz_987-654',
    url: 'https://www.youtube.com/watch?v=xyz_987-654',
    kind: 'live',
    list: '',
  });
  assert.deepEqual(YT.parseVideoUrl('/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'), {
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ',
    kind: 'mix',
    list: 'RDdQw4w9WgXcQ',
  });
  assert.deepEqual(YT.parseVideoUrl('https://youtu.be/dQw4w9WgXcQ'), {
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    kind: 'video',
    list: '',
  });

  assert.equal(YT.parseVideoUrl('https://www.googleadservices.com/pagead/aclk?v=dQw4w9WgXcQ'), null);
  assert.equal(YT.parseVideoUrl('/aclk?sa=l'), null);
  assert.equal(YT.parseVideoUrl('/watch?v=too_short'), null);
  assert.equal(YT.parseVideoUrl('/@channel'), null);
});

test('extractCard parses legacy ytd-rich-grid-media and strips Immersive Translate nodes', () => {
  const card = el('ytd-rich-item-renderer', {}, [
    el('ytd-rich-grid-media', {}, [
      el('ytd-thumbnail-overlay-time-status-renderer', {}, [
        el('span', { id: 'text' }, ['12:34']),
      ]),
      el('a', { id: 'video-title-link', href: '/watch?v=dQw4w9WgXcQ' }, [
        el('yt-formatted-string', { id: 'video-title' }, [
          'Deep Dive into MV3',
          el('span', { class: 'immersive-translate-target-inner' }, ['深入了解 MV3']),
        ]),
      ]),
      el('ytd-channel-name', {}, [
        el('a', { href: '/@chromedevs' }, ['Chrome Devs']),
      ]),
      el('div', { id: 'metadata-line' }, [
        el('span', { class: 'inline-metadata-item' }, ['120K views']),
        el('span', { class: 'inline-metadata-item' }, ['3 days ago']),
      ]),
    ]),
  ]);

  const item = YT.extractCard(card);
  assert.deepEqual(item, {
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Deep Dive into MV3',
    channel: 'Chrome Devs',
    channelUrl: 'https://www.youtube.com/@chromedevs',
    thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    duration: '12:34',
    meta: '120K views · 3 days ago',
    kind: 'video',
    clicked: false,
  });
});

test('extractCard parses modern yt-lockup-view-model (normal, live, mix)', () => {
  const normal = el('ytd-rich-item-renderer', {}, [
    el('yt-lockup-view-model', {}, [
      el('a', { href: '/watch?v=aaaBBBccc11' }, [
        el('yt-thumbnail-badge-view-model', {}, [
          el('div', { class: 'yt-badge-shape__text' }, ['08:05']),
        ]),
      ]),
      el('h3', {}, [
        el('a', { class: 'yt-lockup-metadata-view-model__title', href: '/watch?v=aaaBBBccc11' }, [
          'Modern Lockup Title',
        ]),
      ]),
      el('yt-content-metadata-view-model', {}, [
        el('div', { class: 'yt-content-metadata-view-model__metadata-row' }, [
          el('a', { href: '/@techchannel' }, ['Tech Channel']),
        ]),
        el('div', { class: 'yt-content-metadata-view-model__metadata-row' }, ['45K views · 2 hours ago']),
      ]),
    ]),
  ]);
  const nItem = YT.extractCard(normal);
  assert.equal(nItem.id, 'aaaBBBccc11');
  assert.equal(nItem.title, 'Modern Lockup Title');
  assert.equal(nItem.channel, 'Tech Channel');
  assert.equal(nItem.duration, '08:05');
  assert.equal(nItem.meta, '45K views · 2 hours ago');
  assert.equal(nItem.kind, 'video');

  const live = el('ytd-rich-item-renderer', {}, [
    el('yt-lockup-view-model', {}, [
      el('a', { href: '/watch?v=livE_123456' }, [
        el('badge-shape', { class: 'yt-badge-shape--thumbnail-live' }, [
          el('div', { class: 'yt-badge-shape__text' }, ['LIVE']),
        ]),
      ]),
      el('a', { class: 'yt-lockup-metadata-view-model__title', href: '/watch?v=livE_123456' }, [
        'Breaking News Stream',
      ]),
    ]),
  ]);
  const lItem = YT.extractCard(live);
  assert.equal(lItem.kind, 'live');
  assert.equal(lItem.duration, '');

  const mix = el('ytd-rich-item-renderer', {}, [
    el('yt-lockup-view-model', {}, [
      el('yt-collection-thumbnail-view-model', {}, [
        el('a', { href: '/watch?v=mix_1234567&list=RDmix_1234567' }, []),
      ]),
      el('a', { class: 'yt-lockup-metadata-view-model__title', href: '/watch?v=mix_1234567&list=RDmix_1234567' }, [
        'Mix - Lo-Fi Beats',
      ]),
    ]),
  ]);
  const mItem = YT.extractCard(mix);
  assert.equal(mItem.kind, 'mix');

  // 2026 camelCase YouTube DOM (ytBadgeShapeText + ytContentMetadataViewModelMetadataText)
  const camel = el('ytd-rich-item-renderer', {}, [
    el('yt-lockup-view-model', {}, [
      el('a', { href: '/watch?v=Ghu6Od2nCuA' }, [
        el('yt-thumbnail-badge-view-model', {}, [
          el('badge-shape', { class: 'ytBadgeShapeHost ytBadgeShapeThumbnailBadge' }, [
            el('div', { class: 'ytBadgeShapeText' }, ['2:33:49']),
          ]),
        ]),
      ]),
      el('h3', {}, [
        el('a', { class: 'ytLockupMetadataViewModelTitle', href: '/watch?v=Ghu6Od2nCuA' }, [
          'Lex Fridman Podcast #507',
        ]),
      ]),
      el('yt-content-metadata-view-model', {}, [
        el('div', { class: 'ytContentMetadataViewModelMetadataRow' }, [
          el('span', { class: 'ytContentMetadataViewModelMetadataText' }, [
            el('a', { href: '/@lexfridman' }, ['Lex Fridman']),
          ]),
          el('span', { class: 'ytContentMetadataViewModelMetadataText', 'aria-label': '60万次观看' }, ['60万']),
          el('span', { class: 'ytContentMetadataViewModelMetadataText', 'aria-label': '19小时前' }, ['19小时前']),
        ]),
      ]),
    ]),
  ]);
  const cItem = YT.extractCard(camel);
  assert.equal(cItem.id, 'Ghu6Od2nCuA');
  assert.equal(cItem.title, 'Lex Fridman Podcast #507');
  assert.equal(cItem.channel, 'Lex Fridman');
  assert.equal(cItem.duration, '2:33:49');
  assert.equal(cItem.meta, '60万次观看 · 19小时前');
});

test('extractCard parses Shorts cards and prefers i.ytimg.com thumbnail over avatar', () => {
  const shortCard = el('ytm-shorts-lockup-view-model', {}, [
    el('a', { href: '/shorts/sHoRt_12345' }, [
      el('img', { src: 'https://yt3.ggpht.com/avatar.jpg' }),
      el('img', { src: 'https://i.ytimg.com/vi/sHoRt_12345/oardefault.jpg' }),
    ]),
    el('h3', { class: 'shortsLockupViewModelHostMetadataTitle' }, [
      el('span', {}, ['Quick Keyboard Trick']),
    ]),
    el('div', { class: 'shortsLockupViewModelHostMetadataSubhead' }, ['1.2M views']),
  ]);
  const item = YT.extractCard(shortCard);
  assert.equal(item.kind, 'short');
  assert.equal(item.url, 'https://www.youtube.com/shorts/sHoRt_12345');
  assert.equal(item.title, 'Quick Keyboard Trick');
  assert.equal(item.meta, '1.2M views');
  assert.equal(item.thumb, 'https://i.ytimg.com/vi/sHoRt_12345/oardefault.jpg');

  const reel = el('ytd-reel-item-renderer', {}, [
    el('a', { href: '/shorts/rEeL__98765', title: 'Reel Title' }, []),
  ]);
  assert.equal(YT.extractCard(reel).kind, 'short');
});

test('extractCard filters ads, sponsored badges, and skeletons', () => {
  const adSlot = el('ytd-rich-item-renderer', {}, [
    el('ytd-ad-slot-renderer', {}, [
      el('a', { href: '/watch?v=dQw4w9WgXcQ', title: 'Buy Now' }, []),
    ]),
  ]);
  assert.equal(YT.extractCard(adSlot), null);

  const sponsored = el('ytd-rich-item-renderer', {}, [
    el('a', { href: '/watch?v=dQw4w9WgXcQ', title: 'Sponsored Video' }, []),
    el('badge-shape', {}, [el('div', { class: 'yt-badge-shape__text' }, ['赞助'])]),
  ]);
  assert.equal(YT.extractCard(sponsored), null);

  const skeleton = el('ytd-rich-item-renderer', { id: 'home-page-skeleton' }, [
    el('a', { href: '/watch?v=dQw4w9WgXcQ', title: 'Placeholder' }, []),
  ]);
  assert.equal(YT.extractCard(skeleton), null);
});

test('ocrSourcesFor builds deduplicated high-to-low fallback URLs', () => {
  const urls = YT.ocrSourcesFor({
    id: 'dQw4w9WgXcQ',
    thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
  });
  assert.deepEqual(urls, [
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
  ]);
});

test('upsertItem and mergeItems keep sticky clicked, earliest seenAt, and backfill fields', () => {
  const map = new Map();
  YT.upsertItem(
    map,
    { id: 'v1', title: 'Title 1', channel: '', kind: 'video', clicked: false },
    { sessionId: 's1', now: 1000 }
  );
  // Later lazy-loaded channel & clicked update
  YT.upsertItem(
    map,
    { id: 'v1', title: 'Title 1', channel: 'Chan 1', duration: '05:00', kind: 'live', clicked: true },
    { sessionId: 's2', now: 2000 }
  );
  // Subsequent unclicked sighting must not clear clicked
  YT.upsertItem(map, { id: 'v1', title: 'Title 1', kind: 'video', clicked: false }, { sessionId: 's3', now: 3000 });

  const item = map.get('v1');
  assert.equal(item.seenAt, 1000);
  assert.equal(item.sessionId, 's1');
  assert.equal(item.channel, 'Chan 1');
  assert.equal(item.duration, '05:00');
  assert.equal(item.kind, 'live');
  assert.equal(item.clicked, true);

  // Merge from another tab with earlier seenAt
  const changed = YT.mergeItems(map, [{ id: 'v1', title: 'Title 1', seenAt: 500, sessionId: 's0', clicked: false }]);
  assert.equal(changed, true);
  assert.equal(map.get('v1').seenAt, 500);
  assert.equal(map.get('v1').sessionId, 's0');
  assert.equal(map.get('v1').clicked, true);
});

test('matchesFilter, matchItem (CJK + OCR), and shouldStartNewDivider', () => {
  const items = [
    { id: 'v1', title: 'TypeScript 教程', channel: 'Dev', meta: '1万次观看', kind: 'video', clicked: false, seenAt: 2000, sessionId: 's1' },
    { id: 's1', title: 'Cute Cat', channel: 'Pets', meta: '', kind: 'short', clicked: true, seenAt: 1900, sessionId: 's1' },
    { id: 'l1', title: 'Live Coding', channel: 'Stream', meta: '', kind: 'live', clicked: false, seenAt: 1800, sessionId: 's0' },
  ];

  assert.equal(items.filter((i) => YT.matchesFilter(i, 'video')).length, 1);
  assert.equal(items.filter((i) => YT.matchesFilter(i, 'short')).length, 1);
  assert.equal(items.filter((i) => YT.matchesFilter(i, 'live')).length, 1);
  assert.equal(items.filter((i) => YT.matchesFilter(i, 'unclicked')).length, 2);

  // CJK space-insensitive search
  const q1 = YT.norm('typescript教程');
  assert.deepEqual(YT.matchItem(items[0], q1, {}, false), { matched: true, viaOcr: false, ocrText: '' });

  // OCR search
  const ocrMap = { s1: '猫咪 的 日常' };
  const q2 = YT.norm('猫咪的日常');
  assert.equal(YT.matchItem(items[1], q2, ocrMap, false).matched, false);
  assert.deepEqual(YT.matchItem(items[1], q2, ocrMap, true), {
    matched: true,
    viaOcr: true,
    ocrText: '猫咪 的 日常',
  });

  // Session dividers
  assert.equal(YT.shouldStartNewDivider(null, items[0]), true);
  assert.equal(YT.shouldStartNewDivider(items[0], items[1]), false);
  assert.equal(YT.shouldStartNewDivider(items[1], items[2]), true); // different sessionId
  assert.equal(
    YT.shouldStartNewDivider(
      { sessionId: 'a', seenAt: 20 * 60 * 1000 },
      { sessionId: 'a', seenAt: 0 }
    ),
    true
  );
});

test('ocrTextFromBlocks cleans CJK spacing and filters low-confidence noise', () => {
  const result = YT.ocrTextFromBlocks({
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: '封', confidence: 92 },
                  { text: '面', confidence: 88 },
                  { text: '文', confidence: 95 },
                  { text: '字', confidence: 91 },
                  { text: '!', confidence: 20 },
                ],
              },
              {
                words: [{ text: 'a', confidence: 95 }],
              },
              {
                words: [
                  { text: 'Hello', confidence: 96 },
                  { text: 'World', confidence: 94 },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(result, '封面文字\nHello World');
});
