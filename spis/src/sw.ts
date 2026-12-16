/// <reference lib="webworker" />
import { precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

// NF-1: the whole app (including the ZXing .wasm) is served from the cache after the first visit.
precacheAndRoute(self.__WB_MANIFEST);

/** True when this device has an open session (imported sessions of other devices do not count). No database: false. */
function hasOpenSession(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('spis');
    req.onupgradeneeded = () => {
      req.transaction?.abort(); // database did not exist: do not create it here
      resolve(false);
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('sessions') || !db.objectStoreNames.contains('kv')) {
        db.close();
        return resolve(false);
      }
      const tx = db.transaction(['kv', 'sessions']);
      const kv = tx.objectStore('kv').get('settings');
      const open = tx.objectStore('sessions').index('status').getAll('open');
      tx.oncomplete = () => {
        db.close();
        const dev = (kv.result as { value?: { deviceId?: string } } | undefined)?.value?.deviceId;
        resolve((open.result as { deviceId: string }[]).some((s) => s.deviceId === dev));
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// DAN-8: an update (an active worker already exists) is refused while a session is open; the browser
// tries again on a later visit. On error the update is refused too: an old version is safer than a mid-session swap.
self.addEventListener('install', (e) => {
  if (!self.registration.active) return;
  e.waitUntil(hasOpenSession().then((open) => {
    if (open) throw new Error('Otwarta sesja: aktualizacja odłożona');
  }));
});

self.addEventListener('message', (e) => {
  if ((e.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// OCR engine (public/ocr) is not precached; after the first use it is served from this cache, so it works offline too.
// shortcut: cache is never cleared, so a tesseract.js upgrade needs a new cache name here.
self.addEventListener('fetch', (e) => {
  if (!new URL(e.request.url).pathname.includes('/ocr/')) return;
  e.respondWith(caches.open('ocr').then(async (c) => (await c.match(e.request)) ?? fetch(e.request).then((r) => {
    if (r.ok) void c.put(e.request, r.clone());
    return r;
  })));
});
