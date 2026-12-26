/** Progress along a route from a live GPS position. */
import { fastDist, projectOnSegment, type LatLon } from '../engine/geo';

export interface Progress {
  /** Metres walked along the route. */
  along: number;
  /** Metres between the walker and the route line. */
  off: number;
  /** Index of the route segment the walker is on. */
  segment: number;
}

/** Cumulative distance at each vertex of a flat lat/lon line. */
export function cumulative(coords: number[]): Float64Array {
  const n = coords.length / 2;
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    out[i] = out[i - 1] + fastDist(coords[2 * i - 2], coords[2 * i - 1], coords[2 * i], coords[2 * i + 1]);
  }
  return out;
}

/**
 * Where the walker is on the route. Searches forward from the last known
 * segment first, so that loops and out-and-back routes don't jump to the
 * return leg; falls back to the whole route if that fails.
 */
export function locate(coords: number[], cum: Float64Array, p: LatLon, last: Progress | null): Progress {
  const n = coords.length / 2;
  const scan = (from: number, to: number, earliest = false): Progress => {
    let best: Progress = { along: 0, off: Infinity, segment: from };
    const all: Progress[] = [];
    for (let i = Math.max(0, from); i < Math.min(n - 1, to); i++) {
      const pr = projectOnSegment(p.lat, p.lon, coords[2 * i], coords[2 * i + 1], coords[2 * i + 2], coords[2 * i + 3]);
      const cand = { off: pr.dist, segment: i, along: cum[i] + (cum[i + 1] - cum[i]) * pr.t };
      if (earliest) all.push(cand);
      if (pr.dist < best.off) best = cand;
    }
    // With no history (the first fix), a circular route's start and finish look
    // the same: assume the walker is at the earliest spot that fits about as well.
    if (earliest) return all.find((c) => c.off <= best.off + 25) ?? best;
    return best;
  };
  if (last) {
    // Look a little behind and ~1.5 km ahead of where we were.
    let end = last.segment;
    while (end < n - 1 && cum[end] - cum[last.segment] < 1500) end++;
    const near = scan(last.segment - 15, end + 1);
    if (near.off < 60) return near;
  }
  return scan(0, n - 1, !last);
}

/** Point at a given distance along the line. */
export function pointAt(coords: number[], cum: Float64Array, dist: number): LatLon {
  const n = cum.length;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= dist) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo] || 1;
  const t = Math.max(0, Math.min(1, (dist - cum[lo]) / span));
  return {
    lat: coords[2 * lo] + (coords[2 * hi] - coords[2 * lo]) * t,
    lon: coords[2 * lo + 1] + (coords[2 * hi + 1] - coords[2 * lo + 1]) * t,
  };
}
