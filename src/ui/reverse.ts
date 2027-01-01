import { reverseMarks, reverseTurns } from '../engine/turns';
import type { RouteResult } from '../engine/planner';
import { walkingMinutes } from '../engine/elevation';

/** A stop for a break is worth having from this far round a walk to this far. */
const BREAK_FROM = 0.3;
const BREAK_TO = 0.8;

/**
 * The same route walked the other way: for "ride out first, walk back", and
 * for a circular walk someone would sooner do the other way round.
 */
export function reverseRoute(r: RouteResult, paceKmh: number): RouteResult {
  const highlights = r.highlights.map((h) => ({ ...h, at: r.length - h.at })).reverse();
  // The place for a break was chosen for where it fell. If it now comes too early or too
  // late, the nearest other one to the middle takes over, if there is one.
  const placed = (at: number) => at / r.length >= BREAK_FROM && at / r.length <= BREAK_TO;
  let refreshment = r.refreshment ? { ...r.refreshment, at: r.length - r.refreshment.at } : undefined;
  if (refreshment && !placed(refreshment.at)) {
    const others = highlights.filter((h) => h.name && (h.kind === 'pub' || h.kind === 'cafe') && placed(h.at));
    others.sort((a, b) => Math.abs(a.at / r.length - 0.55) - Math.abs(b.at / r.length - 0.55));
    refreshment = others[0];
  }
  const closed = Math.hypot(r.start.lat - r.end.lat, r.start.lon - r.end.lon) < 0.0005;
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
    minutes: walkingMinutes(r.length, r.descent, paceKmh, r.mode === 'run'),
    profile: r.profile
      ? { dist: r.profile.dist.map((d) => total - d).reverse(), ele: [...r.profile.ele].reverse() }
      : null,
    highlights,
    refreshment,
    waters: r.waters?.map((w) => ({ ...w, ...(w.at === undefined ? {} : { at: r.length - w.at }) })),
    lands: r.lands?.map((l) => ({ ...l, ...(l.at === undefined ? {} : { at: r.length - l.at }) })),
    // The reason given for the way round it was suggested no longer applies.
    direction: undefined,
    turns: r.turns ? reverseTurns(r.turns, r.length) : undefined,
    marks: r.marks ? reverseMarks(r.marks, r.length) : undefined,
    hazards: r.hazards?.map((h) => ({ ...h, from: r.length - h.to, to: r.length - h.from })).reverse(),
    // A one-way walk now ends where it began, and what is near there was not looked up.
    atFinish: closed ? r.atFinish : undefined,
  };
}
