/**
 * Fetches walkable ways, waymarked routes and points of interest from
 * OpenStreetMap through the Overpass API, and caches them per map tile.
 */
import { haversine, tileBBox, tileKey, tilesForBBox, type BBox, type Tile } from './geo';
import { isRefreshment, type KV, type OsmRoute, type OsmWay, type Poi, type PoiKind, type Progress, type TileData } from './types';

export const TILE_ZOOM = 12;
const TILE_VERSION = 4;
const TILE_MAX_AGE_MS = 45 * 24 * 3600 * 1000;
/** Largest block of tiles requested from Overpass in one query (per side). */
const CHUNK = 3;

/** Public Overpass instances, tried in turn. */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const ROAD_CLASSES =
  'path|footway|bridleway|track|steps|pedestrian|cycleway|living_street|residential|unclassified|' +
  'tertiary|tertiary_link|secondary|secondary_link|primary|primary_link|trunk|trunk_link|road';

/** Tags worth keeping; everything else is dropped to keep the cache small. */
const KEEP_TAGS = new Set([
  'highway',
  'designation',
  'foot',
  'access',
  'surface',
  'sac_scale',
  'trail_visibility',
  'tracktype',
  'sidewalk',
  'sidewalk:left',
  'sidewalk:right',
  'sidewalk:both',
  'name',
  'ref',
  'prow_ref',
  'bridge',
  'tunnel',
  'ford',
  'service',
  'motorroad',
  'informal',
  'area',
]);

export function buildQuery(b: BBox): string {
  const box = `${b.south.toFixed(5)},${b.west.toFixed(5)},${b.north.toFixed(5)},${b.east.toFixed(5)}`;
  return `[out:json][timeout:50][maxsize:268435456][bbox:${box}];
(
  way[highway~"^(${ROAD_CLASSES})$"][footway!~"^(sidewalk|crossing)$"];
  way[highway=service][service!~"^(driveway|parking_aisle|drive-through|emergency_access)$"];
  way[highway=service][~"^(foot|designation)$"~"."];
)->.w;
.w out body geom qt;
rel[route~"^(hiking|foot)$"](bw.w)->.r;
foreach.r->.x(.x out tags; way(r.x)(${box}); out ids;);
(
  node[natural~"^(peak|saddle)$"][name];
  node[place~"^(city|town|village|hamlet|suburb|locality)$"][name];
  nwr[tourism~"^(viewpoint|attraction)$"][name];
  nwr[amenity~"^(pub|cafe|restaurant|biergarten|ice_cream|parking|toilets|drinking_water)$"];
  nwr[shop~"^(convenience|supermarket|bakery|farm|general|deli)$"][name];
  nwr[tourism=picnic_site];
  nwr[waterway=waterfall][name];
  nwr[historic~"^(castle|ruins|monument|archaeological_site|fort)$"][name];
  wr[natural~"^(water|wood)$"][name];
  nwr[railway~"^(station|halt)$"][name];
);
out tags bb qt;`;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  nodes?: number[];
  geometry?: ({ lat: number; lon: number } | null)[];
  lat?: number;
  lon?: number;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
}

export interface ParsedArea {
  ways: OsmWay[];
  routes: OsmRoute[];
  pois: Poi[];
}

function poiKind(t: Record<string, string>): PoiKind | null {
  if (t.natural === 'peak' || t.natural === 'saddle') return 'peak';
  if (t.place) return 'place';
  if (t.amenity === 'pub' || t.amenity === 'biergarten') return 'pub';
  if (t.amenity === 'cafe' || t.amenity === 'ice_cream') return 'cafe';
  if (t.amenity === 'restaurant') return 'restaurant';
  if (t.amenity === 'drinking_water') return 'tap';
  if (t.shop) return 'shop';
  if (t.tourism === 'picnic_site') return 'picnic';
  if (t.amenity === 'parking') return 'parking';
  if (t.amenity === 'toilets') return 'toilets';
  if (t.tourism === 'viewpoint') return 'viewpoint';
  if (t.waterway === 'waterfall') return 'waterfall';
  if (t.railway === 'station' || t.railway === 'halt') return 'station';
  if (t.historic) return 'historic';
  if (t.tourism === 'attraction') return 'attraction';
  if (t.natural === 'water') return 'water';
  if (t.natural === 'wood') return 'wood';
  return null;
}

