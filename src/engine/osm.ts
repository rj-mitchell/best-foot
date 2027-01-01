/**
 * Fetches walkable ways, waymarked routes and points of interest from
 * OpenStreetMap through the Overpass API, and caches them per map tile.
 */
import { haversine, tileBBox, tileKey, tilesForBBox, type BBox, type Tile } from './geo';
import { markScenic, scenicClass, scenicName, type ScenicFeature } from './scenic';
import { isRefreshment, type KV, type OsmRoute, type OsmWay, type Poi, type PoiKind, type Progress, type TileData } from './types';

export const TILE_ZOOM = 12;
export const TILE_VERSION = 10;
const TILE_MAX_AGE_MS = 45 * 24 * 3600 * 1000;
/** Largest block of tiles requested from Overpass in one query (per side). */
const CHUNK = 3;

/**
 * Public Overpass instances, asked only when the app's own files of paths cannot be had. Whichever
 * answered last is asked first. (The main instance, overpass-api.de, is not here: its keepers ask
 * that apps for the general public do not lean on it.)
 */
export const OVERPASS_ENDPOINTS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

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
  'maxspeed',
  'name',
  'ref',
  'prow_ref',
  'bridge',
  'tunnel',
  'ford',
  'service',
  'lit',
  'tidal',
  'motorroad',
  'informal',
  'area',
]);

/** Old things worth a look, large and small (`historic=*` values). */
const HISTORIC =
  'castle|ruins|fort|abbey|monastery|palace|archaeological_site|monument|battlefield|manor|tower|city_gate|' +
  'memorial|wayside_cross|wayside_shrine|tomb|church|chapel|mine|mine_shaft|adit|lime_kiln|kiln|bridge|aqueduct|' +
  'folly|stone|standing_stone|stone_circle|well|stocks|pillory|pound|locomotive|ship|wreck|aircraft|cannon|' +
  'industrial|windmill|watermill|lighthouse|cross|high_cross';
const LANDMARK = 'lighthouse|windmill|watermill|obelisk|cairn|survey_point';
// (Not natural=stone: around climbing crags every boulder has a name.)
const NATURAL_FEATURE = 'cave_entrance|arch|spring|cape|beach';
/** Churches, gardens and artworks are everywhere: keep the ones somebody has recorded something about. */
const NOTED = 'wikidata|wikipedia|heritage|listed_status|HE_ref|start_date|historic';

const GRIM_LANDUSE = 'industrial|landfill|quarry|railway|construction|brownfield|depot';

