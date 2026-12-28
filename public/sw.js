/*
 * Keeps the app itself available offline, and the map around saved walks.
 * Finding new walks and timetables still need a connection.
 */
const SHELL = 'trails-shell-v1';
/** Map tiles downloaded for saved walks (filled by src/ui/offline.ts — the names must match). */
const MAP_CACHE = 'trails-maps-v1';
/** The map's style, fonts and symbols, kept as they are used. */
const MAP_PARTS = 'trails-map-parts-v1';
const MAP_HOST = 'tiles.openfreemap.org';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  const ours = [SHELL, MAP_CACHE, MAP_PARTS];
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !ours.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The network, but only for so long: on a hillside one bar of signal can hang for a minute. */
function fetchWithin(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('slow')), ms);
    fetch(req).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function keep(cacheName, req, res) {
  if (res.ok) {
    const copy = res.clone();
    caches.open(cacheName).then((c) => c.put(req, copy));
  }
  return res;
}

/** A map tile: the copy kept for a saved walk if there is one, else the network. */
async function mapTile(req, url) {
  const m = url.pathname.match(/^\/planet\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
  if (m) {
    const cache = await caches.open(MAP_CACHE);
    const hit = await cache.match(`https://${MAP_HOST}/planet/kept/${m[1]}/${m[2]}/${m[3]}.pbf`);
    if (hit) return hit;
  }
  return fetch(req);
}

/** Fonts and symbols never change under the same address: the kept copy first, the network otherwise. */
async function mapPart(req) {
  const cache = await caches.open(MAP_PARTS);
  const hit = await cache.match(req);
  if (hit) return hit;
  return keep(MAP_PARTS, req, await fetch(req));
}

/** The map's description changes now and then: the network if it answers promptly, else the kept copy. */
async function mapStyle(req) {
  try {
    return keep(MAP_PARTS, req, await fetchWithin(req, 4000));
  } catch (err) {
    const hit = await caches.match(req, { cacheName: MAP_PARTS });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === MAP_HOST) {
    if (url.pathname.endsWith('.pbf') && url.pathname.startsWith('/planet/')) event.respondWith(mapTile(req, url));
    else if (url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/sprites/')) event.respondWith(mapPart(req));
    else event.respondWith(mapStyle(req));
    return;
  }

  if (url.origin !== self.location.origin) return;
  // Ready-made path tiles are big and kept elsewhere (IndexedDB): don't store them twice.
  if (url.pathname.includes('/tiles/')) return;
  // Forecasts are kept where they are asked for, and go stale: not for the shelf.
  if (url.pathname.startsWith('/api/')) return;
  // Network first, so a new version is picked up straight away; cache as the offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => keep(SHELL, req, res))
      // A file is the same file whoever asked for it and however (a script tag and a plain request
      // differ in their headers, which some servers say the answer varies by): match on the address.
      .catch(() => caches.match(req, { cacheName: SHELL, ignoreVary: true }).then((hit) => hit || caches.match('./', { cacheName: SHELL, ignoreVary: true }))),
  );
});
