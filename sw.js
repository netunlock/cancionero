// =====================================================================
// sw.js — Service worker: hace que el cancionero funcione SIN INTERNET
// ---------------------------------------------------------------------
// Estrategia "primero la red": con conexión siempre se baja la última
// versión (y se guarda una copia); sin conexión se usa la copia guardada.
// Las canciones no pasan por acá: viven en el localStorage del teléfono.
// =====================================================================
const CACHE = 'cancionero-v3';
const KIT_80 = ['bombo', 'redoblante', 'hhCerrado', 'hhAbierto', 'ride', 'crash', 'tomAgudo', 'tomGrave']
  .map(p => `./muestras/hardrock80/${p}.wav`);
const ARCHIVOS = [
  './', './index.html', './estilos.css', './manifest.webmanifest',
  './js/teoria.js', './js/parser.js', './js/diagramas.js', './js/sonido.js',
  './js/maqueta.js', './js/bateria.js', './js/app.js',
  './iconos/icono-192.png', './iconos/icono-512.png', './iconos/apple-touch-icon.png', './iconos/favicon-32.png',
  ...KIT_80,                       // muestras del kit "Hard rock 80s" (≈ 670 KB)
];

// Al instalar: se guarda una copia de todo para poder abrir sin conexión
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

// Al activar: se borran copias de versiones anteriores
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(claves => Promise.all(claves.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // cache: 'no-cache' = preguntarle siempre al servidor si hay versión nueva (si no
  // cambió responde "304" y no se baja nada); si no, el navegador podría usar una
  // copia vieja de su propia caché y las actualizaciones tardarían en llegar.
  const fresco = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });
  e.respondWith(
    fetch(fresco)
      .then(resp => {
        if (resp.ok) { const copia = resp.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
        return resp;
      })
      // Sin red: la copia guardada (ignorando "?…" y "#…" de la dirección)
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
