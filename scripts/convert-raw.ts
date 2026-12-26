/** Convert a raw Overpass JSON file into a gzipped fixture. Usage: tsx scripts/convert-raw.ts in.json out.json.gz */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { parseOverpass } from '../src/engine/osm';

const area = parseOverpass(JSON.parse(readFileSync(process.argv[2], 'utf8')));
for (const w of area.ways) w.coords = w.coords.map((c) => Math.round(c * 1e6) / 1e6);
writeFileSync(process.argv[3], gzipSync(JSON.stringify(area)));
console.log(`${area.ways.length} ways, ${area.routes.length} routes, ${area.pois.length} POIs`);
