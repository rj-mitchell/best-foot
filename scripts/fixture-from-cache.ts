/**
 * Build a test fixture from tiles already in the script cache (test/.cache).
 * Usage: npx tsx scripts/fixture-from-cache.ts <south> <west> <north> <east> <out.json.gz>
 */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tileKey, tilesForBBox } from '../src/engine/geo';
import { TILE_ZOOM } from '../src/engine/osm';
import type { OsmRoute, OsmWay, Poi, TileData } from '../src/engine/types';
import { FileKV } from '../test/helpers';

const [south, west, north, east] = process.argv.slice(2, 6).map(Number);
const kv = new FileKV('test/.cache');
const ways = new Map<number, OsmWay>();
const routes = new Map<number, OsmRoute>();
const pois = new Map<string, Poi>();
for (const t of tilesForBBox({ south, west, north, east }, TILE_ZOOM)) {
  const td = await kv.get<TileData>('tile:' + tileKey(t));
  if (!td) throw new Error(`tile ${tileKey(t)} is not cached`);
  for (const w of td.ways) ways.set(w.id, w);
  for (const r of td.routes) {
    const have = routes.get(r.id);
    if (have) have.ways = [...new Set([...have.ways, ...r.ways])];
    else routes.set(r.id, { ...r, ways: [...r.ways] });
  }
  for (const p of td.pois) pois.set(p.id, p);
}
const area = { ways: [...ways.values()], routes: [...routes.values()], pois: [...pois.values()] };
for (const w of area.ways) w.coords = w.coords.map((c) => Math.round(c * 1e6) / 1e6);
writeFileSync(process.argv[6], gzipSync(JSON.stringify(area)));
console.log(`${area.ways.length} ways, ${area.routes.length} routes, ${area.pois.length} POIs`);
