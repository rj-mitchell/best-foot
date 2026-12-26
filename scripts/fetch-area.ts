/**
 * Download the path data for a bounding box and save it as a gzipped fixture.
 * Usage: npx tsx scripts/fetch-area.ts <south> <west> <north> <east> <out.json.gz>
 */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildQuery, overpass, parseOverpass, OVERPASS_ENDPOINTS } from '../src/engine/osm';

const [south, west, north, east] = process.argv.slice(2, 6).map(Number);
const out = process.argv[6];
if (!out || [south, west, north, east].some((n) => !isFinite(n))) {
  console.error('usage: fetch-area.ts <south> <west> <north> <east> <out.json.gz>');
  process.exit(1);
}
const endpoints = OVERPASS_ENDPOINTS.filter((e) => !process.env.SKIP_MAIN || !e.includes('overpass-api.de'));
const t0 = Date.now();
const json = await overpass(buildQuery({ south, west, north, east }), fetch, endpoints);
const area = parseOverpass(json);
for (const w of area.ways) w.coords = w.coords.map((c) => Math.round(c * 1e6) / 1e6);
writeFileSync(out, gzipSync(JSON.stringify(area)));
console.log(
  `${area.ways.length} ways, ${area.routes.length} routes, ${area.pois.length} POIs in ${((Date.now() - t0) / 1000).toFixed(1)}s → ${out}`,
);
