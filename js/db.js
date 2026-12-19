// Tiny IndexedDB wrapper for storing uploaded audio blobs in the browser.
// Metadata lives in localStorage (see store.js); the actual audio files live here.

const DB_NAME = 'airwave-studio';
const DB_VERSION = 1;
const STORE = 'audio';

let dbPromise = null;
const urlCache = new Map(); // key -> object URL
const memoryFallback = new Map(); // used only if IndexedDB is blocked

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open audio storage.'));
    req.onblocked = () => reject(new Error('Audio storage is blocked by another tab.'));
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    t.onerror = () => reject(t.error || new Error('Audio storage error.'));
    t.onabort = () => reject(t.error || new Error('Audio storage was aborted.'));
  }));
}

export async function putAudio(key, blob) {
  try {
    await tx('readwrite', (store) => store.put(blob, key));
    memoryFallback.delete(key);
    if (urlCache.has(key)) {
      URL.revokeObjectURL(urlCache.get(key));
      urlCache.delete(key);
    }
  } catch (err) {
    // Private browsing or locked-down browsers: keep it playable for this session.
    console.warn('IndexedDB unavailable, using session memory for audio.', err);
    memoryFallback.set(key, blob);
  }
}

export async function getAudio(key) {
  if (memoryFallback.has(key)) return memoryFallback.get(key);
  try {
    return await tx('readonly', (store) => store.get(key));
  } catch (err) {
    console.warn('Could not read audio from IndexedDB.', err);
    return null;
  }
}

export async function deleteAudio(key) {
  memoryFallback.delete(key);
  if (urlCache.has(key)) {
    URL.revokeObjectURL(urlCache.get(key));
    urlCache.delete(key);
  }
  try {
    await tx('readwrite', (store) => store.delete(key));
  } catch (err) {
    console.warn('Could not delete audio from IndexedDB.', err);
  }
}

// Resolve a track/transition source to a playable URL.
// src = { kind: 'url', url: 'demo/audio/x.mp3' } or { kind: 'idb', key: 'track:...' }
export async function resolveSrc(src) {
  if (!src) throw new Error('This item has no audio file.');
  if (src.kind === 'url') return src.url;
  if (src.kind === 'idb') {
    if (urlCache.has(src.key)) return urlCache.get(src.key);
    const blob = await getAudio(src.key);
    if (!blob) throw new Error('The audio file for this item is missing from this browser.');
    const url = URL.createObjectURL(blob);
    urlCache.set(src.key, url);
    return url;
  }
  throw new Error('Unknown audio source.');
}

export async function getBlob(src) {
  if (src.kind === 'idb') return getAudio(src.key);
  const res = await fetch(src.url);
  if (!res.ok) throw new Error('Could not load audio file.');
  return res.blob();
}

// Read duration (seconds) from a playable URL.
export function readDuration(url) {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    a.preload = 'metadata';
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      a.removeAttribute('src');
      a.load();
      fn(value);
    };
    a.onloadedmetadata = () => {
      const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
      done(resolve, d);
    };
    a.onerror = () => done(reject, new Error('That file could not be read as audio.'));
    setTimeout(() => done(resolve, 0), 12000);
    a.src = url;
  });
}
