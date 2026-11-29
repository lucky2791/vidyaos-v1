import { useSyncExternalStore } from 'react';
import { Workbox } from 'workbox-window';
import { flushOutbox } from './lib/outbox';

/**
 * Registers the service worker (production builds) and exposes a "new version
 * available" flag. Updates are applied only when the user taps "Update now",
 * so a page never reloads in the middle of marking attendance.
 */
let wb: Workbox | null = null;
let needRefresh = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  wb = new Workbox('/sw.js', { scope: '/' });
  wb.addEventListener('waiting', () => { needRefresh = true; emit(); });
  wb.addEventListener('message', (e) => {
    if (e.data?.type === 'OUTBOX_FLUSH') void flushOutbox();
  });
  void wb.register();
  // Check for a new version every 30 minutes while the app is open.
  setInterval(() => wb?.update(), 30 * 60_000);
}

export function useSwUpdate() {
  const flag = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => needRefresh);
  return {
    needRefresh: flag,
    update: () => {
      if (!wb) return window.location.reload();
      wb.addEventListener('controlling', () => window.location.reload());
      wb.messageSkipWaiting();
    },
  };
}
