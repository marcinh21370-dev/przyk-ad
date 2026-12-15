/// <reference lib="webworker" />
import { precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

// NF-1: the whole app (including the ZXing .wasm) is served from the cache after the first visit.
precacheAndRoute(self.__WB_MANIFEST);

/** True when the app database holds an open session. A missing database means no session. */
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
      if (!db.objectStoreNames.contains('sessions')) {
        db.close();
        return resolve(false);
      }
      const r = db.transaction('sessions').objectStore('sessions').index('status').count('open');
      r.onsuccess = () => {
        db.close();
        resolve(r.result > 0);
      };
      r.onerror = () => {
        db.close();
        reject(r.error);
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
