/** Place search for choosing a starting point (Britain and Ireland only). */
import { inBritishIsles, type LatLon } from '../engine/geo';
import { TRANSITOUS } from '../engine/transit';

export interface Place extends LatLon {
  name: string;
  /** Extra context, e.g. "Cumberland, England · station". */
  detail: string;
}

export interface GeocodeHit {
  type: string;
  name: string;
  lat: number;
  lon: number;
  country?: string;
  /** For places: what the map calls it, e.g. "peak_8", "hamlet", "parking_16", "none". */
  category?: string;
  /** For stops: what calls there, e.g. ["REGIONAL_RAIL", "BUS"]. */
  modes?: string[];
  areas?: { name: string; adminLevel: number; default?: boolean }[];
}

/** The search service covers the world: ask only for this box (then check the country, since the box clips France). */
const BOX = { min: '49.8,-10.8', max: '60.95,1.85' };
const COUNTRIES = ['GB', 'IM', 'IE'];
const RAIL = /RAIL|SUBWAY|TRAM|METRO|FUNICULAR/;
const RAIL_MODES = 'RAIL,SUBWAY,TRAM';

/** Words that say "a station" without being part of its name: stations are listed as "Edale", not "Edale station". */
const STATION_WORD = /^(station|stn|railway|rail|train|tube)$/;
/** …unless they are part of a street name. */
const STREET_WORD = /^(road|rd|street|st|lane|ln|approach|way|avenue|ave|close|yard|terrace|parade|drive|court|place|square|hill|bridge)$/;
const SMALL_WORD = /^(and|the|of|on|in|at|le|la|y|yr|upon|by)$/;

const SETTLEMENT = /^(city|town|village|hamlet|suburb|neighbourhood|quarter|locality|island|islet|isolated_dwelling)$/;
const SIGHT = /^(peak|viewpoint|park|nature_reserve|castle|attraction|beach|water|waterfall|wood|forest|museum|ruins|monument|information|camp_site|bay|cape|valley|ridge|cliff|saddle|volcano|picnic_site|garden)$/;
const LABEL: Record<string, string> = {
  peak: 'summit', viewpoint: 'viewpoint', parking: 'car park', hamlet: 'hamlet', village: 'village', town: 'town', city: 'city',
  suburb: 'suburb', island: 'island', castle: 'castle', beach: 'beach', waterfall: 'waterfall', park: 'park', nature_reserve: 'nature reserve',
  pub: 'pub', cafe: 'café', camp_site: 'campsite', water: 'lake', museum: 'museum',
};

function words(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !SMALL_WORD.test(w));
}

/** Car parks, likewise: "Box Hill car park" may be mapped as plain "Box Hill". */
const PARKING_WORD = /^(carpark|parking)$/;

export interface Query {
  /** The words of the name. */
  name: string[];
  /** The kind of place asked for, if one was: the two usual places to start a walk. */
  want: 'station' | 'parking' | null;
}

/**
 * Split what was typed into the words of the name and the kind of place asked
 * for: "Box hill station" → ["box", "hill"], a station; "Malham car park" →
 * ["malham"], a car park; "Station Road Hathersage" keeps all its words.
 */
export function readQuery(text: string): Query {
  const all = words(text);
  let want: Query['want'] = null;
  const name: string[] = [];
  for (let i = 0; i < all.length; i++) {
    const w = all[i];
    if (STATION_WORD.test(w) && !STREET_WORD.test(all[i + 1] ?? '')) want ??= 'station';
    else if (PARKING_WORD.test(w)) want ??= 'parking';
    else if (w === 'car' && (all[i + 1] === 'park' || all[i + 1] === 'parking')) {
      want ??= 'parking';
      i++;
    } else name.push(w);
  }
  return name.length && want ? { name, want } : { name: all, want: null };
}

/** The words of a hit's name, less the ones that only say what kind of place it is. */
function nameWords(h: GeocodeHit, want: Query['want']): string[] {
  const all = words(h.name);
  if (want === 'station') return all.filter((w) => !STATION_WORD.test(w));
  if (want !== 'parking') return all;
  return all.filter((w, i) => !(PARKING_WORD.test(w) || (w === 'car' && /^park/.test(all[i + 1] ?? '')) || (w === 'park' && all[i - 1] === 'car')));
}

/** Administrative clutter: Irish electoral divisions and the like. */
const DULL_AREA = /\bD?ED\b|\bWard \d{4}\b|Municipal District/;

/** Where a hit is, most local first, in names people use ("Alba / Scotland" → "Scotland"). */
function areasOf(h: GeocodeHit): { name: string; level: number }[] {
  return (h.areas ?? [])
    .filter((a) => a.adminLevel >= 4 && a.name !== h.name && !DULL_AREA.test(a.name))
    .sort((a, b) => b.adminLevel - a.adminLevel)
    .map((a) => ({ name: a.name.split(' / ').pop()!, level: a.adminLevel }));
}

/** "Hathersage, Derbyshire": the most local area, then the county if there is one. */
function whereabouts(h: GeocodeHit): string {
  const areas = areasOf(h);
  const local = areas[0];
  if (!local) return '';
  const wider = areas.find((a) => a !== local && a.level <= 6 && a.name !== local.name) ?? areas.find((a) => a.name !== local.name);
  return wider ? `${local.name}, ${wider.name}` : local.name;
}

