// Reads text from YouTube video thumbnails on this device for local search.
// The service worker sends one video's candidate thumbnail URLs at a time;
// this offscreen document reuses a Tesseract worker and releases it after an
// idle spell. Language data is downloaded once from jsDelivr with real
// progress reporting and cached in IndexedDB ("keyval-store" / "keyval").
'use strict';

const DATA = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data';
const IDLE = 30_000;
const MIN_CONFIDENCE = 60;

let worker = null;
let workerLangs = '';
let idleTimer = 0;

// ------------------------------------------------------------------ storage

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('keyval-store');
    req.onupgradeneeded = () => req.result.createObjectStore('keyval');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('keyval', mode);
      const req = fn(tx.objectStore('keyval'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const cacheKey = (lang) => `./${lang}.traineddata`;
const cached = async (lang) => (await idb('readonly', (s) => s.getKey(cacheKey(lang)))) !== undefined;

async function download(langs) {
  const missing = [];
  for (const lang of langs) {
    if (!(await cached(lang))) missing.push(lang);
  }
  if (!missing.length) return;

  const got = new Map(missing.map((l) => [l, 0]));
  const total = new Map();
  let sent = -1;

  const report = () => {
    let sum = 0;
    for (const l of missing) {
      const t = total.get(l) || 0;
      sum += t ? got.get(l) / t : 0;
    }
    const progress = Math.floor((sum / missing.length) * 100) / 100;
    if (progress === sent) return;
    sent = progress;
    chrome.runtime.sendMessage({ type: 'ocr-progress', progress }).catch(() => {});
  };

  report();
  await Promise.all(
    missing.map(async (lang) => {
      const url = `${DATA}/${lang}/4.0.0_best_int/${lang}.traineddata.gz`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      total.set(lang, Number(res.headers.get('content-length')) || 0);
      const reader = res.body.getReader();
      const parts = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got.set(lang, got.get(lang) + value.length);
        report();
      }
      const data = new Uint8Array(await new Blob(parts).arrayBuffer());
      await idb('readwrite', (s) => s.put(data, cacheKey(lang)));
    })
  );
}

// ------------------------------------------------------------------- reading

async function getWorker(langs) {
  const key = langs.join('+');
  if (worker && workerLangs === key) return worker;
  if (worker) await worker.terminate().catch(() => {});
  worker = null;

  await download(langs);
  worker = await Tesseract.createWorker(key, Tesseract.OEM.LSTM_ONLY, {
    workerPath: chrome.runtime.getURL('ocr/worker-quiet.js'),
    corePath: chrome.runtime.getURL('ocr/tesseract-core-simd-lstm.js'),
    langPath: `${DATA}/${langs[0]}/4.0.0_best_int`,
    workerBlobURL: false,
    cacheMethod: 'readOnly',
  });
  await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT });
  workerLangs = key;
  return worker;
}

const CJK = '\\u2e80-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uffef';
const BETWEEN_CJK = new RegExp(`(?<=[${CJK}])\\s+(?=[${CJK}])`, 'g');
const WORDLIKE = /[\p{L}\p{N}]{2,}/u;

function textOf(data) {
  const lines = [];
  for (const b of data.blocks || []) {
    for (const p of b.paragraphs || []) {
      for (const l of p.lines || []) {
        const words = (l.words || [])
          .filter((w) => w.confidence >= MIN_CONFIDENCE)
          .map((w) => w.text.trim())
          .filter(Boolean);
        const line = words.join(' ').replace(BETWEEN_CJK, '');
        if (WORDLIKE.test(line)) lines.push(line);
      }
    }
  }
  return lines.join('\n');
}

async function fetchFirstImage(candidates) {
  for (const url of candidates) {
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (res.ok) return await res.blob();
    } catch {
      // Try next lower-resolution thumbnail candidate
    }
  }
  return null;
}

async function read({ srcs, src, langs }) {
  const w = await getWorker(langs);
  const candidates = Array.isArray(srcs) && srcs.length ? srcs : [src];
  const image = await fetchFirstImage(candidates);
  if (!image) return { text: '' };

  try {
    const { data } = await w.recognize(image, {}, { text: false, blocks: true });
    return { text: textOf(data) };
  } catch {
    return { text: '' };
  }
}

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.target !== 'ocr') return;
  clearTimeout(idleTimer);
  read(m)
    .then(reply, (e) => reply({ error: String(e?.message || e) }))
    .finally(() => {
      idleTimer = setTimeout(() => {
        worker?.terminate().catch(() => {});
        worker = null;
      }, IDLE);
    });
  return true;
});
