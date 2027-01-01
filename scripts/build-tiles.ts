/**
 * Builds ready-made path tiles for a whole country from an OpenStreetMap
 * extract, so the app can download small prepared files instead of asking the
 * public Overpass servers to work each area out.
 *
 *   osmium tags-filter extract.osm.pbf <filters> -o filtered.osm.pbf
 *   osmium add-locations-to-ways --ignore-missing-nodes filtered.osm.pbf -o located.osm.pbf
 *   (osmium cat located.osm.pbf -t relation -f opl,add_metadata=false; \
 *    osmium cat located.osm.pbf -t node -t way -f opl,add_metadata=false,locations_on_ways=true) \
 *     | npx tsx scripts/build-tiles.ts <output dir> [data date, ISO]
 *
 * Relations have to come first: a lake or a wood drawn as a ring of several
 * ways is only known to be one by its relation, and its ways are needed whole.
 *
 * (scripts/build-tiles.sh runs all three steps.) Writes
 * <output dir>/12/<x>/<y>.json.gz for every tile with anything in it, and
 * <output dir>/manifest.json listing them.
 *
 * Works in two passes to keep memory modest: first every way, place and piece
 * of scenery is dropped into a bucket for its part of the country, then each
 * bucket is cut into tiles with the same code the app uses on downloaded data.
 */
import { appendFileSync, createReadStream, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { latToTileY, lonToTileX, tileKey, type Tile } from '../src/engine/geo';
import {
  isPlace,
  isWalkWay,
  markBarriers,
  nodeUses,
  packTile,
  parseOverpass,
  splitIntoTiles,
  TILE_VERSION,
  TILE_ZOOM,
  type OverpassElement,
} from '../src/engine/osm';
import { markScenic, scenicClass, scenicName, type ScenicFeature } from '../src/engine/scenic';
import type { OsmRoute, OsmWay, Poi } from '../src/engine/types';

const [outDir, dataDate] = process.argv.slice(2);
if (!outDir) {
  console.error('usage: build-tiles.ts <output dir> [data date]');
  process.exit(1);
}
const BUCKET_SHIFT = 4; // buckets are zoom-8 tiles: 16 × 16 path tiles each
const tmp = join(outDir, '.buckets');
rmSync(tmp, { recursive: true, force: true });
rmSync(join(outDir, String(TILE_ZOOM)), { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

const t0 = Date.now();
const say = (m: string) => console.error(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);

/* ---------- reading OPL ---------- */
const unescape = (s: string) => (s.includes('%') ? s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16))) : s);

function tagsOf(field: string): Record<string, string> {
  const tags: Record<string, string> = {};
  if (field.length < 2) return tags;
  for (const kv of field.slice(1).split(',')) {
    const eq = kv.indexOf('=');
    if (eq > 0) tags[unescape(kv.slice(0, eq))] = unescape(kv.slice(eq + 1));
  }
  return tags;
}

/* ---------- buckets ---------- */
const pending = new Map<string, string[]>();
let pendingBytes = 0;
function flush() {
  for (const [name, lines] of pending) appendFileSync(join(tmp, name), lines.join(''));
  pending.clear();
  pendingBytes = 0;
}
function drop(kind: 'w' | 'p' | 's', item: OsmWay | Poi | ScenicFeature, south: number, west: number, north: number, east: number) {
  const line = kind + JSON.stringify(item) + '\n';
  const x0 = lonToTileX(west, TILE_ZOOM) >> BUCKET_SHIFT;
  const x1 = lonToTileX(east, TILE_ZOOM) >> BUCKET_SHIFT;
  const y0 = latToTileY(north, TILE_ZOOM) >> BUCKET_SHIFT;
  const y1 = latToTileY(south, TILE_ZOOM) >> BUCKET_SHIFT;
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const name = `${x}_${y}`;
      const list = pending.get(name);
      if (list) list.push(line);
      else pending.set(name, [line]);
      pendingBytes += line.length;
    }
  if (pendingBytes > 96e6) flush();
}
function dropPoi(el: OverpassElement) {
  const poi = parseOverpass({ elements: [el] }).pois[0];
  if (!poi) return;
  if (poi.box) drop('p', poi, poi.box[0], poi.box[1], poi.box[2], poi.box[3]);
  else drop('p', poi, poi.lat, poi.lon, poi.lat, poi.lon);
  counts.places++;
}

