/**
 * Walks that have been walked: what was recorded on the way round, and what
 * the walker made of it afterwards. Kept on this device only, and used for
 * nothing but showing it back: a rating does not change what is suggested.
 */
import { fastDist } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { keyOf } from './saved';

/** A walk in progress: where the walker has actually been. */
export interface Track {
  /** The walk being followed (see keyOf). */
  key: string;
  /** When the first position came in, ms. */
  started: number;
  /** When the latest did. */
  latest: number;
  /** Flat lat/lon of the points kept. */
  pts: number[];
  /** Metres between them, summed. */
  walked: number;
  /** Fixes in a row that were too far from the last point kept to be believed. */
  leaps?: number;
}

export interface DoneWalk {
  id: string;
  key: string;
  title: string;
  /** When it was finished, ms. */
  at: number;
  /** Metres actually covered, and how long it took. */
  walked: number;
  seconds: number;
  /** The walk's own length. */
  planned: number;
  /** One to five stars; 0 for not rated. */
  rating: number;
  note: string;
  /** It was a run, not a walk. */
  run?: boolean;
  /** The walk itself, so it can be opened again (kept for the most recent ones only). */
  route?: RouteResult;
  /** Where the walker went: flat lat/lon. */
  track?: number[];
}

const TRACK_KEY = 'trails.track.v1';
const DONE_KEY = 'trails.done.v1';
/** A point is kept when it is this far from the last one kept… */
const STEP = 12;
/** …unless the fix is vaguer than this, when it is not kept at all. */
const VAGUE = 35;
/** A jump faster than this between fixes is the GPS, not the walker (m/s). */
const TOO_FAST = 8;
const MAX_DONE = 200;
/** How many of the latest keep the whole walk and the track; older ones keep the summary. */
const MAX_FULL = 25;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function newTrack(route: RouteResult, now: number): Track {
  return { key: keyOf(route), started: now, latest: now, pts: [], walked: 0 };
}

/** Add a position fix to the track. Returns true if it was kept. */
export function addFix(t: Track, lat: number, lon: number, accuracy: number, now: number): boolean {
  if (accuracy > VAGUE) return false;
  const n = t.pts.length;
  if (n) {
    const d = fastDist(t.pts[n - 2], t.pts[n - 1], lat, lon);
    if (d < STEP) return false;
    if (d / Math.max(1, (now - t.latest) / 1000) > TOO_FAST) {
      // One leap is the GPS. Three in a row is the walker really being somewhere else: the last
      // point was the wrong one (a stale first fix), or the app was shut for a stretch. The track
      // picks up from here, and the leap is not counted as walked.
      t.leaps = (t.leaps ?? 0) + 1;
      if (t.leaps < 3) return false;
      if (n === 2) t.pts.length = 0;
    } else {
      t.walked += d;
    }
    t.leaps = 0;
  } else if (!t.pts.length) {
    t.started = now;
  }
  t.pts.push(Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5);
  t.latest = now;
  return true;
}

/** Keep the track being recorded, so that closing the app half way does not lose it. */
export function storeTrack(t: Track | null): void {
  if (t) write(TRACK_KEY, t);
  else {
    try {
      localStorage.removeItem(TRACK_KEY);
    } catch {
      /* nothing to remove */
    }
  }
}

/** The track being recorded for this walk when the app was last open, if that was today. */
export function resumeTrack(route: RouteResult, now: number): Track | null {
  const t = read<Track | null>(TRACK_KEY, null);
  return t && t.key === keyOf(route) && Array.isArray(t.pts) && now - t.latest < 12 * 3600 * 1000 ? t : null;
}

export function loadDone(): DoneWalk[] {
  const list = read<DoneWalk[]>(DONE_KEY, []);
  return Array.isArray(list) ? list.filter((d) => d && typeof d.title === 'string' && typeof d.at === 'number') : [];
}

function store(list: DoneWalk[]): DoneWalk[] | null {
  // Only the latest keep their full detail: the rest would fill the device's small store.
  const next = list.slice(0, MAX_DONE).map((d, i) => (i < MAX_FULL ? d : { ...d, route: undefined, track: undefined }));
  if (write(DONE_KEY, next)) return next;
  // No room: let go of the detail and keep the record.
  const bare = next.map((d, i) => (i < 5 ? d : { ...d, route: undefined, track: undefined }));
  return write(DONE_KEY, bare) ? bare : null;
}

/** A finished walk, from the route followed and the track recorded. */
export function finish(route: RouteResult, t: Track, rating: number, note: string): DoneWalk {
  const round = (x: number) => Math.round(x * 1e5) / 1e5;
  return {
    id: `d${t.latest}`,
    key: t.key,
    title: route.title,
    at: t.latest,
    walked: Math.round(t.walked),
    seconds: Math.round((t.latest - t.started) / 1000),
    planned: Math.round(route.length),
    rating,
    note: note.trim().slice(0, 500),
    ...(route.mode === 'run' ? { run: true } : {}),
    route: { ...route, id: `d${t.latest}`, coords: route.coords.map(round), transit: undefined },
    track: t.pts,
  };
}

/** Add to the list (newest first). Null if the device would not store it. */
export function addDone(list: DoneWalk[], d: DoneWalk): DoneWalk[] | null {
  return store([d, ...list.filter((x) => x.id !== d.id)]);
}

export function updateDone(list: DoneWalk[], id: string, patch: Partial<Pick<DoneWalk, 'rating' | 'note'>>): DoneWalk[] {
  return store(list.map((d) => (d.id === id ? { ...d, ...patch } : d))) ?? list;
}

export function removeDone(list: DoneWalk[], id: string): DoneWalk[] {
  return store(list.filter((d) => d.id !== id)) ?? list;
}

/** The last time this walk was done, if it has been. */
export function doneBefore(list: DoneWalk[], route: RouteResult): DoneWalk | undefined {
  const key = keyOf(route);
  return list.find((d) => d.key === key);
}
