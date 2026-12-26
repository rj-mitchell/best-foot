import type { RouteResult } from '../engine/planner';

/** The same route walked the other way (for "ride out first, walk back"). */
export function reverseRoute(r: RouteResult, paceKmh: number): RouteResult {
  const coords: number[] = new Array(r.coords.length);
  for (let i = 0, j = r.coords.length - 2; j >= 0; i += 2, j -= 2) {
    coords[i] = r.coords[j];
    coords[i + 1] = r.coords[j + 1];
  }
  const total = r.profile ? r.profile.dist[r.profile.dist.length - 1] : 0;
  return {
    ...r,
    coords,
    start: r.end,
    end: r.start,
    ascent: r.descent,
    descent: r.ascent,
    minutes: (r.length / 1000 / paceKmh) * 60 + r.descent / 10,
    profile: r.profile
      ? { dist: r.profile.dist.map((d) => total - d).reverse(), ele: [...r.profile.ele].reverse() }
      : null,
    highlights: r.highlights.map((h) => ({ ...h, at: r.length - h.at })).reverse(),
    refreshment: r.refreshment ? { ...r.refreshment, at: r.length - r.refreshment.at } : undefined,
    // The walk now ends where it began, and what is near there was not looked up.
    atFinish: undefined,
  };
}
