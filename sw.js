// Cache per l'uso offline. Cambia VERSIONE a ogni aggiornamento dei file.
const VERSIONE = 'flpit-presenta-v9';
const FILE = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'font/Barlow-500-normal.woff2', 'font/Barlow-700-normal.woff2', 'font/Barlow-800-normal.woff2', 'font/BodoniModa-500-italic.woff2',
  'img/lampada-giro.jpg', 'img/sette-colori.jpg', 'img/stazione.jpg',
  ...['mancinis', 'ferro', 'grid-lounge', 'shimara', 'bocasu', 'streets-of-kovai'].map(n => `img/clienti/${n}.jpg`),
  ...['passa-1', 'passa-2', 'passa-3', 'torna-1', 'torna-2', 'accende', 'giro', 'appoggia-1', 'appoggia-2', 'rosso', 'chiama', 'chiamata',
    'carta-1', 'carta-2', 'colore', 'tocco', 'scelta', 'scompone', 'impila', 'salva'].map(n => `audio/${n}.wav`),
  'video/flpit-video.mp4'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n !== VERSIONE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// I video su iPhone/iPad chiedono pezzi del file (Range): li ritagliamo dalla copia salvata.
async function rispostaRange(req) {
  const c = await caches.open(VERSIONE);
  const intera = await c.match(req.url, { ignoreSearch: true });
  if (!intera) return fetch(req);
  const buf = await intera.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  const tot = buf.byteLength;
  const inizio = m && m[1] ? +m[1] : 0;
  const fine = m && m[2] ? Math.min(+m[2], tot - 1) : tot - 1;
  return new Response(buf.slice(inizio, fine + 1), { status: 206, headers: {
    'Content-Type': intera.headers.get('Content-Type') || 'video/mp4',
    'Content-Range': `bytes ${inizio}-${fine}/${tot}`, 'Content-Length': String(fine - inizio + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.headers.get('range')) { e.respondWith(rispostaRange(req)); return; }
  // Video e media: prima la cache (sono grandi e non cambiano). Il resto: prima la rete, poi la cache se offline.
  if (/\.(mp4|jpg|png|woff2|mp3|wav)$/.test(new URL(req.url).pathname)) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
    return;
  }
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(r => { const copia = r.clone(); caches.open(VERSIONE).then(c => c.put(req, copia)); return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