/** Turn a raw Overpass response (in the order `buildQuery` emits it) into ways, routes and POIs. */
export function parseOverpass(json: { elements: OverpassElement[] }): ParsedArea {
  const ways: OsmWay[] = [];
  const routes: OsmRoute[] = [];
  const pois: Poi[] = [];
  let current: OsmRoute | null = null;
  for (const el of json.elements) {
    if (el.type === 'way' && el.geometry && el.nodes) {
      const tags: Record<string, string> = {};
      for (const k in el.tags) if (KEEP_TAGS.has(k)) tags[k] = el.tags[k];
      const nodes: number[] = [];
      const coords: number[] = [];
      for (let i = 0; i < el.nodes.length; i++) {
        const g = el.geometry[i];
        if (!g) continue;
        nodes.push(el.nodes[i]);
        coords.push(g.lat, g.lon);
      }
      if (nodes.length >= 2) ways.push({ id: el.id, nodes, coords, tags });
      continue;
    }
    const t = el.tags;
    if (el.type === 'relation' && t && t.type === 'route' && /^(hiking|foot)$/.test(t.route ?? '')) {
      current = null;
      const name = t.name ?? t.ref;
      if (name) {
        current = { id: el.id, name, ref: t.ref, network: t.network, ways: [] };
        routes.push(current);
      }
      continue;
    }
    if (el.type === 'way' && !t && !el.bounds) {
      current?.ways.push(el.id);
      continue;
    }
    if (!t) continue;
    current = null;
    const kind = poiKind(t);
    const b = el.bounds;
    const lat = el.lat ?? (b ? (b.minlat + b.maxlat) / 2 : undefined);
    const lon = el.lon ?? (b ? (b.minlon + b.maxlon) / 2 : undefined);
    if (!kind || lat == null || lon == null) continue;
    if (kind === 'parking' && (t.access === 'private' || t.access === 'customers' || t.access === 'no'))
      continue;
    const poi: Poi = { id: `${el.type[0]}${el.id}`, kind, lat, lon };
    if (t.name) poi.name = t.name;
    if (isRefreshment(kind) || kind === 'shop') {
      // Nameless ones can't be told apart on the ground, and private ones aren't for passers-by.
      if (!t.name || t.access === 'private' || t.access === 'no' || t.disused === 'yes') continue;
      const hours = t.opening_hours?.trim();
      if (hours && hours.length <= 160) poi.hours = hours;
      if (t.food === 'yes' || t.food === 'no') poi.food = t.food === 'yes';
      if (t.dog === 'yes' || t.dog === 'leashed' || t.dog === 'no') poi.dogs = t.dog !== 'no';
      if ((t.outdoor_seating && t.outdoor_seating !== 'no') || (t.beer_garden && t.beer_garden !== 'no')) poi.outdoor = true;
      const web = (t.website ?? t['contact:website'] ?? '').trim();
      if (/^https?:\/\/\S+$/.test(web) && web.length <= 120) poi.web = web;
    }
    if (kind === 'tap' && (t.access === 'private' || t.access === 'no' || t.drinking_water === 'no')) continue;
    if (kind === 'peak' && t.ele && isFinite(parseFloat(t.ele))) poi.ele = parseFloat(t.ele);
    if (kind === 'place') poi.place = t.place;
    if (kind === 'water' || kind === 'wood') {
      // Lakes and woods are areas: keep their extent, and skip ponds and copses.
      if (!b) continue;
      const diag = haversine(b.minlat, b.minlon, b.maxlat, b.maxlon);
      if (diag < (kind === 'water' ? 250 : 350)) continue;
      const r = (x: number) => Math.round(x * 1e5) / 1e5;
      poi.box = [r(b.minlat), r(b.minlon), r(b.maxlat), r(b.maxlon)];
    }
    pois.push(poi);
  }
  return { ways, routes: routes.filter((r) => r.ways.length > 0), pois };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run one Overpass query, rotating through mirrors and backing off when they are busy. */
export async function overpass(
  query: string,
  fetchFn: FetchLike = fetch,
  endpoints: string[] = OVERPASS_ENDPOINTS,
  onBusy?: () => void,
): Promise<{ elements: OverpassElement[] }> {
  let lastError: unknown = new Error('No Overpass endpoint available');
  // Servers that fail outright (unreachable, blocked) are dropped for this query.
  let live = [...endpoints];
  const deadline = Date.now() + 150_000;
  for (let round = 0; live.length && Date.now() < deadline; round++) {
    for (const url of [...live]) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 75_000);
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          body: 'data=' + encodeURIComponent(query),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          signal: ctl.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { elements: OverpassElement[]; remark?: string };
          if (json.remark && /runtime error/i.test(json.remark)) throw new Error(json.remark);
          return json;
        }
        lastError = new Error(`Overpass ${res.status} from ${new URL(url).host}`);
        // 429 = our turn hasn't come, 504 = server full: both worth retrying. Others aren't.
        if (res.status !== 429 && res.status !== 504 && res.status !== 503) live = live.filter((u) => u !== url);
      } catch (e) {
        lastError = e;
        if (round >= 1) live = live.filter((u) => u !== url);
      } finally {
        clearTimeout(timer);
      }
    }
    if (!live.length) break;
    onBusy?.();
    await sleep(Math.min(20_000, 5000 * (round + 1)));
  }
  throw new Error(
    'Could not download path data from OpenStreetMap (the map servers are busy). Please try again in a minute.',
    { cause: lastError },
  );
}

