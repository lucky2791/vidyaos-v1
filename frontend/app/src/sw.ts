/// <reference lib="webworker" />
/**
 * VidyaOS service worker
 *  - Precaches the app shell (HTML, JS, CSS, fonts, icons) → opens instantly and works offline.
 *  - SPA navigation fallback to index.html (except /api).
 *  - Images: cache-first with expiry.
 *  - Web push: shows notifications and opens the right screen on tap.
 *  - Background Sync: replays the offline outbox (attendance etc.) even when the app is closed.
 * API data for offline use is persisted by React Query in IndexedDB (per user, cleared on logout),
 * so the SW does not cache API responses itself.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { createStore, del, entries } from 'idb-keyval';
import { WEBSITE_PATHS } from './website-paths';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };

// No "directory index": a request for "/" must reach the server, where the website lives.
precacheAndRoute(self.__WB_MANIFEST, { directoryIndex: null as unknown as string });
cleanupOutdatedCaches();

registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, WEBSITE_PATHS] }));

registerRoute(
  ({ request, url }) => request.destination === 'image' && url.origin === self.location.origin,
  new CacheFirst({
    cacheName: 'images',
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] }), new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 30 * 86400 })],
  }),
);

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// ── Push notifications ───────────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try { data = event.data?.json() ?? {}; } catch { data = { title: 'VidyaOS', body: event.data?.text() }; }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'VidyaOS', {
      body: data.body ?? '',
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-48.png',
      tag: data.tag,
      data: { url: data.url ?? '/home' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/home', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = all.find((c) => new URL(c.url).origin === self.location.origin);
    if (client) {
      await client.focus();
      await (client as WindowClient).navigate(url).catch(() => client.postMessage({ type: 'NAVIGATE', url }));
    } else {
      await self.clients.openWindow(url);
    }
  })());
});

// ── Background Sync for the offline outbox ──────────────────────────────────
const outbox = createStore('vidyaos-outbox', 'ops');

async function replayOutbox() {
  const clients = await self.clients.matchAll({ type: 'window' });
  if (clients.length) {
    // An open app replays with its own session (and shows a toast).
    clients.forEach((c) => c.postMessage({ type: 'OUTBOX_FLUSH' }));
    return;
  }
  const waiting = (await entries<string, any>(outbox)).map(([, v]) => v).sort((a, b) => a.createdAt - b.createdAt);
  if (!waiting.length) return;
  const refresh = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
  if (!refresh.ok) return; // signed out: keep ops for the next sign-in
  const { accessToken } = await refresh.json();
  // Only what the signed-in person saved: someone else's work waits for them.
  const me = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!me.ok) throw new Error(`Replay failed: ${me.status}`);
  const userId = (await me.json()).user.id;
  const ops = waiting.filter((op) => !op.owner || op.owner === userId);
  if (!ops.length) return;
  for (const op of ops) {
    const res = await fetch(`/api${op.path}`, {
      method: op.method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: op.body !== undefined ? JSON.stringify(op.body) : undefined,
    });
    if (res.ok || (res.status >= 400 && res.status < 500)) await del(op.id, outbox);
    else throw new Error(`Replay failed: ${res.status}`); // let the browser retry the sync later
  }
  await self.registration.showNotification('Offline changes synced', {
    body: `${ops.length} change${ops.length > 1 ? 's were' : ' was'} saved to the school server.`,
    icon: '/icons/icon-192.png', tag: 'outbox-synced',
  });
}

self.addEventListener('sync', (event: any) => {
  if (event.tag === 'vos-outbox') event.waitUntil(replayOutbox());
});
