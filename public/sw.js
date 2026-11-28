// Service worker de Mou-te: la app y los horarios funcionan sin conexión.
const APP = 'moute-app-v1';
const DATOS = 'moute-datos-v1';
const TESELAS = 'moute-teselas-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![APP, DATOS, TESELAS].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function redPrimero(req, cache) {
  const c = await caches.open(cache);
  try {
    const r = await fetch(req);
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch {
    const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') return (await c.match('/')) ?? Response.error();
    throw new Error('sin conexión');
  }
}

async function cachePrimero(req, cache) {
  const c = await caches.open(cache);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) c.put(req, r.clone());
  return r;
}

let podando = false;
async function podarTeselas() {
  if (podando) return;
  podando = true;
  const c = await caches.open(TESELAS);
  const ks = await c.keys();
  for (const k of ks.slice(0, Math.max(0, ks.length - 1500))) await c.delete(k);
  podando = false;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/avisos') e.respondWith(redPrimero(req, DATOS));
      return; // el resto del tiempo real no se guarda
    }
    if (url.pathname === '/data/tt.bin.gz') {
      // Versionado con ?v=: cuando cambia la versión se descarga y se borran las anteriores.
      e.respondWith((async () => {
        const c = await caches.open(DATOS);
        const hit = await c.match(req);
        if (hit) return hit;
        const r = await fetch(req);
        if (r.ok) {
          for (const k of await c.keys()) if (new URL(k.url).pathname === '/data/tt.bin.gz') await c.delete(k);
          await c.put(req, r.clone());
        }
        return r;
      })());
      return;
    }
    if (url.pathname.startsWith('/data/')) { e.respondWith(redPrimero(req, DATOS)); return; }
    if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) { e.respondWith(cachePrimero(req, APP)); return; }
    if (req.mode === 'navigate') { e.respondWith(redPrimero(new Request('/'), APP)); return; }
    return;
  }
  if (url.host === 'tiles.openfreemap.org') {
    // Teselas, iconos y tipografías no cambian (van en rutas con fecha): caché primero.
    // El estilo y la descripción del mapa sí cambian cuando OpenFreeMap publica versión: red primero.
    if (/\.(pbf|png|json)$/.test(url.pathname) && /\/(\d{8}_|sprites\/|fonts\/)/.test(url.pathname)) {
      e.respondWith(cachePrimero(req, TESELAS).finally(() => { podarTeselas(); }));
    } else {
      e.respondWith(redPrimero(req, TESELAS));
    }
  }
});