const kindOf = (h: GeocodeHit) => (h.category ?? '').replace(/_\d+$/, '');
const isStation = (h: GeocodeHit) => h.type === 'STOP' && (h.modes ?? []).some((m) => RAIL.test(m));

/**
 * Put the service's hits in a useful order for someone choosing where to
 * start a walk. It ranks by spelling alone, so a charging point or "Station
 * Way" can come ahead of the hill or railway station that was meant.
 */
export function rankPlaces(text: string, hits: GeocodeHit[], most = 7): Place[] {
  const q = readQuery(text);
  const scored: { h: GeocodeHit; full: boolean; score: number }[] = [];
  hits.forEach((h, i) => {
    if (!inBritishIsles(h) || (h.country && !COUNTRIES.includes(h.country))) return;
    const name = nameWords(h, q.want);
    const left = [...name];
    let found = 0;
    for (const w of q.name) {
      // Whole words first, then the start of one (the last word is often half-typed).
      let at = left.indexOf(w);
      if (at < 0) at = left.findIndex((n) => n.startsWith(w));
      if (at >= 0) {
        left.splice(at, 1);
        found++;
      }
    }
    // Words that name where it is count too: "Station Road Hathersage", "Keswick Norfolk".
    const places = areasOf(h).flatMap((a) => words(a.name));
    const elsewhere = q.name.length - found;
    if (found && elsewhere) {
      const rest = q.name.filter((w) => !name.some((n) => n === w || n.startsWith(w)));
      found += rest.filter((w) => places.some((n) => n === w || n.startsWith(w))).length;
    }
    const share = q.name.length ? Math.min(1, found / q.name.length) : 0;
    const kind = kindOf(h);
    let worth: number;
    if (isStation(h)) worth = q.want === 'station' ? 6 : 2.4;
    else if (kind === 'parking') worth = q.want === 'parking' ? 6 : 2.2;
    else if (h.type === 'STOP') worth = q.want ? 0.2 : 0.6;
    else if (h.type === 'ADDRESS') worth = 0.3;
    else if (SETTLEMENT.test(kind)) worth = 2.6;
    else if (SIGHT.test(kind)) worth = 2;
    else if (kind === 'pub' || kind === 'cafe') worth = 1.3;
    else worth = kind === 'none' || !kind ? 1 : 0;
    scored.push({ h, full: share === 1, score: share * 10 + worth + (share === 1 && !left.length ? 2 : 0) - Math.min(3, left.length) * 0.4 - i * 0.02 });
  });
  // If anything has every word that was typed, the rest are near-misses.
  const pool = scored.some((s) => s.full) ? scored.filter((s) => s.full) : scored;
  pool.sort((a, b) => b.score - a.score);

  const out: Place[] = [];
  const seen = new Set<string>();
  for (const { h } of pool) {
    const what = h.type === 'STOP' ? (isStation(h) ? 'station' : 'stop') : LABEL[kindOf(h)];
    const where = whereabouts(h);
    const detail = where && what ? `${where} · ${what}` : where || what || '';
    const key = `${h.name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: h.name, detail, lat: h.lat, lon: h.lon });
    if (out.length >= most) break;
  }
  return out;
}

async function ask(params: Record<string, string>, near: LatLon | null, signal?: AbortSignal): Promise<GeocodeHit[]> {
  const q = new URLSearchParams({ ...params, ...BOX });
  if (near) q.set('place', `${near.lat.toFixed(4)},${near.lon.toFixed(4)}`);
  const res = await fetch(`${TRANSITOUS}/v1/geocode?${q}`, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  return (await res.json()) as GeocodeHit[];
}

/**
 * Type-ahead search (places, addresses and stops).
 *
 * The service returns its best few matches by spelling, and Britain has a bus
 * stop called "Grasmere Road" in most towns, so the village itself can miss
 * the cut. Places are therefore asked for separately as well (car parks are
 * among them), and stations too when one was asked for ("Edale station" is
 * listed as plain "Edale").
 */
export async function searchPlaces(text: string, near: LatLon | null, signal?: AbortSignal): Promise<Place[]> {
  const q = readQuery(text);
  const name = q.want ? q.name.join(' ') : text;
  const asked = [ask({ text: name, type: 'PLACE', numResults: '12' }, near, signal), ask({ text, numResults: '15' }, near, signal)];
  if (q.want === 'station') asked.unshift(ask({ text: name, type: 'STOP', mode: RAIL_MODES, numResults: '10' }, near, signal));
  const got = await Promise.allSettled(asked);
  const hits = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
  if (!hits.length) {
    const failed = got.find((g) => g.status === 'rejected');
    if (failed) throw (failed as PromiseRejectedResult).reason;
  }
  return rankPlaces(text, hits);
}

/** A short label for a point picked on the map or from GPS. */
export async function describePoint(p: LatLon, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${TRANSITOUS}/v1/reverse-geocode?place=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`, { signal });
    if (!res.ok) return null;
    const hits = (await res.json()) as GeocodeHit[];
    const h = hits[0];
    if (!h) return null;
    // The nearest named thing is often a shop; the parish or town is the more useful label.
    const local = (h.areas ?? []).filter((a) => a.adminLevel >= 8).sort((a, b) => b.adminLevel - a.adminLevel)[0]?.name;
    return local ? `Near ${local}` : `Near ${h.name}`;
  } catch {
    return null;
  }
}
