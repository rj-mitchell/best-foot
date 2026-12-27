/** Settings kept between visits. */
import type { LatLon } from '../engine/geo';
import type { HillWish, Like, StopWish } from '../engine/planner';
import type { BaseMap } from './map';
import type { Units } from './format';

export interface Settings {
  units: Units;
  paceKmh: number;
  base: BaseMap;
  showTrails: boolean;
  showWaymarked: boolean;
  /** Shade England's open access land on the map. */
  showAccess: boolean;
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
  paceKmh: 4.5,
  base: 'outdoor',
  showTrails: true,
  showWaymarked: true,
  showAccess: false,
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

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULTS;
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

export const PACES: { label: string; kmh: number }[] = [
  { label: 'Leisurely', kmh: 3.5 },
  { label: 'Steady', kmh: 4.5 },
  { label: 'Brisk', kmh: 5.5 },
];
