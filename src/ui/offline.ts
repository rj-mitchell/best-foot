/**
 * Keeps the background map around a saved walk on the device, so the walk can
 * be followed with no reception.
 *
 * Map tiles are fetched here and put in a browser cache; the service worker
 * (public/sw.js) serves them from there. Only the default map is kept: the
 * other base maps' providers don't allow their tiles to be downloaded in bulk.
 */
import { fastDist } from '../engine/geo';
import { lonToTileX, latToTileY } from '../engine/geo';

/** Must match MAP_CACHE in public/sw.js. */
const CACHE = 'trails-maps-v1';
const HOST = 'https://tiles.openfreemap.org';
export const MAP_STYLE = `${HOST}/styles/liberty`;
/** Where a kept tile is filed, whichever dated copy of the map it came from. Must match sw.js. */
const keyOf = (z: number, x: number, y: number) => `${HOST}/planet/kept/${z}/${x}/${y}.pbf`;

/** Deepest tiles the map has; closer views are drawn from these. */
/** The most map squares fetched for one route (they are listed from the widest view inwards, so the detail of a very long route's far end is what goes). */
const MAX_TILES = 3000;
const MAX_ZOOM = 14;
const MIN_ZOOM = 5;
/** How far (m) either side of the walk the detailed map is kept. */
const MARGIN = 1100;

export const canKeepMaps = (): boolean => typeof caches !== 'undefined' && typeof fetch !== 'undefined';

/** The map tiles covering a walk and a margin around it, at every zoom, as cache keys → [z, x, y]. */
export function tilesFor(coords: number[]): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  if (coords.length < 2) return out;
  // Points along the line, close enough together that no tile in between is missed.
  const pts: number[] = [coords[0], coords[1]];
  for (let i = 2; i + 1 < coords.length; i += 2) {
    const d = fastDist(pts[pts.length - 2], pts[pts.length - 1], coords[i], coords[i + 1]);
    if (d > 150 || i + 2 >= coords.length) pts.push(coords[i], coords[i + 1]);
  }
  for (let z = MIN_ZOOM; z <= MAX_ZOOM; z++) {
    // Wider margins further out, so there is context when zoomed out.
    const m = MARGIN * 2 ** Math.min(4, MAX_ZOOM - z);
    for (let i = 0; i < pts.length; i += 2) {
      const dLat = m / 111000;
      const dLon = m / (111000 * Math.cos((pts[i] * Math.PI) / 180));
      const x0 = lonToTileX(pts[i + 1] - dLon, z);
      const x1 = lonToTileX(pts[i + 1] + dLon, z);
      const y0 = latToTileY(pts[i] + dLat, z);
      const y1 = latToTileY(pts[i] - dLat, z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.set(keyOf(z, x, y), [z, x, y]);
    }
  }
  return out;
}

async function json(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * The map's own description: where its tiles are today, and the fonts and
 * symbols it draws with. Fetching these also puts them in the service worker's
 * cache, which is what makes the map start up without a connection.
 */
async function mapParts(): Promise<{ template: string; extras: string[] }> {
  const style = await json(MAP_STYLE);
  const src = Object.values(style.sources as Record<string, { type: string; url?: string; tiles?: string[] }>).find((s) => s.type === 'vector');
  if (!src) throw new Error('no vector source');
  const template = src.tiles?.[0] ?? (await json(src.url!)).tiles[0];
  const extras: string[] = [];
  const sprite = typeof style.sprite === 'string' ? style.sprite : style.sprite?.[0]?.url;
  if (sprite) for (const suffix of ['.json', '.png', '@2x.json', '@2x.png']) extras.push(sprite + suffix);
  const fonts = new Set<string>();
  for (const layer of style.layers as { layout?: Record<string, unknown> }[]) {
    const f = layer.layout?.['text-font'];
    if (Array.isArray(f) && f.every((x) => typeof x === 'string')) fonts.add((f as string[]).join(','));
  }
  if (style.glyphs)
    for (const stack of fonts)
      for (const range of ['0-255', '256-511', '8192-8447'])
        extras.push((style.glyphs as string).replace('{fontstack}', encodeURIComponent(stack)).replace('{range}', range));
  return { template, extras };
}

export interface KeptMap {
  /** Tiles now on the device for this walk, and how many it needs. */
  have: number;
  want: number;
}

/**
 * Download the map around a walk. Safe to call again: tiles already kept are
 * skipped. Throws only if nothing could be reached at all.
 */
export async function keepMap(coords: number[], progress?: (done: number, total: number) => void): Promise<KeptMap> {
  const tiles = tilesFor(coords);
  const cache = await caches.open(CACHE);
  const todo: [string, [number, number, number]][] = [];
  for (const entry of tiles) if (!(await cache.match(entry[0]))) todo.push(entry);
  let have = tiles.size - todo.length;
  if (!todo.length) return { have, want: tiles.size };

  const { template, extras } = await mapParts();
  // Fonts and symbols: fetched for the service worker to keep; a miss only costs some labels.
  void Promise.all(extras.map((u) => fetch(u).catch(() => undefined)));

  let next = 0;
  let done = have;
  const work = async () => {
    while (next < todo.length) {
      const [key, [z, x, y]] = todo[next++];
      try {
        const res = await fetch(template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
        if (res.ok) {
          await cache.put(key, res);
          have++;
        } else if (res.status === 404 || res.status === 204) {
          // Open sea: there is no tile, and that is all there is to know.
          await cache.put(key, new Response(null, { status: 204 }));
          have++;
        }
      } catch {
        /* No connection for this one: it stays on the list for next time. */
      }
      progress?.(++done, tiles.size);
    }
  };
  // (Four at a time, and no more than a few thousand for one route: what the map's provider asks of offline downloads.)
  if (todo.length > MAX_TILES) todo.length = MAX_TILES;
  await Promise.all(Array.from({ length: 4 }, work));
  return { have, want: tiles.size };
}

/** How much of a walk's map is on the device. */
export async function mapKept(coords: number[]): Promise<KeptMap> {
  const tiles = tilesFor(coords);
  if (!canKeepMaps()) return { have: 0, want: tiles.size };
  const cache = await caches.open(CACHE);
  let have = 0;
  for (const key of tiles.keys()) if (await cache.match(key)) have++;
  return { have, want: tiles.size };
}

/** Free the map tiles that none of the walks still saved needs. */
export async function pruneMaps(keep: number[][]): Promise<void> {
  if (!canKeepMaps()) return;
  const wanted = new Set<string>();
  for (const coords of keep) for (const key of tilesFor(coords).keys()) wanted.add(key);
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
}
