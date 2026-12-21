// Toolbar icon (or Alt+Shift+R): toggle the drawer on a YouTube tab;
// anywhere else, or on a tab opened before install, open YouTube Home.
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'toggle' });
  } catch {
    chrome.tabs.create({ url: 'https://www.youtube.com/' });
  }
});

// ------------------------------------------------------- thumbnail text OCR
//
// With "ocrOn" enabled, each recorded video's thumbnail is OCR'd once on
// this device (newest first) via ocr/offscreen.js and stored in "ocr"
// (videoId -> text). "ocrState" exposes progress to the drawer:
//   { phase: 'download', progress } | { phase: 'working', left }
//   | { phase: 'ready' } | { phase: 'error' }.

const OCR_DOC = 'ocr/offscreen.html';
const FLUSH_EVERY = 3;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function ocrLangs() {
  const l = chrome.i18n.getUILanguage().toLowerCase();
  const extra = l.startsWith('zh')
    ? /tw|hk|mo|hant/.test(l)
      ? 'chi_tra'
      : 'chi_sim'
    : l.startsWith('ja')
      ? 'jpn'
      : l.startsWith('ko')
        ? 'kor'
        : '';
  return extra ? [extra, 'eng'] : ['eng'];
}

function ocrSourcesFor(item) {
  const list = [];
  if (item?.id && VIDEO_ID_RE.test(item.id)) {
    list.push(`https://i.ytimg.com/vi/${item.id}/sddefault.jpg`);
    list.push(`https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`);
  }
  if (item?.thumb) list.push(item.thumb);
  return [...new Set(list.filter(Boolean))];
}

async function hasDoc() {
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
}

async function openDoc() {
  if (await hasDoc()) return;
  try {
    await chrome.offscreen.createDocument({
      url: OCR_DOC,
      reasons: ['WORKERS'],
      justification: 'Reads text in YouTube video thumbnails locally on this device for search.',
    });
  } catch (e) {
    if (!/single offscreen/i.test(String(e?.message))) throw e;
  }
}

async function closeDoc() {
  if (await hasDoc()) await chrome.offscreen.closeDocument().catch(() => {});
}

let lastState = '';
function setState(state) {
  const s = JSON.stringify(state);
  if (s === lastState) return;
  lastState = s;
  return chrome.storage.local.set({ ocrState: state });
}

chrome.runtime.onMessage.addListener((m) => {
  if (m?.type === 'ocr-progress') {
    setState({ phase: 'download', progress: m.progress });
  }
});

let pumping = false;
let again = false;
let failed = false;

async function pumpOnce() {
  const { ocrOn, items = [], ocr = {} } = await chrome.storage.local.get(['ocrOn', 'items', 'ocr']);
  if (!ocrOn) {
    await closeDoc();
    return;
  }
  if (failed) return;

  // Keep only OCR entries whose video ID is still retained in items.
  const keep = new Set();
  const todo = [];
  for (const it of items) {
    if (!it?.id) continue;
    keep.add(it.id);
    if (!(it.id in ocr)) todo.push(it);
  }

  let dirty = false;
  for (const id of Object.keys(ocr)) {
    if (!keep.has(id)) {
      delete ocr[id];
      dirty = true;
    }
  }

  if (!todo.length) {
    if (dirty) await chrome.storage.local.set({ ocr });
    await setState({ phase: 'ready' });
    return;
  }

  await openDoc();
  const langs = ocrLangs();
  let since = 0;

  for (let i = 0; i < todo.length && !again; i++) {
    const it = todo[i];
    if (i === 0 && !lastState.includes('download')) {
      await setState({ phase: 'working', left: todo.length });
    }
    const res = await chrome.runtime.sendMessage({
      target: 'ocr',
      srcs: ocrSourcesFor(it),
      langs,
    });
    if (!res || res.error) {
      failed = true;
      console.warn('[rewind-yt] ocr', res?.error);
      if (dirty) await chrome.storage.local.set({ ocr });
      await setState({ phase: 'error' });
      return;
    }
    ocr[it.id] = res.text;
    dirty = true;
    if (++since >= FLUSH_EVERY || i === 0) {
      since = 0;
      dirty = false;
      await chrome.storage.local.set({ ocr });
      await setState({ phase: 'working', left: todo.length - i - 1 });
    }
  }

  if (dirty) await chrome.storage.local.set({ ocr });
  if (!again) await setState({ phase: 'ready' });
}

async function pump() {
  if (pumping) {
    again = true;
    return;
  }
  pumping = true;
  try {
    do {
      again = false;
      await pumpOnce();
    } while (again);
  } catch (e) {
    console.warn('[rewind-yt] ocr', e);
  } finally {
    pumping = false;
  }
}

let pumpTimer = 0;
function schedulePump(delay) {
  clearTimeout(pumpTimer);
  pumpTimer = setTimeout(pump, delay);
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.ocrOn || c.ocrRetry) {
    failed = false;
    schedulePump(0);
  } else if (c.items) {
    schedulePump(3000);
  }
});

schedulePump(1000);
