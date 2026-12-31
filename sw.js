/* Service worker de Carnet de notes.
 * Estrategia (la misma que Capitalia y By Heart):
 *   - "Primero la red": con conexión se usa siempre la última versión publicada
 *     (saltándose la caché HTTP), esperando como mucho NET_TIMEOUT. Lo descargado
 *     se guarda como copia sin conexión.
 *   - Sin red, o si el servidor no responde a tiempo: la copia guardada.
 *   - El service worker se actualiza solo (skipWaiting + clients.claim), sin avisos.
 * Las cachés llevan el prefijo "carnet-": otras apps viven en el mismo dominio de
 * GitHub Pages y comparten almacén. */
importScripts('js/version.js?v=__BUILD__');
const PREFIX = 'carnet-';
// Una caché por publicación: el workflow cambia APP_BUILD en cada despliegue
const CACHE = PREFIX + self.APP_VERSION + '-' + self.APP_BUILD;
const NET_TIMEOUT = 3000;
const ASSETS = [
  './',
  'index.html',
  'css/app.css',
  'js/version.js',
  'js/curriculo.js',
  'js/cifrado.js',
  'js/tema.js',
  'js/xlsx.js',
  'js/app.js',
  'js/pwa.js',
  'manifest.webmanifest',
  'CHANGELOG.md',
  'manual.html',
  'css/manual.css',
  'img/manual/pruebas.png',
  'img/manual/prueba.png',
  'img/manual/calificar.png',
  'img/manual/resultados.png',
  'img/manual/boletin.png',
  'img/manual/porcentajes.png',
  'img/manual/alumnos.png',
  'img/manual/cerrar-curso.png',
  'img/manual/curso-cerrado.png',
  'img/manual/ficha.png',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchFresh(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
  const fresh = new Request(req.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctrl.signal });
  return fetch(fresh).finally(() => clearTimeout(timer));
}

async function fromCache(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  if (req.mode === 'navigate') return cache.match('index.html');
  return undefined;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Solo lo que es de esta app (no tocar otras apps del mismo dominio).
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL('./', self.location).pathname)) return;
  e.respondWith((async () => {
    try {
      const res = await fetchFresh(req);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    } catch (err) {
      return (await fromCache(req)) || Response.error();
    }
  })());
});
