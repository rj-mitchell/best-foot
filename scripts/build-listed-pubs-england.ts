/**
 * Adds to src/engine/listed-pubs.json the pubs in England that are listed
 * buildings by Historic England's own list, found by where they are.
 *
 *   npx tsx scripts/build-listed-pubs-england.ts listed-building.csv [folder to keep tiles in]
 *
 * listed-building.csv is the National Heritage List for England as open data:
 * https://files.planning.data.gov.uk/dataset/listed-building.csv (89 MB;
 * © Historic England, Open Government Licence v3.0). Each entry has a name,
 * a grade and a point.
 *
 * Wikidata gives the grade of a pub the map ties to it (build-listed-pubs.mjs);
 * most pubs on the map have no such tie. So every pub on the map in England
 * is taken from the app's own path tiles and set against the list. A pub is
 * the listed building if an entry of its name stands within 80 metres of it
 * ("THE RED LION PUBLIC HOUSE AND ATTACHED STABLES" is the Red Lion); or, for
 * a pub since renamed, if an entry that calls itself a public house, an inn,
 * a tavern or a hotel stands within 25 metres and no other pub is nearer to
 * it. A pub the map or Wikidata already gives a grade is left to them. What is found
 * is kept by the pub's number on the map, which is all the app needs to know
 * it again. Run it again when the tiles are rebuilt, if it matters: a pub
 * drawn afresh on the map gets a new number.
 *
 * (TILES in the environment is where the tiles are, AGENT the name the script
 * gives itself; NODE_USE_ENV_PROXY=1 if the network needs a proxy.)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pubName, same } from '../src/engine/heritage';
import type { Poi } from '../src/engine/types';

const TILES = process.env.TILES ?? 'https://bestfoot.uk/tiles';
const agent = process.env.AGENT ?? 'bestfoot-listed-pubs/1 (+https://bestfoot.uk)';
const [csvPath, keep] = process.argv.slice(2);
if (!csvPath) throw new Error('usage: build-listed-pubs-england.ts listed-building.csv [folder to keep tiles in]');
if (keep) mkdirSync(keep, { recursive: true });

/** A CSV file's rows, each a list of fields (quoted fields may hold commas, quotes and line breaks). */
function* rowsOf(text: string): Generator<string[]> {
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') (row.push(field), (field = ''));
    else if (c === '\n') {
      row.push(field.replace(/\r$/, ''));
      yield row;
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) yield [...row, field];
}

interface Entry {
  /** Calls itself a pub, and is the building and not its stables or the pump outside. */
  pub: boolean;
  name: string;
  lat: number;
  lon: number;
  grade: string;
}
const GRADE: Record<string, string> = { I: 'Grade I', 'II*': 'Grade II*', II: 'Grade II' };
const ORDER = ['Grade I', 'Grade II*', 'Grade II'];

