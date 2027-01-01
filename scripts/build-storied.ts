/**
 * Works out, from the notes and quotations the app carries, the short list of
 * places that have a story: where they are, how near a walk must pass, and how
 * much there is to tell. The part of the app that chooses walks reads that
 * list, which is a fraction of the size of the words themselves.
 *
 *   npx tsx scripts/build-storied.ts        writes src/engine/storied.json
 *
 * Run it after changing src/ui/lore.json or src/ui/voices.json (a test fails until it is).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** [lat, lon, reach in km, how much there is to tell] */
export type StoriedRow = [number, number, number, number];

type Lore = [string, string, number, number, number, ...unknown[]];
type Voice = [string, number, number, number, ...unknown[]];

/** What each kind of thing known about a place is worth to a walk that goes there. */
const WORTH = { access: 1, screen: 0.7, voice: 0.8 };

export function storiedFrom(lore: Lore[], voices: Voice[]): StoriedRow[] {
  const at = new Map<string, { lat: number; lon: number; reach: number; worth: number[] }>();
  const add = (lat: number, lon: number, reach: number, w: number) => {
    // Things known of one place are set down at very nearly the same point: they are one place's worth, not three.
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const p = at.get(key) ?? { lat, lon, reach, worth: [] };
    p.reach = Math.max(p.reach, reach);
    p.worth.push(w);
    at.set(key, p);
  };
  for (const l of lore) add(l[2], l[3], l[4], WORTH[l[0] as 'access' | 'screen'] ?? 0.7);
  for (const v of voices) add(v[1], v[2], v[3], WORTH.voice);
  return [...at.values()]
    .map((p): StoriedRow => {
      const w = p.worth.sort((a, b) => b - a);
      // The best of them in full, and a little for each thing more.
      const worth = Math.min(1.5, w[0] + 0.3 * w.slice(1).reduce((a, b) => a + b, 0));
      return [Math.round(p.lat * 1000) / 1000, Math.round(p.lon * 1000) / 1000, p.reach, Math.round(worth * 100) / 100];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const here = (f: string) => fileURLToPath(new URL(f, import.meta.url));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = storiedFrom(JSON.parse(readFileSync(here('../src/ui/lore.json'), 'utf8')), JSON.parse(readFileSync(here('../src/ui/voices.json'), 'utf8')));
  writeFileSync(here('../src/engine/storied.json'), JSON.stringify(rows));
  console.log(`${rows.length} storied places`);
}