/* ---------- things drawn as a group of ways (a lake with islands, a big wood) ---------- */
interface Group {
  /** The relation as a place (its extent is filled in as its ways arrive). */
  place?: OverpassElement;
  scenery?: ScenicFeature;
  south: number;
  west: number;
  north: number;
  east: number;
}
const groups: Group[] = [];
/** Way id → the groups it belongs to. */
const groupsOfWay = new Map<number, number[]>();
/** Scenery reaches past its own edge (a path beside a river; a motorway 300 m off), so it goes in neighbouring buckets too. */
const MARGIN = 0.003;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
function dropScenery(f: ScenicFeature, south: number, west: number, north: number, east: number) {
  drop('s', f, south - MARGIN, west - MARGIN * 1.8, north + MARGIN, east + MARGIN * 1.8);
  counts.scenery++;
}

/* ---------- pass 1 ---------- */
const counts = { ways: 0, places: 0, routes: 0, scenery: 0, lines: 0 };
let waysSeen = false;
const routes: OsmRoute[] = [];
/** Way id → the waymarked routes that use it. */
const routesOfWay = new Map<number, number[]>();
/** Stiles and kissing gates, by the map's id for the point each stands at. */
const stileIds = new Set<number>();
const gateIds = new Set<number>();

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (++counts.lines % 2_000_000 === 0) say(`${(counts.lines / 1e6).toFixed(0)}M objects read, ${counts.ways} ways kept`);
  const f = line.split(' ');
  const type = f[0][0];
  const id = Number(f[0].slice(1));
  let tagField = '';
  let rest = '';
  let lon = NaN;
  let lat = NaN;
  for (let i = 1; i < f.length; i++) {
    const c = f[i][0];
    if (c === 'T') tagField = f[i];
    else if (c === 'N' || c === 'M') rest = f[i];
    else if (c === 'x') lon = Number(f[i].slice(1));
    else if (c === 'y') lat = Number(f[i].slice(1));
  }

  if (type === 'n') {
    if (isNaN(lat) || isNaN(lon)) continue;
    if (tagField.length < 2) continue;
    const tags = tagsOf(tagField);
    // Nodes come before the ways they are on, so these are known by the time a path is read.
    if (tags.barrier === 'stile') stileIds.add(id);
    else if (tags.barrier === 'kissing_gate') gateIds.add(id);
    if (isPlace('node', tags)) dropPoi({ type: 'node', id, tags, lat, lon });
  } else if (type === 'w') {
    const nodes: number[] = [];
    const geometry: ({ lat: number; lon: number } | null)[] = [];
    let south = 90;
    let north = -90;
    let west = 180;
    let east = -180;
    if (rest.length > 1)
      for (const n of rest.slice(1).split(',')) {
        const x = n.indexOf('x');
        const y = n.indexOf('y');
        // "n123" or "n123xy": no position given.
        if (x < 0 || y < 0 || y === x + 1 || y === n.length - 1) {
          // A node outside the extract: the way is cut off here.
          nodes.push(Number(n.slice(1, x < 0 ? undefined : x)));
          geometry.push(null);
          continue;
        }
        const nlon = Number(n.slice(x + 1, y));
        const nlat = Number(n.slice(y + 1));
        nodes.push(Number(n.slice(1, x)));
        geometry.push({ lat: nlat, lon: nlon });
        if (nlat < south) south = nlat;
        if (nlat > north) north = nlat;
        if (nlon < west) west = nlon;
        if (nlon > east) east = nlon;
      }
    if (south > north) continue;
    waysSeen = true;
    const line: number[] = [];
    const mine = groupsOfWay.get(id);
    const tags = tagField.length < 2 ? {} : tagsOf(tagField);
    const sc = tagField.length < 2 ? null : scenicClass(tags);
    if (mine || sc) for (const g of geometry) if (g) line.push(r6(g.lat), r6(g.lon));
    if (mine)
      for (const gi of mine) {
        const g = groups[gi];
        if (south < g.south) g.south = south;
        if (north > g.north) g.north = north;
        if (west < g.west) g.west = west;
        if (east > g.east) g.east = east;
        if (g.scenery && line.length >= 4) g.scenery.lines.push(line);
      }
    if (tagField.length < 2) continue;
    if (sc && line.length >= 4) dropScenery({ ...sc, ...(scenicName(tags) ? { name: scenicName(tags) } : {}), lines: [line] }, south, west, north, east);
    if (isWalkWay(tags)) {
      const way = parseOverpass({ elements: [{ type: 'way', id, tags, nodes, geometry }] }).ways[0];
      if (way) {
        markBarriers([way], stileIds, gateIds);
        drop('w', way, south, west, north, east);
        counts.ways++;
      }
    }
    if (isPlace('way', tags))
      dropPoi({ type: 'way', id, tags, bounds: { minlat: south, minlon: west, maxlat: north, maxlon: east } });
  } else if (type === 'r') {
    const tags = tagsOf(tagField);
    const members = rest.length > 1 ? rest.slice(1).split(',') : [];
    const ways = members.filter((m) => m[0] === 'w').map((m) => Number(m.slice(1, m.indexOf('@'))));
    if (tags.type === 'route' && /^(hiking|foot)$/.test(tags.route ?? '')) {
      const name = tags.name ?? tags.ref;
      if (name && ways.length) {
        const idx = routes.push({ id, name, ref: tags.ref, network: tags.network, ways: [] }) - 1;
        for (const w of new Set(ways)) {
          const list = routesOfWay.get(w);
          if (list) list.push(idx);
          else routesOfWay.set(w, [idx]);
        }
        counts.routes++;
      }
    }
    const place = isPlace('relation', tags);
    const sc = scenicClass(tags);
    if ((place || sc) && ways.length) {
      if (waysSeen) throw new Error('A relation arrived after the ways: feed relations first (see the top of this file).');
      const gi = groups.push({
        place: place ? { type: 'relation', id, tags } : undefined,
        scenery: sc ? { ...sc, ...(scenicName(tags) ? { name: scenicName(tags) } : {}), lines: [] } : undefined,
        south: 90,
        west: 180,
        north: -90,
        east: -180,
      }) - 1;
      for (const w of new Set(ways)) {
        const list = groupsOfWay.get(w);
        if (list) list.push(gi);
        else groupsOfWay.set(w, [gi]);
      }
    }
  }
}
for (const g of groups) {
  if (g.south > g.north) continue;
  if (g.place) dropPoi({ ...g.place, bounds: { minlat: g.south, minlon: g.west, maxlat: g.north, maxlon: g.east } });
  if (g.scenery?.lines.length) dropScenery(g.scenery, g.south, g.west, g.north, g.east);
}
groups.length = 0;
groupsOfWay.clear();
flush();
say(`read ${counts.lines} objects: ${counts.ways} ways, ${counts.places} places, ${counts.routes} waymarked routes, ${counts.scenery} pieces of scenery, ${stileIds.size} stiles, ${gateIds.size} kissing gates`);

