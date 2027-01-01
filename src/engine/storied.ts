/**
 * Ground with a story: where a right to walk was fought for, where something
 * was filmed, what a writer said of it. The words are shown with a walk (see
 * src/ui/lore.ts and voices.ts); here is only where such places are, so that a
 * walk which goes to one can be preferred to one that does not.
 */
import { fastDist } from './geo';
import rows from './storied.json';

/** [lat, lon, reach in km, how much there is to tell] (made by scripts/build-storied.ts) */
export type Storied = [number, number, number, number];

const ALL = rows as unknown as Storied[];

/**
 * How near (as a share of a place's reach) a walk must pass for what is known
 * of the place to be about the walk: the same rule by which it is shown
 * (`nearness` in src/ui/voices.ts), for a walk not named after the place.
 */
export const CLOSE = 0.6;

/** The storied places within `metres` of a point. */
export function storiedNear(lat: number, lon: number, metres: number, all: Storied[] = ALL): Storied[] {
  const dLat = metres / 111_000;
  const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return all.filter((p) => Math.abs(p[0] - lat) <= dLat && Math.abs(p[1] - lon) <= dLon && fastDist(lat, lon, p[0], p[1]) <= metres);
}

/**
 * How much story a walk along `coords` (lat, lon, lat, lon…) takes in, from 0
 * (none) towards 1: each place more adds less than the one before.
 */
export function storiedAlong(coords: ArrayLike<number>, all: Storied[] = ALL): number {
  const n = coords.length >> 1;
  if (n < 2 || !all.length) return 0;
  let south = 90, north = -90, west = 180, east = -180;
  for (let i = 0; i < n; i++) {
    const la = coords[2 * i], lo = coords[2 * i + 1];
    if (la < south) south = la;
    if (la > north) north = la;
    if (lo < west) west = lo;
    if (lo > east) east = lo;
  }
  let total = 0;
  for (const p of all) {
    const reach = p[2] * 1000 * CLOSE;
    const dLat = reach / 111_000;
    if (p[0] < south - dLat || p[0] > north + dLat) continue;
    const dLon = dLat / Math.max(0.2, Math.cos((p[0] * Math.PI) / 180));
    if (p[1] < west - dLon || p[1] > east + dLon) continue;
    for (let i = 0; i < n; i++) {
      if (fastDist(coords[2 * i], coords[2 * i + 1], p[0], p[1]) <= reach) {
        total += p[3];
        break;
      }
    }
  }
  return total ? 1 - Math.exp(-total) : 0;
}