function wayBBox(w: OsmWay): BBox {
  let south = 90,
    north = -90,
    west = 180,
    east = -180;
  for (let i = 0; i < w.coords.length; i += 2) {
    const lat = w.coords[i];
    const lon = w.coords[i + 1];
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lon < west) west = lon;
    if (lon > east) east = lon;
  }
  return { south, west, north, east };
}

const overlaps = (a: BBox, b: BBox) =>
  a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;

/** Split one fetched area into per-tile records. Ways go in every tile they touch. */
export function splitIntoTiles(area: ParsedArea, tiles: Tile[], now: number): TileData[] {
  const boxes = area.ways.map(wayBBox);
  return tiles.map((tile) => {
    const tb = tileBBox(tile);
    const ways = area.ways.filter((_, i) => overlaps(boxes[i], tb));
    const ids = new Set(ways.map((w) => w.id));
    const routes = area.routes
      .map((r) => ({ ...r, ways: r.ways.filter((id) => ids.has(id)) }))
      .filter((r) => r.ways.length > 0);
    const pois = area.pois.filter((p) =>
      p.box
        ? overlaps({ south: p.box[0], west: p.box[1], north: p.box[2], east: p.box[3] }, tb)
        : p.lat >= tb.south && p.lat < tb.north && p.lon >= tb.west && p.lon < tb.east,
    );
    return { key: tileKey(tile), version: TILE_VERSION, fetchedAt: now, ways, routes, pois };
  });
}

/** Loads map tiles of path data, from cache where possible. */
export class TileStore {
  private mem = new Map<string, TileData>();
  private inflight = new Map<string, Promise<void>>();
  /** Called when the map servers ask us to wait; lets the UI explain the delay. */
  onBusy?: () => void;

