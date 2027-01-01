/**
 * What writers said of the places a walk goes: Pepys on Epsom Downs, Dorothy
 * Wordsworth by Ullswater, Borrow on Snowdon. A few hundred short passages,
 * each tied to a point on the map, all by people long enough dead that their
 * words belong to everybody, and each checked word for word against a printed
 * text when it was chosen.
 *
 * They come with the app and need no connection. (They are kept out of the
 * part of it that loads first: see `voicesFor`.)
 */
import { fastDist } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { squash } from './about';

export interface Voice {
  /** The place, as the map has it now. */
  place: string;
  lat: number;
  lon: number;
  /** How far off (km) a walk can pass and the words still be about where it is. */
  reach: number;
  author: string;
  work: string;
  year: number;
  /** The words; verse keeps its lines. */
  quote: string;
  /** Where the whole of it can be read. */
  url: string;
}

/** A passage about somewhere a walk goes, and how far along the walk that is. */
export interface Heard extends Voice {
  at: number;
}

/** The passages as they are stored: [place, lat, lon, reach, author, work, year, quote, url]. */
export type VoiceRow = [string, number, number, number, string, string, number, string, string];

/**
 * A way of asking whether a walk goes to a place that something is known about. It answers with
 * how far along the walk the place comes and how well it fits (lower is better; under 1 if the
 * walk is named for the place or passes something of its name), or null if the walk does not go
 * near enough. A place the walk is not named for has to be close: not the downs, on a walk round
 * the town below them.
 */
export function nearness(r: RouteResult): (lat: number, lon: number, reachKm: number, place: string) => { at: number; rank: number } | null {
  const c = r.coords;
  const n = c.length / 2;
  if (n < 2) return () => null;
  let south = 90, north = -90, west = 180, east = -180;
  for (let i = 0; i < n; i++) {
    if (c[2 * i] < south) south = c[2 * i];
    if (c[2 * i] > north) north = c[2 * i];
    if (c[2 * i + 1] < west) west = c[2 * i + 1];
    if (c[2 * i + 1] > east) east = c[2 * i + 1];
  }
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + fastDist(c[2 * i - 2], c[2 * i - 1], c[2 * i], c[2 * i + 1]);
  const scale = (r.length || 1) / (along[n - 1] || 1);
  // What the walk itself is named for and passes: something known of one of those is about this walk.
  const own = [r.title, ...r.highlights.map((h) => h.name ?? ''), ...(r.lands ?? []).map((l) => l.name), ...(r.waters ?? []).map((w) => w.name)].map(squash).filter((s) => s.length >= 4);
  return (lat, lon, reach, place) => {
    const dLat = reach / 111;
    if (lat < south - dLat || lat > north + dLat || lon < west - dLat * 1.8 || lon > east + dLat * 1.8) return null;
    let best = Infinity;
    let bi = 0;
    for (let i = 0; i < n; i++) {
      const d = fastDist(lat, lon, c[2 * i], c[2 * i + 1]);
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    if (best > reach * 1000) return null;
    const k = squash(place);
    const named = own.some((o) => o.includes(k) || (k.includes(o) && o.length >= 6));
    if (!named && best > reach * 600) return null;
    return { at: along[bi] * scale, rank: (named ? 0 : 1) + best / (reach * 1000) };
  };
}

/**
 * The passages about places this walk goes, the nearest the walk's own named places first.
 * Three at most, no two of one place, and no more than two by one writer.
 */
export function heardOn(r: RouteResult, rows: VoiceRow[], most = 3): Heard[] {
  const near = nearness(r);
  const found: (Heard & { rank: number })[] = [];
  for (const [place, lat, lon, reach, author, work, year, quote, url] of rows) {
    const hit = near(lat, lon, reach, place);
    if (hit) found.push({ place, lat, lon, reach, author, work, year, quote, url, ...hit });
  }
  found.sort((a, b) => a.rank - b.rank);
  const out: Heard[] = [];
  for (const { rank: _rank, ...v } of found) {
    if (out.length >= most) break;
    if (out.some((o) => squash(o.place) === squash(v.place)) || out.filter((o) => o.author === v.author).length >= 2) continue;
    out.push(v);
  }
  return out.sort((a, b) => a.at - b.at);
}

let loaded: Promise<VoiceRow[]> | null = null;

/** The passages about places this walk goes. Never throws: a walk with none to hand simply has none. */
export function voicesFor(r: RouteResult): Promise<Heard[]> {
  loaded ??= import('./voices.json').then((m) => m.default as unknown as VoiceRow[]).catch(() => []);
  return loaded.then((rows) => heardOn(r, rows));
}
