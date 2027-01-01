/**
 * The listed summits the walker has stood on, and the lists they are keeping count of. Kept on
 * this device only. A summit is ticked when a walk that went over it is kept, or by hand (most
 * people who count Munros had climbed some before they had this app).
 */
import { ALL_LISTS, HILL_LISTS, HILLS, hillById, hillsAlong, type Hill, type HillList } from '../engine/hills';
import type { RouteResult } from '../engine/planner';
import type { Track } from './done';

export interface Summits {
  /** When each was done, by its number in the database (as text: JSON keys), in ms; 1 for "before, I don't know when". */
  done: Record<string, number>;
  /** The lists not being counted, by their codes. */
  off: string[];
}

const KEY = 'trails.summits.v1';

export function loadSummits(): Summits {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Summits> | null;
    return { done: s?.done && typeof s.done === 'object' ? s.done : {}, off: Array.isArray(s?.off) ? s.off : [] };
  } catch {
    return { done: {}, off: [] };
  }
}

export function saveSummits(s: Summits): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/** The lists being counted, as bits added up (see HILL_LISTS). */
export const followed = (s: Summits): number => HILL_LISTS.reduce((a, l) => (s.off.includes(l.code) ? a : a | l.bit), 0) & ALL_LISTS;

export const isDone = (s: Summits, id: number): boolean => !!s.done[id];

/** The numbers of the summits done, for telling the engine. */
export const doneIds = (s: Summits): number[] => Object.keys(s.done).map(Number);

/** Tick a summit, or untick it. */
export function toggled(s: Summits, id: number, when = Date.now()): Summits {
  const done = { ...s.done };
  if (done[id]) delete done[id];
  else done[id] = when;
  return { ...s, done };
}

/** Count a list, or stop counting it. */
export function followToggled(s: Summits, code: string): Summits {
  return { ...s, off: s.off.includes(code) ? s.off.filter((c) => c !== code) : [...s.off, code] };
}

/**
 * The listed summits a finished walk went over: those the walker's own track passed, and, if they
 * went the whole way round, those the walk's line goes over too (a phone in a pocket on a summit
 * in cloud does not always know where it is).
 */
export function summitsOf(route: RouteResult, track: Pick<Track, 'pts' | 'walked'>): Hill[] {
  const out = new Map<number, Hill>();
  for (const h of hillsAlong(track.pts, 75)) out.set(h.id, h);
  if (track.walked > 0.85 * route.length) for (const h of hillsAlong(route.coords, 90)) out.set(h.id, h);
  return [...out.values()];
}

/** The summits ticked as done on a walk: which of them were new is told by `fresh`. */
export function withWalk(s: Summits, tops: Hill[], when = Date.now()): { next: Summits; fresh: Hill[] } {
  const fresh = tops.filter((h) => !s.done[h.id]);
  if (!fresh.length) return { next: s, fresh };
  const done = { ...s.done };
  for (const h of fresh) done[h.id] = when;
  return { next: { ...s, done }, fresh };
}

export interface Tally {
  list: HillList;
  done: number;
  total: number;
  counted: boolean;
}

/** How far through each list the walker is. Lists the data has none of are left out. */
export function tallies(s: Summits): Tally[] {
  return HILL_LISTS.map((list) => {
    let total = 0;
    let done = 0;
    for (const h of HILLS) {
      if (!(h.lists & list.bit)) continue;
      total++;
      if (s.done[h.id]) done++;
    }
    return { list, done, total, counted: !s.off.includes(list.code) };
  }).filter((t) => t.total > 0);
}

/** "your 8th Wainwright": how many of a list are done, this one included. */
export function nth(s: Summits, list: HillList): number {
  let n = 0;
  for (const id of Object.keys(s.done)) if ((hillById(Number(id))?.lists ?? 0) & list.bit) n++;
  return n;
}

export const ordinal = (n: number): string => {
  const t = n % 100;
  return `${n}${t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};