  constructor(
    private kv: KV,
    private fetchFn: FetchLike = fetch,
    private endpoints: string[] = OVERPASS_ENDPOINTS,
  ) {}

  /** Tiles already in memory (no network). */
  loaded(): TileData[] {
    return [...this.mem.values()];
  }

  private async fromCache(key: string): Promise<TileData | undefined> {
    const hit = this.mem.get(key);
    if (hit) return hit;
    let t: TileData | undefined;
    try {
      t = await this.kv.get<TileData>('tile:' + key);
    } catch {
      t = undefined;
    }
    if (t && t.version === TILE_VERSION) {
      this.mem.set(key, t);
      return t;
    }
    return undefined;
  }

  /** Make sure every tile touching `bbox` is loaded; returns them. */
  async ensure(bbox: BBox, progress?: Progress): Promise<TileData[]> {
    const tiles = tilesForBBox(bbox, TILE_ZOOM);
    const cached = await Promise.all(tiles.map((t) => this.fromCache(tileKey(t))));
    const now = Date.now();
    const missing = tiles.filter((_, i) => !cached[i]);
    const stale = tiles.filter((_, i) => cached[i] && now - cached[i]!.fetchedAt > TILE_MAX_AGE_MS);

    if (missing.length) {
      progress?.('Downloading paths and trails…');
      const prevBusy = this.onBusy;
      this.onBusy = () => progress?.('The map server is busy — still trying…');
      try {
        await this.fetchTiles(missing, progress);
      } finally {
        this.onBusy = prevBusy;
      }
    }
    // Refresh old tiles in the background; a failure just keeps the old copy.
    if (stale.length) void this.fetchTiles(stale).catch(() => undefined);

    return tiles.map((t) => this.mem.get(tileKey(t))!).filter(Boolean);
  }

  private async fetchTiles(tiles: Tile[], progress?: Progress): Promise<void> {
    // Group into CHUNK×CHUNK blocks so each query stays a reasonable size.
    const groups = new Map<string, Tile[]>();
    for (const t of tiles) {
      const g = `${Math.floor(t.x / CHUNK)}/${Math.floor(t.y / CHUNK)}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(t);
    }
    let done = 0;
    const list = [...groups.values()];
    const runGroup = async (group: Tile[]) => {
      const need = group.filter((t) => !this.inflight.has(tileKey(t)));
      const waitFor = group.map((t) => this.inflight.get(tileKey(t))).filter(Boolean);
      if (need.length) {
        const p = this.fetchBlock(need);
        for (const t of need) this.inflight.set(tileKey(t), p);
        try {
          await p;
        } finally {
          for (const t of need) this.inflight.delete(tileKey(t));
        }
      }
      await Promise.all(waitFor);
      done++;
      if (list.length > 1) progress?.(`Downloading paths and trails… (${done}/${list.length})`);
    };
    // Two queries at a time is the most the public servers allow per client.
    const queue = [...list];
    const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
      for (let g = queue.shift(); g; g = queue.shift()) await runGroup(g);
    });
    await Promise.all(workers);
  }

  private async fetchBlock(tiles: Tile[]): Promise<void> {
    const xs = tiles.map((t) => t.x);
    const ys = tiles.map((t) => t.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const nw = tileBBox({ z: TILE_ZOOM, x: x0, y: y0 });
    const se = tileBBox({ z: TILE_ZOOM, x: x1, y: y1 });
    const bbox: BBox = { north: nw.north, west: nw.west, south: se.south, east: se.east };
    const json = await overpass(buildQuery(bbox), this.fetchFn, this.endpoints, this.onBusy);
    const all: Tile[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) all.push({ z: TILE_ZOOM, x, y });
    for (const td of splitIntoTiles(parseOverpass(json), all, Date.now())) {
      this.mem.set(td.key, td);
      try {
        await this.kv.set('tile:' + td.key, td);
      } catch {
        /* cache full or unavailable: keep going with the in-memory copy */
      }
    }
  }
}
