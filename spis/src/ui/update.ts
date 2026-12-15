import { useSyncExternalStore } from 'react';

/**
 * DAN-8: updates only with the user's confirmation. The new service worker itself refuses to install
 * while a session is open (sw.ts); the app offers a waiting version only when no session is open.
 */
let ready = false;
let reg: ServiceWorkerRegistration | undefined;
const subs = new Set<() => void>();

export function initSW() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('./sw.js').then((r) => {
    reg = r;
    // A worker that finished installing while another one is active is a waiting update.
    const track = (w: ServiceWorker | null) => {
      const check = () => {
        if (w?.state === 'installed' && r.active && !ready) {
          ready = true;
          subs.forEach((f) => f());
        }
      };
      w?.addEventListener('statechange', check);
      check();
    };
    track(r.waiting);
    track(r.installing);
    r.addEventListener('updatefound', () => track(r.installing));
  }, () => undefined);
}

export const useUpdateReady = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => ready);
export const updateReady = () => ready;
/** After a session closes: look again for a version whose installation was refused while it was open. */
export const checkForUpdate = () => void reg?.update().catch(() => undefined);
export function applyUpdate() {
  const w = reg?.waiting;
  if (!w) return location.reload();
  w.addEventListener('statechange', () => w.state === 'activated' && location.reload());
  w.postMessage({ type: 'SKIP_WAITING' });
}
