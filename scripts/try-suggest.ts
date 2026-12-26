/**
 * Run the walk suggester from the command line against live data.
 * Usage: npx tsx scripts/try-suggest.ts <lat> <lon> <km | NNmin> [loops|linear|both] [ISO depart]
 */
import { Elevation } from '../src/engine/elevation';
import { OVERPASS_ENDPOINTS, TileStore } from '../src/engine/osm';
import { Planner } from '../src/engine/planner';
import { FileKV, nodeFetch, pngLoader } from '../test/helpers';

const [lat, lon] = process.argv.slice(2, 4).map(Number);
const targetArg = process.argv[4] ?? '8';
const mode = process.argv[5] ?? 'both';
const depart = process.argv[6] ?? new Date().toISOString();
const target = targetArg.endsWith('min')
  ? ({ kind: 'time', minutes: parseFloat(targetArg) } as const)
  : ({ kind: 'distance', meters: parseFloat(targetArg) * 1000 } as const);

const planner = new Planner({
  tiles: new TileStore(new FileKV('test/.cache'), nodeFetch, OVERPASS_ENDPOINTS.slice(1)),
  elevation: new Elevation(pngLoader),
  fetchFn: nodeFetch,
});
const t0 = Date.now();
const res = await planner.suggest(
  { start: { lat, lon }, target, loops: mode !== 'linear', linear: mode !== 'loops', paceKmh: 4.5, depart },
  (m) => console.log(`  [${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`),
);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
for (const r of res.routes) {
  const pct = (m: number) => `${Math.round((m / r.length) * 100)}%`;
  console.log(`\n■ ${r.title}  [${r.shape}]`);
  console.log(
    `  ${(r.length / 1000).toFixed(1)} km · ${Math.floor(r.minutes / 60)}h${String(Math.round(r.minutes % 60)).padStart(2, '0')} · ↑${Math.round(r.ascent)} m · paths ${pct(r.byKind.path)} tracks ${pct(r.byKind.track)} lanes ${pct(r.byKind.lane)} roads ${pct(r.byKind.road)} · repeated ${pct(r.repeated)}`,
  );
  if (r.trails.length) console.log('  trails: ' + r.trails.map((t) => `${t.name} ${(t.length / 1000).toFixed(1)}km`).join('; '));
  const hl = r.highlights.filter((h) => h.name && h.kind !== 'parking' && h.kind !== 'toilets');
  if (hl.length) console.log('  passes: ' + hl.map((h) => `${h.name} (${h.kind})`).slice(0, 12).join(', '));
  if (r.endStop) console.log(`  ends at stop: ${r.endStop.name}`);
  for (const s of r.transit?.services.slice(0, 3) ?? []) {
    const j = s.journeys;
    console.log(
      `  ↩ ${s.label}: ${s.boardAt} → ${s.alightAt}, ${s.typicalMinutes} min, ${j.length} departures` +
        (s.headway ? `, every ${s.headway.lo}${s.headway.hi !== s.headway.lo ? '–' + s.headway.hi : ''} min` : '') +
        `, first ${hm(j[0].firstRide)}, last ${hm(j[j.length - 1].firstRide)}`,
    );
  }
}
for (const n of res.notes) console.log('note: ' + n);