/** The name a listing gives a building, down to what a pub would be called. */
const listedName = (name: string) => name.replace(/\s*(,|\(|\band attached\b|\bincluding\b|\bwith\b|\band adjoining\b|\band former\b|\bformerly\b).*$/i, '').replace(/\bP\.?H\.?$/i, '');

/** Listings that name a pub to say where something else is, or are a part of it. */
const NOT_THE_PUB = /\b(STABLES?|BARNS?|OUTBUILDINGS?|COACH ?HOUSE|WALLS?|GATES?|GATE ?PIERS|RAILINGS|PUMP|KIOSK|MILESTONE|MOUNTING BLOCK|SIGN|BREWHOUSE|COTTAGES?|LAMP|TROUGH|STEPS|ADJOINING|ADJACENT|OPPOSITE|OUTSIDE|IN FRONT OF|(TO|AT) (THE )?(REAR|NORTH|SOUTH|EAST|WEST)|METRES|YARDS)\b/i;

const CELL = 0.002;
const cell = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / (CELL * 1.6))}`;
const grid = new Map<string, Entry[]>();
const tiles = new Set<string>();
const tileOf = (lat: number, lon: number) => {
  const n = 2 ** 12;
  const r = (lat * Math.PI) / 180;
  return `${Math.floor(((lon + 180) / 360) * n)}/${Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)}`;
};
let head: string[] | null = null;
let entries = 0;
for (const row of rowsOf(readFileSync(csvPath, 'utf8'))) {
  if (!head) {
    head = row;
    continue;
  }
  const f = (k: string) => row[head!.indexOf(k)] ?? '';
  const grade = GRADE[f('listed-building-grade')];
  const at = /POINT \(([-\d.]+) ([-\d.]+)\)/.exec(f('point'));
  // A pub's listing is known by a name; "23 and 25, High Street" could be anything.
  const name = listedName(f('name'));
  if (f('end-date') || !grade || !at || !pubName(name) || /^\d/.test(name)) continue;
  const full = f('name');
  const pub = /\b(PUBLIC HOUSE|INN|TAVERN|ALEHOUSE|HOTEL)\b/i.test(full) && !NOT_THE_PUB.test(full);
  const e = { pub, name, lat: Number(at[2]), lon: Number(at[1]), grade };
  const k = cell(e.lat, e.lon);
  (grid.get(k) ?? grid.set(k, []).get(k)!).push(e);
  tiles.add(tileOf(e.lat, e.lon));
  entries++;
}
console.log(`${entries} named listings in ${tiles.size} tiles`);

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180;
  return Math.hypot((b.lon - a.lon) * r * Math.cos(a.lat * r), (b.lat - a.lat) * r) * 6371000;
};

const file = new URL('../src/engine/listed-pubs.json', import.meta.url);
const have = JSON.parse(readFileSync(file, 'utf8'));
const tied = new Set<number>();
for (const steps of Object.values(have.grades as Record<string, number[]>)) {
  let id = 0;
  for (const s of steps) tied.add((id += s));
}

const found = new Map<string, string>();
/** Pubs beside a listing that calls itself a pub under another name: the listing, to the nearest such pub. */
const beside = new Map<Entry, { id: string; off: number }>();
const seen = new Set<string>();
const names = new Map<string, string>();
let pubs = 0;
let known = 0;
async function tile(t: string): Promise<void> {
  const kept = keep && `${keep}/${t.replace('/', '-')}.json.gz`;
  let buf: Buffer | null = kept && existsSync(kept) ? readFileSync(kept) : null;
  if (!buf) {
    const res = await fetch(`${TILES}/12/${t}.json.gz`, { headers: { 'User-Agent': agent } });
    if (res.status === 404) return;
    if (!res.ok) throw new Error(`${t}: ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    if (kept) writeFileSync(kept, buf);
  }
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  for (const p of (JSON.parse(buf.toString()).pois ?? []) as Poi[]) {
    if (p.kind !== 'pub' || !p.name || seen.has(p.id)) continue;
    seen.add(p.id);
    names.set(p.id, p.name);
    pubs++;
    const q = /^Q(\d+)$/.exec(p.info?.wikidata ?? '');
    if (p.info?.listed_status || (q && tied.has(Number(q[1])))) {
      known++;
      continue;
    }
    let best: { e: Entry; off: number } | null = null;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const e of grid.get(cell(p.lat + dy * CELL, p.lon + dx * CELL * 1.6)) ?? []) {
          const off = metres(p, e);
          if (off <= 80 && same(p.name, e.name) && (!best || off < best.off)) best = { e, off };
          if (off <= 25 && e.pub && !(beside.get(e)!?.off <= off)) beside.set(e, { id: p.id, off });
        }
    if (best) found.set(p.id, best.e.grade);
  }
}

const queue = [...tiles];
let failed = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let t = queue.pop(); t; t = queue.pop()) {
      await tile(t).catch(async () => {
        await new Promise((go) => setTimeout(go, 3000));
        await tile(t!).catch(() => failed++);
      });
    }
  }),
);
if (failed > tiles.size / 50) throw new Error(`${failed} tiles could not be read: nothing written`);

let renamed = 0;
for (const [e, { id }] of beside) {
  if (found.has(id)) continue;
  found.set(id, e.grade);
  // (SHOW=1 prints a sample of these, to check by eye.)
  if (process.env.SHOW && renamed % 35 === 0) console.log(`  ${names.get(id)}  <-  ${e.name} (${e.grade})`);
  renamed++;
}

// By grade and by kind of thing on the map (n: a point, w: an outline, r: a group of them): its number,
// in order, each written as its step from the one before.
const osm: Record<string, Record<string, number[]>> = {};
for (const g of ORDER) {
  for (const kind of ['n', 'w', 'r']) {
    const ids = [...found].filter(([id, grade]) => grade === g && id[0] === kind).map(([id]) => Number(id.slice(1))).filter(Number.isFinite).sort((a, b) => a - b);
    if (ids.length) (osm[g] ??= {})[kind] = ids.map((id, i) => id - (ids[i - 1] ?? 0));
  }
}
writeFileSync(file, `${JSON.stringify({ ...have, osm })}\n`);
console.log(`${pubs} pubs on the map in those tiles; ${known} already known to be listed; ${found.size} more found, ${renamed} of them under another name (${ORDER.map((g) => `${g}: ${[...found.values()].filter((v) => v === g).length}`).join(', ')}); ${failed} tiles not read`);
