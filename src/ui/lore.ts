/**
 * What else is known of the ground a walk covers, beyond what the place's own
 * article says and what writers wrote of it:
 *
 *  - where the right to walk there was fought for, won, given or lost (the
 *    trespass on Kinder Scout, the fences pulled down on Berkhamsted Common,
 *    the summit given as a war memorial);
 *  - where it has been seen on screen (the cove in the wizard film, the
 *    viaduct the school train crosses);
 *  - and which national park, national landscape or national scenic area the walk is in.
 *
 * The first two are short notes gathered by hand and checked against the
 * page each links to (a Wikipedia article, an Act, a council's or a
 * charity's own account: always something free to read); the boundaries are OpenStreetMap's (the
 * High Weald's is Natural England's), much simplified. All of it comes with the app, in a part that loads only when a
 * walk is opened, and needs no connection.
 */
import type { RouteResult } from '../engine/planner';
import { squash } from './about';
import { nearness } from './voices';

/** A note as it is stored: [kind, place, lat, lon, reach (km), heading, what is said, where it can be read]. */
export type LoreRow = ['access' | 'screen', string, number, number, number, string, string, string];

export interface Lore {
  kind: 'access' | 'screen';
  place: string;
  lat: number;
  lon: number;
  /** "The mass trespass of 1932"; for the screen, the film or series. */
  heading: string;
  note: string;
  url: string;
  /** Metres along the walk. */
  at: number;
}

/** The notes about places this walk goes: the best fitting first, two of a kind at most and one to a place and kind, in the order met. */
export function loreOn(r: RouteResult, rows: LoreRow[], most = 4): Lore[] {
  const near = nearness(r);
  const found: (Lore & { rank: number })[] = [];
  for (const [kind, place, lat, lon, reach, heading, note, url] of rows) {
    const hit = near(lat, lon, reach, place);
    if (hit) found.push({ kind, place, lat, lon, heading, note, url, ...hit });
  }
  found.sort((a, b) => a.rank - b.rank);
  const out: Lore[] = [];
  for (const { rank: _rank, ...l } of found) {
    if (out.length >= most) break;
    if (out.filter((o) => o.kind === l.kind).length >= 2 || out.some((o) => o.kind === l.kind && squash(o.place) === squash(l.place))) continue;
    out.push(l);
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * A protected landscape as it is stored: [name as it reads after "in" ("the Lake District National Park", "Dartmoor National Park"), 'np' (a national park), 'nl' (a national landscape,
 * the areas of outstanding natural beauty) or 'ns' (one of Scotland's national scenic areas), its Wikipedia article or '', its outline]. The outline is one
 * or more rings, each a run of numbers: latitude and longitude in ten-thousandths of a degree, the first
 * pair whole and each later pair the change from the one before.
 */
export type AreaRow = [string, 'np' | 'nl' | 'ns', string, number[][]];

export interface InArea {
  name: string;
  kind: 'np' | 'nl' | 'ns';
  /** The article about it, if there is one. */
  article: string;
  /** How much of the walk is inside it, 0 to 1. */
  share: number;
}

function inside(lat: number, lon: number, ring: number[]): boolean {
  const y = lat * 1e4;
  const x = lon * 1e4;
  let in_ = false;
  let py = ring[0];
  let px = ring[1];
  let y0 = py;
  let x0 = px;
  for (let i = 2; i <= ring.length; i += 2) {
    // (The ring closes back on its first point.)
    const cy = i < ring.length ? py + ring[i] : y0;
    const cx = i < ring.length ? px + ring[i + 1] : x0;
    if (py > y !== cy > y && x < ((cx - px) * (y - py)) / (cy - py) + px) in_ = !in_;
    py = cy;
    px = cx;
  }
  return in_;
}

/** The national park, national landscape or scenic area a walk is in, if a fair part of it is: a park before the others where it is in both, and otherwise the one more of it is in. */
export function areaOf(r: RouteResult, rows: AreaRow[]): InArea | null {
  const n = r.coords.length / 2;
  if (n < 2) return null;
  const step = Math.max(1, Math.floor(n / 40));
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i += step) pts.push([r.coords[2 * i], r.coords[2 * i + 1]]);
  let best: InArea | null = null;
  for (const [name, kind, article, rings] of rows) {
    // (A ring's first pair says roughly where it is: nothing in these islands is four degrees across.)
    if (!rings.some((ring) => Math.abs(ring[0] / 1e4 - pts[0][0]) < 2.5 && Math.abs(ring[1] / 1e4 - pts[0][1]) < 4)) continue;
    const share = pts.filter(([lat, lon]) => rings.some((ring) => inside(lat, lon, ring))).length / pts.length;
    if (share < 0.25) continue;
    const park = kind === 'np';
    if (!best || (park && best.kind !== 'np') || (park === (best.kind === 'np') && share > best.share)) best = { name, kind, article, share };
  }
  return best;
}

let lore: Promise<LoreRow[]> | null = null;
let areas: Promise<AreaRow[]> | null = null;

/** The notes about places this walk goes. Never throws. */
export function loreFor(r: RouteResult): Promise<Lore[]> {
  lore ??= import('./lore.json').then((m) => m.default as unknown as LoreRow[]).catch(() => []);
  return lore.then((rows) => loreOn(r, rows));
}

/** The national park, national landscape or scenic area this walk is in. Never throws. */
export function areaFor(r: RouteResult): Promise<InArea | null> {
  areas ??= import('./areas.json').then((m) => m.default as unknown as AreaRow[]).catch(() => []);
  return areas.then((rows) => areaOf(r, rows));
}
