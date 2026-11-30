/* SkyPulse service worker (website only — the Android app does not use it).
 * - shows notifications for the page and opens the story when one is clicked
 * - installed PWA (Chrome/Edge): checks for alerts in the background via periodic sync */
importScripts('alertcore.js');

const STATE_KEY = new Request(self.location.origin + '/__skypulse_state');
const FEED = new URL('./', self.location.href).href;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data && e.notification.data.url;
  e.waitUntil((async () => {
    if (url) return self.clients.openWindow(url);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) return wins[0].focus();
    return self.clients.openWindow('./');
  })());
});

async function load() { const c = await caches.open('skypulse-state'); const r = await c.match(STATE_KEY); return r ? r.json() : null; }
async function save(st) { const c = await caches.open('skypulse-state'); await c.put(STATE_KEY, new Response(JSON.stringify(st), { headers: { 'content-type': 'application/json' } })); }

async function backgroundCheck() {
  // don't double-notify when an open tab is already checking
  const wins = await self.clients.matchAll({ type: 'window' });
  if (wins.some((w) => w.visibilityState === 'visible')) return;
  await AlertCore.check({
    fetchJSON: (u) => fetch(u, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    load, save,
    notify: (n) => self.registration.showNotification(n.title, { body: n.body, tag: n.id, icon: 'icon.png', badge: 'icon.png', data: { url: n.url || '' }, requireInteraction: n.level === 'critical' }),
  }, { feedUrl: FEED });
}

self.addEventListener('periodicsync', (e) => { if (e.tag === 'skypulse-alerts') e.waitUntil(backgroundCheck()); });
