/**
 * Writes src/ui/tides.json: the tidal constants of the tide gauges round
 * Britain and Ireland, from which the app works out high and low water.
 *
 *   npm install --no-save @neaps/tide-database
 *   node scripts/build-tides.mjs
 *
 * (or give the path of that package's entry file as the one argument).
 *
 * The constants are those of TICON-4 (Hart-Davis, Dettmering and Seitz, 2025,
 * https://doi.org/10.17882/109129), as gathered and checked by the Neaps tide
 * database (https://github.com/openwatersio/tide-database). Only gauges whose
 * constants are under CC BY 4.0 are kept. They change only when a new edition
 * of either comes out, so the file is kept in the repository and the database
 * (31 MB) is not among the project's dependencies.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const from = process.argv[2] ? pathToFileURL(process.argv[2]).href : '@neaps/tide-database';
const { stations } = await import(from);

const km = (a, b) => {
  const r = Math.PI / 180;
  const x = (b.longitude - a.longitude) * r * Math.cos(((a.latitude + b.latitude) / 2) * r);
  const y = (b.latitude - a.latitude) * r;
  return Math.hypot(x, y) * 6371;
};

const rank = (s) => (s.quality?.score ?? 0) - (/River|Bridge|Unreferenced/.test(s.name) ? 50 : 0);
const here = stations
  .filter((s) => s.kind === 'tide' && s.type === 'reference' && s.latitude > 49.8 && s.latitude < 61 && s.longitude > -10.8 && s.longitude < 2)
  .filter((s) => ['GB', 'IE', 'IM', 'JE', 'GG'].includes(s.country_code) && s.license?.type === 'cc-by-4.0')
  // The better record first, and a harbour before a river mouth or a bridge beside it.
  .sort((a, b) => rank(b) - rank(a));

// Two records of one harbour: the better one is kept.
const kept = [];
for (const s of here) if (!kept.some((k) => km(k, s) < 3)) kept.push(s);
kept.sort((a, b) => a.name.localeCompare(b.name));

const names = [...new Set(kept.flatMap((s) => s.harmonic_constituents.map((c) => c.name)))];
const round = (x, dp) => Number(x.toFixed(dp));
const out = {
  source: 'TICON-4 (Hart-Davis, Dettmering and Seitz, 2025), doi:10.17882/109129, CC BY 4.0, through the Neaps tide database',
  names,
  stations: kept.map((s) => {
    const by = new Map(s.harmonic_constituents.map((c) => [c.name, c]));
    const d = s.datums;
    return {
      name: s.name.replace(/\s+(Unreferenced|\d+)$/, '').replace('Port Eri Isle of Man', 'Port Erin, Isle of Man').replace('Harbor', 'Harbour'),
      lat: round(s.latitude, 4),
      lon: round(s.longitude, 4),
      // Mean sea level, ordinary high water and high water at springs, above the lowest tide predicted.
      msl: round(d.MSL - d.LAT, 2),
      mhw: round(d.MHW - d.LAT, 2),
      mhws: round(d.MHWS - d.LAT, 2),
      // For each constituent in `names`: its amplitude in millimetres and its phase in tenths of a degree.
      amp: names.map((n) => Math.round((by.get(n)?.amplitude ?? 0) * 1000)),
      phase: names.map((n) => Math.round((by.get(n)?.phase ?? 0) * 10)),
    };
  }),
};
writeFileSync(new URL('../src/ui/tides.json', import.meta.url), JSON.stringify(out));
console.log(`${out.stations.length} gauges, ${names.length} constituents`);
console.log(out.stations.map((s) => s.name).join(', '));
