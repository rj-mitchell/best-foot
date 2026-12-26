/** Walks kept on this device, so a route planned at home is still there on the hill. */
import type { RouteResult } from '../engine/planner';

export interface SavedWalk {
  /** Identifies the walk whichever search it came from. */
  key: string;
  savedAt: number;
  route: RouteResult;
}

const KEY = 'trails.saved.v1';
const LAST_KEY = 'trails.last.v1';
const MAX_SAVED = 30;

export const keyOf = (r: RouteResult): string => `${r.title}|${Math.round(r.length)}|${r.coords[0].toFixed(4)},${r.coords[1].toFixed(4)}`;

/** A copy small enough to store: metre-precision coordinates, no day-specific timetable. */
function slim(r: RouteResult, id: string): RouteResult {
  const round = (x: number) => Math.round(x * 1e5) / 1e5;
  return {
    ...r,
    id,
    coords: r.coords.map(round),
    profile: r.profile ? { dist: r.profile.dist.map(Math.round), ele: r.profile.ele.map((e) => Math.round(e * 10) / 10) } : null,
    transit: undefined,
  };
}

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

export function loadSaved(): SavedWalk[] {
  const list = read<SavedWalk[]>(KEY, []);
  return Array.isArray(list) ? list.filter((s) => s && s.route && Array.isArray(s.route.coords)) : [];
}

/** Add a walk to the saved list (newest first). Returns the new list, or null if the device refused to store it. */
export function addSaved(list: SavedWalk[], r: RouteResult): SavedWalk[] | null {
  const key = keyOf(r);
  const entry: SavedWalk = { key, savedAt: Date.now(), route: slim(r, `s${Date.now()}`) };
  const next = [entry, ...list.filter((s) => s.key !== key)].slice(0, MAX_SAVED);
  return write(KEY, next) ? next : null;
}

export function removeSaved(list: SavedWalk[], key: string): SavedWalk[] {
  const next = list.filter((s) => s.key !== key);
  write(KEY, next);
  return next;
}

/** Remember the walk being followed, so it can be picked up again if the app is closed part-way. */
export function rememberLast(r: RouteResult): void {
  write(LAST_KEY, { at: Date.now(), route: slim(r, 'last') });
}

/** The walk last being followed, if that was within the past day. */
export function loadLast(): RouteResult | null {
  const last = read<{ at: number; route: RouteResult } | null>(LAST_KEY, null);
  return last && last.route && Date.now() - last.at < 24 * 3600 * 1000 ? last.route : null;
}

export function forgetLast(): void {
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {
    /* nothing to forget */
  }
}
