/**
 * Makes the app's list of listed summits from The Database of British and Irish Hills
 * (https://www.hills-database.co.uk, Creative Commons Attribution 4.0).
 *
 *   npx tsx scripts/build-hills.ts <DoBIH_vNN.csv>       writes src/engine/hills.json
 *
 * The download is the database's own CSV: one row a hill, with a column for each list holding
 * 1 where the hill is on it. Only the hills on the lists the app carries are kept (see HILL_LISTS
 * in src/engine/hills.ts), each as [number, name, lat, lon, metres, lists].
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HILL_LISTS, type HillRow } from '../src/engine/hills';

/** A CSV file as rows of cells: quoted cells may hold commas, and a doubled quote is a quote. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[++i];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** "Ben Nevis [Beinn Nibheis]" is Ben Nevis; "Foel-fras" stays as it is. */
const plain = (name: string) => name.replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s+/g, ' ').trim();

export function hillsFrom(csv: string): { rows: HillRow[]; counts: Record<string, number> } {
  const [head, ...body] = parseCsv(csv.replace(/^\uFEFF/, ''));
  const col = (name: string) => {
    const i = head.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
    if (i < 0) throw new Error(`The file has no "${name}" column: is it the database's CSV download? It has ${head.slice(0, 12).join(', ')}…`);
    return i;
  };
  const at = { id: col('Number'), name: col('Name'), m: col('Metres'), lat: col('Latitude'), lon: col('Longitude') };
  const lists = HILL_LISTS.map((l) => ({ ...l, at: col(l.code) }));
  const counts: Record<string, number> = Object.fromEntries(HILL_LISTS.map((l) => [l.plural, 0]));
  const rows: HillRow[] = [];
  for (const r of body) {
    let bits = 0;
    for (const l of lists) {
      if (r[l.at]?.trim() === '1') {
        bits |= l.bit;
        counts[l.plural]++;
      }
    }
    if (!bits) continue;
    const lat = Number(r[at.lat]);
    const lon = Number(r[at.lon]);
    const m = Number(r[at.m]);
    if (!isFinite(lat) || !isFinite(lon) || !lat || !isFinite(m)) throw new Error(`Hill ${r[at.id]} (${r[at.name]}) has no position or height`);
    rows.push([Number(r[at.id]), plain(r[at.name]), Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, Math.round(m), bits]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  return { rows, counts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: npx tsx scripts/build-hills.ts <DoBIH csv>');
  const { rows, counts } = hillsFrom(readFileSync(file, 'utf8'));
  const out = fileURLToPath(new URL('../src/engine/hills.json', import.meta.url));
  writeFileSync(out, JSON.stringify(rows));
  console.log(`${rows.length} hills: ` + Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', '));
}