/* ---------- pass 2 ---------- */
const built = Date.now();
const present: Record<string, number[]> = {};
let tileCount = 0;
let bytes = 0;
let biggest = { key: '', bytes: 0 };
const buckets = readdirSync(tmp);
for (const [n, name] of buckets.entries()) {
  const [bx, by] = name.split('_').map(Number);
  const ways = new Map<number, OsmWay>();
  const pois = new Map<string, Poi>();
  const scenery: ScenicFeature[] = [];
  for await (const line of createInterface({ input: createReadStream(join(tmp, name)), crlfDelay: Infinity })) {
    if (!line) continue;
    if (line[0] === 'w') {
      const w = JSON.parse(line.slice(1)) as OsmWay;
      ways.set(w.id, w);
    } else if (line[0] === 's') {
      scenery.push(JSON.parse(line.slice(1)) as ScenicFeature);
    } else {
      const p = JSON.parse(line.slice(1)) as Poi;
      pois.set(p.id, p);
    }
  }
  markScenic([...ways.values()], scenery);
  // The waymarked routes that use any way here, with just those ways listed.
  const here = new Map<number, OsmRoute>();
  for (const id of ways.keys())
    for (const idx of routesOfWay.get(id) ?? []) {
      let r = here.get(idx);
      if (!r) here.set(idx, (r = { ...routes[idx], ways: [] }));
      r.ways.push(id);
    }
  const tiles: Tile[] = [];
  for (let x = bx << BUCKET_SHIFT; x < (bx + 1) << BUCKET_SHIFT; x++)
    for (let y = by << BUCKET_SHIFT; y < (by + 1) << BUCKET_SHIFT; y++) tiles.push({ z: TILE_ZOOM, x, y });
  const area = { ways: [...ways.values()], routes: [...here.values()], pois: [...pois.values()] };
  // Which points can join one path to another, among all the paths of this part of the country.
  const uses = nodeUses(area.ways);
  for (const [i, td] of splitIntoTiles(area, tiles, built).entries()) {
    // Open sea and empty moor: nothing to walk on, so nothing worth a file. (A named
    // estuary or sea would otherwise put a file in every tile it touches.)
    if (!td.ways.length) continue;
    const t = tiles[i];
    if (td.key !== tileKey(t) || td.version !== TILE_VERSION) throw new Error('tile mismatch');
    // No build time inside the file, so a tile nothing has changed in stays byte-for-byte the same.
    const { fetchedAt: _, ...content } = td;
    const gz = gzipSync(JSON.stringify(packTile(content, uses)), { level: 9 });
    mkdirSync(join(outDir, String(TILE_ZOOM), String(t.x)), { recursive: true });
    writeFileSync(join(outDir, String(TILE_ZOOM), String(t.x), `${t.y}.json.gz`), gz);
    (present[t.x] ??= []).push(t.y);
    tileCount++;
    bytes += gz.length;
    if (gz.length > biggest.bytes) biggest = { key: td.key, bytes: gz.length };
  }
  if ((n + 1) % 10 === 0 || n + 1 === buckets.length) say(`${n + 1}/${buckets.length} areas cut, ${tileCount} tiles, ${(bytes / 1e6).toFixed(0)} MB`);
}
for (const x in present) present[x].sort((a, b) => a - b);
writeFileSync(
  join(outDir, 'manifest.json'),
  JSON.stringify({
    version: TILE_VERSION,
    zoom: TILE_ZOOM,
    built,
    data: dataDate ?? null,
    count: tileCount,
    // These files are a database derived from OpenStreetMap, and are offered on its terms.
    licence: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: 'Contains information from OpenStreetMap (https://www.openstreetmap.org/copyright), which is made available here under the Open Database License (ODbL).',
    files: '{zoom}/{x}/{y}.json.gz beside this file, for each x and y listed under "tiles"',
    tiles: present,
  }),
);
writeFileSync(
  join(outDir, 'LICENCE.txt'),
  [
    'The files in this folder contain information from OpenStreetMap (https://www.openstreetmap.org/copyright),',
    'which is made available here under the Open Database License (ODbL): https://opendatacommons.org/licenses/odbl/1-0/',
    '',
    '(c) OpenStreetMap contributors.',
    '',
    'They are OpenStreetMap\'s ways, places and waymarked routes for Britain and Ireland, cut into squares and reduced to',
    'what a walking app needs. manifest.json lists the squares; each is at {zoom}/{x}/{y}.json.gz beside it.',
    '',
  ].join('\n'),
);
rmSync(tmp, { recursive: true, force: true });
say(`done: ${tileCount} tiles, ${(bytes / 1e6).toFixed(0)} MB in all, largest ${biggest.key} at ${(biggest.bytes / 1e6).toFixed(2)} MB`);
