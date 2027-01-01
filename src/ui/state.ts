/** Settings kept between visits. */
import type { LatLon } from '../engine/geo';
import type { HillWish, Like, StopWish } from '../engine/planner';
import type { Mode, Surface } from '../engine/profile';
import type { BaseMap } from './map';
import type { Units } from './format';

export interface Settings {
  units: Units;
  /** Out for a walk or a run. Each keeps its own distance, time and pace. */
  mode: Mode;
  paceKmh: number;
  /** Running speed on the flat, km/h (shown as minutes per kilometre or mile). */
  runPaceKmh: number;
  runKm: number;
  runHours: number;
  /** What a run should be on: trails, tarmac, or either. */
  surface: Surface;
  /** Keep to lit streets and paths, for going out after dark. */
  lit: boolean;
  base: BaseMap;
  showTrails: boolean;
  showWaymarked: boolean;
  /** Shade England's open access land on the map. */
  showAccess: boolean;
  /** Mark the summits on the hill lists on the map. */
  showHills: boolean;
  /** …those on these lists, by their codes (see HILL_LISTS). */
  hillLists: string[];
  targetKind: 'distance' | 'time';
  km: number;
  hours: number;
  loops: boolean;
  linear: boolean;
  /** Build walks around a stop for a drink or a bite. */
  stop: StopWish;
  /** Lean towards flatter or hillier walks. */
  hills: HillWish;
  /** What the walker is after: water, a summit, woods, history. */
  likes: Like[];
  /** A dog is coming too. */
  dog: boolean;
  start: (LatLon & { label: string }) | null;
  /** Speak turns and warnings aloud while following a walk. */
  voice: boolean;
}

const DEFAULTS: Settings = {
  units: 'km',
  mode: 'walk',
  paceKmh: 4.5,
  runPaceKmh: 10,
  runKm: 5,
  runHours: 0.5,
  surface: 'any',
  lit: false,
  base: 'outdoor',
  showTrails: true,
  showWaymarked: true,
  showAccess: false,
  showHills: true,
  // Not the Nuttalls: nearly every one that is not a Hewitt too is a bump on the side of one.
  hillLists: ['M', 'C', 'W', 'G', 'D', 'Hew', 'Ma'],
  targetKind: 'distance',
  km: 8,
  hours: 2,
  loops: true,
  linear: true,
  stop: 'none',
  hills: 'any',
  likes: [],
  dog: false,
  start: null,
  voice: true,
};

const KEY = 'trails.settings.v1';
const KNOWN_LIKES: Like[] = ['water', 'summit', 'woods', 'history', 'oldpub'];

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
    // A wish an earlier version offered and this one does not is let go of.
    s.likes = (Array.isArray(s.likes) ? s.likes : []).filter((l) => KNOWN_LIKES.includes(l));
    return s;
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private browsing: settings just won't persist */
  }
}

/** The speed, distance and time in force: the walker's or the runner's. */
export const paceOf = (s: Settings): number => (s.mode === 'run' ? s.runPaceKmh : s.paceKmh);
export const kmOf = (s: Settings): number => (s.mode === 'run' ? s.runKm : s.km);
export const hoursOf = (s: Settings): number => (s.mode === 'run' ? s.runHours : s.hours);
/** Who routes are for, as the engine wants it said. */
export const goingOf = (s: Settings) => ({ mode: s.mode, surface: s.surface, lit: s.lit, dog: s.dog });

/**
 * Running paces to choose from, in whole and half minutes to the kilometre or to the mile,
 * slowest first: 8:00 to 3:30 a kilometre, 13:00 to 5:30 a mile.
 */
export function runPaces(units: Units): { label: string; kmh: number }[] {
  const per = units === 'mi' ? 1.609344 : 1;
  const [from, to] = units === 'mi' ? [780, 330] : [480, 210];
  const out: { label: string; kmh: number }[] = [];
  for (let sec = from; sec >= to; sec -= 30) {
    out.push({ label: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} a ${units === 'mi' ? 'mile' : 'km'}`, kmh: (3600 / sec) * per });
  }
  return out;
}

/** Distances runners ask for by name. */
export const RUN_DISTANCES: { label: string; km: number }[] = [
  { label: '5K', km: 5 },
  { label: '10K', km: 10 },
  { label: 'Half marathon', km: 21.1 },
];

export const PACES: { label: string; kmh: number }[] = [
  { label: 'Leisurely', kmh: 3.5 },
  { label: 'Steady', kmh: 4.5 },
  { label: 'Brisk', kmh: 5.5 },
];
