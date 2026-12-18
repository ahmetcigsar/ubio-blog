// Anlık bildirimlerin service worker'ı: yalnızca bildirimi gösterir ve tıklanınca paneli açar; sayfa isteklerine karışmaz.
import type { APIRoute } from 'astro';

const SCRIPT = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '', { body: d.body || '', tag: d.tag, renotify: Boolean(d.tag), data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url.startsWith(self.location.origin) && 'focus' in w) return w.focus().then((f) => (f && 'navigate' in f ? f.navigate(url) : f));
    return self.clients.openWindow(url);
  }));
});
`;

export const GET: APIRoute = () => new Response(SCRIPT, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Service-Worker-Allowed': '/api/admin/push/' } });