export function buildQuery(b: BBox): string {
  const box = `${b.south.toFixed(5)},${b.west.toFixed(5)},${b.north.toFixed(5)},${b.east.toFixed(5)}`;
  // A motorway is heard from further off than anything else is seen: look for those a little beyond the edge.
  const far = `${(b.south - 0.003).toFixed(5)},${(b.west - 0.0054).toFixed(5)},${(b.north + 0.003).toFixed(5)},${(b.east + 0.0054).toFixed(5)}`;
  // (A box set for the whole query would clip them, so each statement is given its own below.)
  const q = `[out:json][timeout:50][maxsize:268435456];
(
  way[highway~"^(${ROAD_CLASSES})$"][footway!~"^(sidewalk|crossing)$"];
  way[highway=service][service!~"^(driveway|parking_aisle|drive-through|emergency_access)$"];
  way[highway=service][~"^(foot|designation)$"~"."];
)->.w;
.w out body geom qt;
node(w.w)[barrier~"^(stile|kissing_gate)$"];
out tags qt;
rel[route~"^(hiking|foot)$"](bw.w)->.r;
foreach.r->.x(.x out tags; way(r.x)(${box}); out ids;);
(
  node[natural~"^(peak|saddle)$"][name];
  node[place~"^(city|town|village|hamlet|suburb|locality)$"][name];
  nwr[tourism~"^(viewpoint|attraction|museum)$"][name];
  nwr[amenity~"^(pub|cafe|restaurant|biergarten|ice_cream|parking|toilets|drinking_water)$"];
  nwr[shop~"^(convenience|supermarket|bakery|farm|general|deli)$"][name];
  nwr[tourism=picnic_site];
  nwr[waterway=waterfall][name];
  nwr[historic~"^(${HISTORIC})$"][name];
  nwr[man_made~"^(${LANDMARK})$"][name];
  nwr[natural~"^(${NATURAL_FEATURE})$"][name];
  way[natural=cliff][name];
  nwr[amenity=place_of_worship][name][~"^(${NOTED})$"~"."];
  nwr[leisure=garden][name][~"^(${NOTED})$"~"."];
  nwr[tourism=artwork][name][~"^(${NOTED})$"~"."];
  wr[natural~"^(water|wood)$"][name];
  nwr[railway~"^(station|halt)$"][name];
);
out tags bb qt;
/* Scenery, with its shape. Anything too small across to count (see MIN_SPAN in scenic.ts) is left on the server: a shape that is d metres corner to corner is at least 2d metres round. */
(
  way[waterway~"^(river|canal)$"];
  way[waterway=stream][name];
  way[natural=coastline];
  way[natural=beach](if: length() > 120);
  way[natural=water](if: length() > 240);
  way[natural~"^(wood|heath|fell|moor|grassland|bare_rock|scree)$"](if: length() > 360);
  way[landuse=forest](if: length() > 360);
  way[leisure~"^(nature_reserve|park)$"](if: length() > 360);
  way[landuse~"^(${GRIM_LANDUSE})$"](if: length() > 100);
  way[amenity=parking](if: length() > 100);
  way[man_made~"^(wastewater_plant|works)$"];
  way[power~"^(plant|substation)$"](if: length() > 100);
  way[highway~"^(motorway|motorway_link)$"](${far});
  way[wetland=tidalflat](if: length() > 160);
  way[tidal=yes][natural~"^(mud|sand|shoal|wetland)$"](if: length() > 160);
  way[military~"^(danger_area|range)$"];
);
out tags geom qt;
(
  rel[natural~"^(water|wood|heath|fell|moor|grassland|bare_rock|scree|beach)$"];
  rel[landuse~"^(forest|${GRIM_LANDUSE})$"];
  rel[leisure~"^(nature_reserve|park)$"];
  rel[wetland=tidalflat];
  rel[tidal=yes][natural~"^(mud|sand|shoal|wetland)$"];
  rel[military~"^(danger_area|range)$"];
);
out geom qt;`;
  return q.replace(/^(  (?:way|node|nwr|wr|rel)\[.*?)(\(\d[^()]*\))?;$/gm, (_, statement, own) => `${statement}${own ?? `(${box})`};`);
}

/*
 * The same selection as `buildQuery`, as plain tests on an object's tags. Used
 * to build tiles from a country extract (scripts/build-tiles.ts), so that
 * ready-made tiles hold exactly what a query would have returned. Change one
 * and change the other. (Scenery has its own test: scenicClass in scenic.ts.)
 */
const ROAD_RE = new RegExp(`^(${ROAD_CLASSES})$`);
const HISTORIC_RE = new RegExp(`^(${HISTORIC})$`);
const LANDMARK_RE = new RegExp(`^(${LANDMARK})$`);
const NATURAL_FEATURE_RE = new RegExp(`^(${NATURAL_FEATURE})$`);
const NOTED_KEYS = NOTED.split('|');

/** Would `buildQuery` fetch a way with these tags as something to walk on? */
export function isWalkWay(t: Record<string, string>): boolean {
  if (!t.highway) return false;
  if (ROAD_RE.test(t.highway) && !/^(sidewalk|crossing)$/.test(t.footway ?? '')) return true;
  if (t.highway !== 'service') return false;
  if (!/^(driveway|parking_aisle|drive-through|emergency_access)$/.test(t.service ?? '')) return true;
  return !!(t.foot || t.designation);
}

/** Would `buildQuery` fetch an object of this type with these tags as a place? */
export function isPlace(type: 'node' | 'way' | 'relation', t: Record<string, string>): boolean {
  const named = !!t.name;
  if (type === 'node') {
    if (named && /^(peak|saddle)$/.test(t.natural ?? '')) return true;
    if (named && /^(city|town|village|hamlet|suburb|locality)$/.test(t.place ?? '')) return true;
  } else if (named && /^(water|wood)$/.test(t.natural ?? '')) return true;
  if (named && /^(viewpoint|attraction|museum)$/.test(t.tourism ?? '')) return true;
  if (/^(pub|cafe|restaurant|biergarten|ice_cream|parking|toilets|drinking_water)$/.test(t.amenity ?? '')) return true;
  if (named && /^(convenience|supermarket|bakery|farm|general|deli)$/.test(t.shop ?? '')) return true;
  if (t.tourism === 'picnic_site') return true;
  if (named && t.waterway === 'waterfall') return true;
  if (named && HISTORIC_RE.test(t.historic ?? '')) return true;
  if (named && LANDMARK_RE.test(t.man_made ?? '')) return true;
  if (named && NATURAL_FEATURE_RE.test(t.natural ?? '')) return true;
  if (named && type === 'way' && t.natural === 'cliff') return true;
  if (named && (t.amenity === 'place_of_worship' || t.leisure === 'garden' || t.tourism === 'artwork') && NOTED_KEYS.some((k) => t[k]))
    return true;
  if (named && /^(station|halt)$/.test(t.railway ?? '')) return true;
  return false;
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  nodes?: number[];
  geometry?: ({ lat: number; lon: number } | null)[];
  lat?: number;
  lon?: number;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  members?: { type: string; ref?: number; role?: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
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
  if (t.amenity === 'place_of_worship' || t.historic === 'church' || t.historic === 'chapel') return 'church';
  if (t.historic && HISTORIC_RE.test(t.historic)) return 'historic';
  if (t.man_made === 'cairn' || t.man_made === 'survey_point') return 'feature';
  if (t.man_made && LANDMARK_RE.test(t.man_made)) return 'historic';
  if (t.natural === 'beach') return 'beach';
  if (t.natural === 'cliff' || (t.natural && t.natural !== 'beach' && NATURAL_FEATURE_RE.test(t.natural))) return 'feature';
  if (t.tourism === 'attraction' || t.tourism === 'museum' || t.tourism === 'artwork' || t.leisure === 'garden') return 'attraction';
  if (t.natural === 'water') return 'water';
  if (t.natural === 'wood') return 'wood';
  return null;
}

/** What exactly a landmark is, for describing it ("stone_circle", "lighthouse", "garden"). */
function poiSub(kind: PoiKind, t: Record<string, string>): string | undefined {
  switch (kind) {
    case 'historic':
      if (t.historic === 'archaeological_site') return t.site_type ?? t.archaeological_site ?? 'archaeological_site';
      if (t.historic === 'ruins' && t.ruins && t.ruins !== 'yes') return `ruined_${t.ruins}`;
      return t.historic && HISTORIC_RE.test(t.historic) ? t.historic : t.man_made;
    case 'church':
      return t.historic === 'chapel' || t.building === 'chapel' ? 'chapel' : t.building === 'cathedral' ? 'cathedral' : undefined;
    case 'feature':
      return t.natural === 'cliff' ? 'cliff' : (t.natural ?? t.man_made);
    case 'attraction':
      return t.tourism === 'museum' ? 'museum' : t.leisure === 'garden' ? 'garden' : t.tourism === 'artwork' ? (t.artwork_type ?? 'artwork') : undefined;
    case 'water':
      return t.water;
    default:
      return undefined;
  }
}

/**
 * Tags kept with a place so the app can say something about it: what it is,
 * how old, how high, what a pub serves, and where to read more.
 */
export const INFO_TAGS = [
  'wikipedia',
  'wikidata',
  'description',
  'inscription',
  'start_date',
  'height',
  'heritage',
  'listed_status',
  'historic:civilization',
  'historic:period',
  'castle_type',
  'fortification_type',
  'memorial',
  'denomination',
  'operator',
  'fee',
  'cuisine',
  'real_ale',
  'real_cider',
  'brewery',
  'microbrewery',
  'diet:vegetarian',
  'diet:vegan',
  'diet:gluten_free',
  'takeaway',
  'breakfast',
  'wheelchair',
  'phone',
  'artist_name',
  'material',
];

function poiInfo(t: Record<string, string>): Record<string, string> | undefined {
  let out: Record<string, string> | undefined;
  for (const k of INFO_TAGS) {
    const v = (t[k] ?? (k === 'phone' ? t['contact:phone'] : undefined))?.trim();
    if (!v || v === 'no' && k !== 'fee') continue;
    const max = k === 'description' || k === 'inscription' ? 400 : 120;
    (out ??= {})[k] = v.length > max ? `${v.slice(0, max - 1)}…` : v;
  }
  return out;
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5;

/**
 * Note on each way where it is crossed by a stile or a kissing gate, given the map's ids for
 * those. They matter to anyone running, or walking with a dog that has to be lifted over.
 */
export function markBarriers(ways: OsmWay[], stiles: ReadonlySet<number>, gates: ReadonlySet<number>): void {
  if (!stiles.size && !gates.size) return;
  for (const w of ways) {
    let s: number[] | undefined;
    let k: number[] | undefined;
    for (let i = 0; i < w.nodes.length; i++) {
      if (stiles.has(w.nodes[i])) (s ??= []).push(i);
      else if (gates.has(w.nodes[i])) (k ??= []).push(i);
    }
    if (s) w.stiles = s;
    if (k) w.gates = k;
  }
}

/** Turn a raw Overpass response (in the order `buildQuery` emits it) into ways, routes and POIs. */
export function parseOverpass(json: { elements: OverpassElement[] }): ParsedArea {
  const ways: OsmWay[] = [];
  const routes: OsmRoute[] = [];
  const pois: Poi[] = [];
  const scenery: ScenicFeature[] = [];
  const stiles = new Set<number>();
  const gates = new Set<number>();
  const flat = (g: ({ lat: number; lon: number } | null)[] | undefined): number[] => {
    const line: number[] = [];
    if (g) for (const p of g) if (p) line.push(p.lat, p.lon);
    return line;
  };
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
      // A dual carriageway is a path of sorts and a blight on the paths beside it.
      const sc = el.tags && scenicClass(el.tags);
      if (sc && coords.length >= 4) scenery.push({ ...sc, lines: [coords] });
      continue;
    }
    const t = el.tags;
    if (el.type === 'node' && t && (t.barrier === 'stile' || t.barrier === 'kissing_gate')) {
      (t.barrier === 'stile' ? stiles : gates).add(el.id);
      // Sent without a position, as a mark on the paths above and nothing more.
      if (el.lat == null) continue;
    }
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
    // Scenery arrives with its shape (and, unlike paths, without node ids).
    if ((el.type === 'way' && el.geometry) || (el.type === 'relation' && el.members)) {
      const sc = scenicClass(t);
      if (!sc) continue;
      const lines =
        el.type === 'way'
          ? [flat(el.geometry)]
          : el.members!.filter((m) => m.type === 'way').map((m) => flat(m.geometry));
      const name = scenicName(t);
      scenery.push({ ...sc, ...(name ? { name } : {}), lines: lines.filter((l) => l.length >= 4) });
      continue;
    }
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
    // Benches and plaques are memorials too, but nobody walks to see one.
    if (t.historic === 'memorial' && /^(bench|plaque|blue_plaque|stolperstein|ghost_bike|seat)$/.test(t.memorial ?? '')) continue;
    if ((kind === 'church' || kind === 'historic' || kind === 'attraction' || kind === 'feature') && (t.access === 'private' || t.access === 'no') && !t.wikidata && !t.wikipedia)
      continue;
    const sub = poiSub(kind, t);
    if (sub) poi.sub = sub;
    const info = poiInfo(t);
    if (info) poi.info = info;
    if (kind === 'peak' && t.ele && isFinite(parseFloat(t.ele))) poi.ele = parseFloat(t.ele);
    if (kind === 'place') poi.place = t.place;
    if (kind === 'water' || kind === 'wood') {
      // Lakes and woods are areas: keep their extent, and skip ponds and copses.
      if (!b) continue;
      const diag = haversine(b.minlat, b.minlon, b.maxlat, b.maxlon);
      if (diag < (kind === 'water' ? 250 : 350)) continue;
      poi.box = [r5(b.minlat), r5(b.minlon), r5(b.maxlat), r5(b.maxlon)];
    } else if (b && (kind === 'beach' || poi.sub === 'cliff') && haversine(b.minlat, b.minlon, b.maxlat, b.maxlon) > 250) {
      // Long beaches and edges are walked along rather than past.
      poi.box = [r5(b.minlat), r5(b.minlon), r5(b.maxlat), r5(b.maxlon)];
    }
    pois.push(poi);
  }
  markScenic(ways, scenery);
  markBarriers(ways, stiles, gates);
  return { ways, routes: routes.filter((r) => r.ways.length > 0), pois };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

type OverpassJson = { elements: OverpassElement[]; remark?: string };

/** A wait that can be called off, so no timer outlives the query that set it. */
function timer(ms: number): { done: Promise<void>; cancel: () => void } {
  let id: ReturnType<typeof setTimeout>;
  const done = new Promise<void>((r) => (id = setTimeout(r, Math.max(0, ms))));
  return { done, cancel: () => clearTimeout(id) };
}

/** How one server has been behaving lately. */
interface Server {
  url: string;
  /** Not asked again before this time. */
  restUntil: number;
  /** Refusals or failures in a row. */
  strikes: number;
  lastOk: number;
}

type Outcome = { server: Server; json?: OverpassJson; error?: unknown };

/** Total time one query may take, across all servers. */
const QUERY_DEADLINE_MS = 150_000;
/** Longest one server gets to answer. */
const REQUEST_TIMEOUT_MS = 75_000;
/** A second server is asked as well when the first has been silent this long. */
const HEDGE_MS = 9_000;
/** A server that rejects the query outright is left alone this long. */
const REJECTED_MS = 5 * 60_000;
/** A server that could not be reached twice running is left alone this long. */
const UNREACHABLE_MS = 45_000;

/**
 * Runs Overpass queries against several public servers. The servers are shared
 * and often full, so the client remembers which one answered last, moves on at
 * once when one says it is busy, and asks a second when the first is slow.
 */
export class OverpassClient {
  private servers: Server[];
  /** Called when every server is busy and the query has to wait. */
  onBusy?: () => void;

  private fetchFn: FetchLike;

  constructor(fetchFn: FetchLike = fetch, endpoints: string[] = OVERPASS_ENDPOINTS) {
    // Wrapped because a browser's own fetch refuses to be called as a method of another object.
    this.fetchFn = (url, init) => fetchFn(url, init);
    this.servers = endpoints.map((url) => ({ url, restUntil: 0, strikes: 0, lastOk: 0 }));
  }

  private async ask(server: Server, query: string, signal: AbortSignal): Promise<Outcome> {
    /** Rest the server: a little longer each time it lets us down in a row, unless told how long. */
    const fail = (error: unknown, restMs = 0): Outcome => {
      server.strikes++;
      server.restUntil = Date.now() + (restMs || Math.min(20_000, 3000 * server.strikes));
      return { server, error };
    };
    const host = new URL(server.url).host;
    const limit = timer(REQUEST_TIMEOUT_MS);
    let timedOut = false;
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    signal.addEventListener('abort', stop);
    void limit.done.then(() => {
      timedOut = true;
      ctl.abort();
    });
    try {
      const res = await this.fetchFn(server.url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: ctl.signal,
      });
      if (!res.ok) {
        // 429 = our turn hasn't come, 503/504 = server full: worth another go shortly. Others aren't.
        const busy = res.status === 429 || res.status === 503 || res.status === 504;
        return fail(new Error(`Overpass ${res.status} from ${host}`), busy ? 0 : REJECTED_MS);
      }
      const json = (await res.json()) as OverpassJson;
      if (json.remark && /runtime error/i.test(json.remark)) return fail(new Error(json.remark));
      server.strikes = 0;
      server.lastOk = Date.now();
      return { server, json };
    } catch (error) {
      // Called off because another server answered first: nothing to hold against this one.
      if (signal.aborted) return { server, error };
      // No answer at all. It may be the server or a patch of poor signal, so the rest stays short.
      return fail(timedOut ? new Error(`Overpass timed out at ${host}`) : error, server.strikes >= 1 ? UNREACHABLE_MS : 0);
    } finally {
      limit.cancel();
      signal.removeEventListener('abort', stop);
    }
  }

  async query(query: string): Promise<OverpassJson> {
    const deadline = Date.now() + QUERY_DEADLINE_MS;
    let lastError: unknown = new Error('No Overpass endpoint available');
    const running = new Map<Server, { ctl: AbortController; done: Promise<Outcome> }>();
    let hedgeAt = 0;
    try {
      for (;;) {
        const now = Date.now();
        if (now >= deadline) break;
        const waiting = this.servers.filter((s) => !running.has(s));
        const ready = waiting.filter((s) => s.restUntil <= now).sort((a, b) => b.lastOk - a.lastOk);
        if (ready.length && (running.size === 0 || (running.size < 2 && now >= hedgeAt))) {
          const ctl = new AbortController();
          running.set(ready[0], { ctl, done: this.ask(ready[0], query, ctl.signal) });
          hedgeAt = now + HEDGE_MS;
          continue;
        }
        const nextReady = waiting.length ? Math.min(...waiting.map((s) => s.restUntil)) : Infinity;
        if (running.size === 0) {
          // Every server is resting. Give up if none comes back in time.
          if (nextReady >= deadline) break;
          this.onBusy?.();
          await timer(Math.max(250, nextReady - now)).done;
          continue;
        }
        // Wait for an answer, or for the moment another server may be asked too.
        const wake = running.size < 2 && nextReady < deadline ? timer(Math.max(hedgeAt, nextReady) - now) : null;
        const first = await Promise.race<Outcome | null>([
          ...[...running.values()].map((r) => r.done),
          ...(wake ? [wake.done.then(() => null)] : []),
        ]);
        wake?.cancel();
        if (!first) continue;
        running.delete(first.server);
        if (first.json) return first.json;
        lastError = first.error;
      }
    } finally {
      for (const r of running.values()) r.ctl.abort();
    }
    throw new Error(
      'Could not download path data from OpenStreetMap (the map servers are busy). Please try again in a minute.',
      { cause: lastError },
    );
  }
}

/** Run one Overpass query against the public servers. */
export function overpass(
  query: string,
  fetchFn: FetchLike = fetch,
  endpoints: string[] = OVERPASS_ENDPOINTS,
  onBusy?: () => void,
): Promise<{ elements: OverpassElement[] }> {
  const client = new OverpassClient(fetchFn, endpoints);
  client.onBusy = onBusy;
  return client.query(query);
}

/**
 * Split the tiles to download into blocks of at most `max` tiles a side, as few
 * and as evenly sized as possible, so a search needs the fewest queries.
 */
export function blocksOf(tiles: Tile[], max = CHUNK): Tile[][] {
  if (!tiles.length) return [];
  const x0 = Math.min(...tiles.map((t) => t.x));
  const y0 = Math.min(...tiles.map((t) => t.y));
  const w = Math.max(...tiles.map((t) => t.x)) - x0 + 1;
  const h = Math.max(...tiles.map((t) => t.y)) - y0 + 1;
  const bw = Math.ceil(w / Math.ceil(w / max));
  const bh = Math.ceil(h / Math.ceil(h / max));
  const groups = new Map<string, Tile[]>();
  for (const t of tiles) {
    const g = `${Math.floor((t.x - x0) / bw)}/${Math.floor((t.y - y0) / bh)}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(t);
  }
  return [...groups.values()];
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

/** What a set of ready-made tiles says about itself (written by scripts/build-tiles.ts). */
interface ReadyManifest {
  version: number;
  zoom: number;
  /** When the set was built, ms since 1970. */
  built: number;
  /** Tile x → the y of every tile that has anything in it. */
  tiles: Record<string, number[]>;
}

/** Coordinates in a ready-made tile file are whole numbers of this many to the degree (about 11 cm). */
const PACK = 1e5;

/** A way as a ready-made tile file holds it: see packTile. */
interface PackedWay extends Omit<OsmWay, 'nodes' | 'coords'> {
  /** Position in the way, node id, position, node id… for the nodes that can join it to another way. */
  n: number[];
  /** Latitude and longitude of the first point, then the step to each next point, all in units of 1/PACK degree. */
  c: number[];
}
type PackedTile = Omit<TileData, 'fetchedAt' | 'ways'> & { ways: PackedWay[] };

/** How many ways use each node, an end counting twice: a node used twice or more can be a junction. */
export function nodeUses(ways: OsmWay[]): Map<number, number> {
  const uses = new Map<number, number>();
  for (const w of ways) {
    const n = w.nodes;
    for (let i = 0; i < n.length; i++) uses.set(n[i], (uses.get(n[i]) ?? 0) + (i === 0 || i === n.length - 1 ? 2 : 1));
  }
  return uses;
}

/**
 * A tile made small for its file. Most of a tile is the ids and positions of points along paths,
 * and most of those points join nothing: so an id is kept only for a node that `uses` says can be
 * a junction (the rest read back as 0, which is no node), and positions are written as steps from
 * one point to the next in whole numbers. Roughly halves the download.
 */
export function packTile(td: Omit<TileData, 'fetchedAt'>, uses: Map<number, number>): PackedTile {
  return {
    ...td,
    ways: td.ways.map(({ nodes, coords, ...rest }) => {
      const n: number[] = [];
      for (let i = 0; i < nodes.length; i++) if ((uses.get(nodes[i]) ?? 0) >= 2 || i === 0 || i === nodes.length - 1) n.push(i, nodes[i]);
      const c: number[] = new Array(coords.length);
      let lat = 0;
      let lon = 0;
      for (let i = 0; i < coords.length; i += 2) {
        const a = Math.round(coords[i] * PACK);
        const b = Math.round(coords[i + 1] * PACK);
        c[i] = a - lat;
        c[i + 1] = b - lon;
        lat = a;
        lon = b;
      }
      return { ...rest, n, c };
    }),
  };
}

/** A tile read back from its file (see packTile). */
export function unpackTile(p: PackedTile): Omit<TileData, 'fetchedAt'> {
  return {
    ...p,
    ways: p.ways.map(({ n, c, ...rest }) => {
      const coords: number[] = new Array(c.length);
      let lat = 0;
      let lon = 0;
      for (let i = 0; i < c.length; i += 2) {
        lat += c[i];
        lon += c[i + 1];
        coords[i] = lat / PACK;
        coords[i + 1] = lon / PACK;
      }
      const nodes: number[] = new Array(c.length / 2).fill(0);
      for (let i = 0; i < n.length; i += 2) nodes[n[i]] = n[i + 1];
      return { ...rest, nodes, coords };
    }),
  };
}

/** Read a tile file, which may or may not still be gzipped by the time the browser hands it over. */
async function readTileFile(res: Response): Promise<Omit<TileData, 'fetchedAt'>> {
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return unpackTile(JSON.parse(new TextDecoder().decode(buf)));
  const plain = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return unpackTile(await new Response(plain).json());
}

/**
 * Loads map tiles of path data, from cache where possible.
 *
 * Tiles come from one of two places. If the app's host carries a ready-made
 * set for the whole country (`readyUrl`), each tile is one small file: quick,
 * and nothing to queue for. Otherwise, or if that fails, the public Overpass
 * servers are asked to work the area out, which is much slower.
 */
export class TileStore {
  private mem = new Map<string, TileData>();
  private inflight = new Map<string, Promise<void>>();
  private client: OverpassClient;
  /** Queries allowed at once: two is the most the public servers give one client. */
  private slots = 2;
  private queue: (() => void)[] = [];
  /** Downloads in progress that someone is waiting to see the result of. */
  private watchers = new Set<Progress>();

  private fetchFn: FetchLike;
  private readyUrl?: string;
  private manifest: ReadyManifest | null = null;
  private manifestAsked?: Promise<ReadyManifest | null>;
  private manifestBusy = false;
  private manifestTriedAt = 0;

  constructor(
    private kv: KV,
    fetchFn: FetchLike = fetch,
    endpoints: string[] = OVERPASS_ENDPOINTS,
    /** Folder holding `manifest.json` and `12/<x>/<y>.json.gz`, if the host has ready-made tiles. */
    readyUrl?: string,
  ) {
    this.fetchFn = (url, init) => fetchFn(url, init);
    this.readyUrl = readyUrl?.replace(/\/+$/, '');
    this.client = new OverpassClient(fetchFn, endpoints);
    this.client.onBusy = () => {
      for (const tell of this.watchers) tell('The map servers are busy — still trying…');
    };
  }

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
  ensure(bbox: BBox, progress?: Progress): Promise<TileData[]> {
    return this.ensureTiles(tilesForBBox(bbox, TILE_ZOOM), progress);
  }

  /** The list of ready-made tiles, if the host has a set this version of the app can read. */
  private readyManifest(): Promise<ReadyManifest | null> {
    if (!this.readyUrl) return Promise.resolve(null);
    // Asked once and remembered. If there was none (offline, or no set on this host),
    // look again now and then rather than on every search.
    const recent = Date.now() - this.manifestTriedAt < 120_000;
    if (this.manifestAsked && (this.manifestBusy || this.manifest || recent)) return this.manifestAsked;
    this.manifestBusy = true;
    this.manifestAsked = (async () => {
      let found: ReadyManifest | null = null;
      try {
        const res = await this.fetchFn(`${this.readyUrl}/manifest.json`, { cache: 'no-cache' });
        const m = res.ok ? ((await res.json()) as ReadyManifest) : null;
        if (m && m.version === TILE_VERSION && m.zoom === TILE_ZOOM && m.tiles && m.built) found = m;
      } catch {
        // Not there, or not JSON: carry on without.
      }
      this.manifest = found;
      this.manifestTriedAt = Date.now();
      this.manifestBusy = false;
      return found;
    })();
    return this.manifestAsked;
  }

  /** Fetch tiles from the ready-made set. Returns the ones that could not be had that way. */
  private async fetchReady(tiles: Tile[], m: ReadyManifest): Promise<Tile[]> {
    const failed: Tile[] = [];
    const queue = [...tiles];
    const one = async (t: Tile) => {
      const key = tileKey(t);
      if (!m.tiles[t.x]?.includes(t.y)) {
        // Nothing to walk on here (open sea, mostly): known without asking.
        this.mem.set(key, { key, version: TILE_VERSION, fetchedAt: m.built, ways: [], routes: [], pois: [] });
        return;
      }
      const res = await this.fetchFn(`${this.readyUrl}/${TILE_ZOOM}/${t.x}/${t.y}.json.gz`);
      if (!res.ok) throw new Error(`Tile ${key}: ${res.status}`);
      const body = await readTileFile(res);
      if (body.key !== key || body.version !== TILE_VERSION) throw new Error(`Tile ${key} is not what was asked for`);
      const td: TileData = { ...body, fetchedAt: m.built };
      this.mem.set(key, td);
      void this.kv.set('tile:' + key, td).catch(() => undefined);
    };
    const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        const key = tileKey(t);
        const p = this.inflight.get(key) ?? one(t);
        this.inflight.set(key, p);
        try {
          await p;
        } catch {
          failed.push(t);
        } finally {
          if (this.inflight.get(key) === p) this.inflight.delete(key);
        }
      }
    });
    await Promise.all(workers);
    return failed.filter((t) => !this.mem.has(tileKey(t)));
  }

  /** Make sure the given tiles are loaded; returns them. */
  async ensureTiles(tiles: Tile[], progress?: Progress): Promise<TileData[]> {
    const cached = await Promise.all(tiles.map((t) => this.fromCache(tileKey(t))));
    let missing = tiles.filter((_, i) => !cached[i]);

    if (missing.length) {
      progress?.('Downloading paths and trails…');
      const m = await this.readyManifest();
      if (m) missing = await this.fetchReady(missing, m);
    }
    if (missing.length) {
      if (progress) this.watchers.add(progress);
      try {
        await this.fetchTiles(missing, progress);
      } finally {
        if (progress) this.watchers.delete(progress);
      }
    }
    // Bring old copies up to date in the background; a failure just keeps the old copy.
    void this.refresh(tiles.map((t, i) => (cached[i] ? { tile: t, fetchedAt: cached[i]!.fetchedAt } : null)));

    return tiles.map((t) => this.mem.get(tileKey(t))!).filter(Boolean);
  }

  private async refresh(have: ({ tile: Tile; fetchedAt: number } | null)[]): Promise<void> {
    try {
      const m = await this.readyManifest();
      if (m) {
        // Ready-made tiles are out of date when a newer set has been built.
        const old = have.filter((h) => h && h.fetchedAt < m.built).map((h) => h!.tile);
        if (old.length) await this.fetchReady(old, m);
        return;
      }
      const now = Date.now();
      const old = have.filter((h) => h && now - h.fetchedAt > TILE_MAX_AGE_MS).map((h) => h!.tile);
      if (old.length) await this.fetchTiles(old);
    } catch {
      // Still have the copy we started with.
    }
  }

  private async withSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.slots > 0) this.slots--;
    else await new Promise<void>((r) => this.queue.push(r));
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.slots++;
    }
  }

  private async fetchTiles(tiles: Tile[], progress?: Progress): Promise<void> {
    const blocks = blocksOf(tiles);
    let done = 0;
    const results = await Promise.allSettled(
      blocks.map(async (block) => {
        // Tiles another search is already downloading are waited for, not asked for twice.
        const need = block.filter((t) => !this.inflight.has(tileKey(t)));
        const others = block.map((t) => this.inflight.get(tileKey(t))).filter(Boolean);
        if (need.length) {
          const p = this.withSlot(() => this.fetchBlock(need));
          for (const t of need) this.inflight.set(tileKey(t), p);
          try {
            await p;
          } finally {
            for (const t of need) this.inflight.delete(tileKey(t));
          }
        }
        await Promise.all(others);
        done++;
        if (blocks.length > 1) progress?.(`Downloading paths and trails… (${done}/${blocks.length})`);
      }),
    );
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw (failed as PromiseRejectedResult).reason;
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
    const json = await this.client.query(buildQuery(bbox));
    const all: Tile[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) all.push({ z: TILE_ZOOM, x, y });
    for (const td of splitIntoTiles(parseOverpass(json), all, Date.now())) {
      this.mem.set(td.key, td);
      // Saved in the background: the search can use the copy in memory straight away.
      void this.kv.set('tile:' + td.key, td).catch(() => undefined);
    }
  }
}
