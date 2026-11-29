'use client';

/**
 * Tiny IndexedDB key-value store for offline use (no dependency).
 * Holds per workspace: the last snapshot (`snap:<ws>`) and the queue of
 * changes made while the server was unreachable (`outbox:<ws>`).
 * Falls back to an in-memory map where IndexedDB is unavailable.
 */
const DB = 'hpt-offline';
const STORE = 'kv';
const memory = new Map();
let dbPromise = null;

function open() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  if (!db) return fn(null);
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => resolve(undefined);
      t.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}

export async function kvGet(key) {
  const v = await tx('readonly', (s) => (s ? s.get(key) : null));
  return v === undefined || v === null ? (memory.has(key) ? memory.get(key) : null) : v;
}

export async function kvSet(key, value) {
  memory.set(key, value);
  await tx('readwrite', (s) => (s ? s.put(value, key) : null));
}

export async function kvDel(key) {
  memory.delete(key);
  await tx('readwrite', (s) => (s ? s.delete(key) : null));
}
