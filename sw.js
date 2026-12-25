// Pacemate Service Worker: App offline verfügbar machen.
// VERSION wird beim Build automatisch ersetzt, damit Updates ankommen.
const VERSION = '19fb40414d';
const CACHE = 'pacemate-' + VERSION;
const CORE = ['./', './index.html', './manifest.webmanifest', './pwa.js', './cloud.js', './friends.js', './supabase.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('pacemate-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Teilen-Menü (Android): geteilte Mail entgegennehmen, zwischenspeichern, App öffnen
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await req.formData(), c = await caches.open('pacemate-share');
        const text = ['title', 'text', 'url'].map(k => fd.get(k)).filter(v => typeof v === 'string' && v.trim()).join('\n\n');
        await c.put('./__shared.json', new Response(JSON.stringify({ text, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
        const f = fd.getAll('mail').find(x => x && typeof x === 'object' && x.size);
        if (f) await c.put('./__shared-file', new Response(f, { headers: { 'X-Name': encodeURIComponent(f.name || 'mail.eml') } }));
      } catch {}
      return Response.redirect(new URL('./?geteilt=1', self.registration.scope).href, 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // App-Seite: erst Netz (frische Version), sonst Cache (offline)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put('./index.html', c)); return r; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  // Skripte: erst Netz, damit Updates sofort greifen
  if (url.origin === location.origin && url.pathname.endsWith('.js')) {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  // Eigene Dateien und Google Fonts: Cache zuerst, im Hintergrund auffrischen
  if (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
