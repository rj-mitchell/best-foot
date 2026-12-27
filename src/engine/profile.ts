/**
 * The walking profile: decides whether a way may be walked, what kind of
 * ground it is, and how much the router should like it.
 */
import type { Kind } from './types';

export interface WayClass {
  kind: Kind;
  /** Cost multiplier applied to length; lower is more attractive. */
  factor: number;
  /** A recorded public right of way, permissive path, or explicitly foot-accessible. */
  rightOfWay: boolean;
  /** A track or service road with no recorded right for walkers — may be private. */
  unverified: boolean;
  /** Hard going: sac_scale beyond ordinary hill walking. */
  demanding: boolean;
}

/** The lowest any way's own factor goes… */
const WAY_MIN = 0.8;
/** …and the lowest any stretch can cost per metre once scenery is counted too (see Graph.build). */
export const MIN_FACTOR = 0.5;

const FOOT_OK = new Set(['yes', 'designated', 'permissive', 'public', 'official']);
const BLOCKED = new Set(['no', 'private', 'customers', 'delivery', 'agricultural', 'forestry', 'military']);

/**
 * How much longer a metre of each class of road feels than a metre of
 * footpath, with no pavement. The busier and faster the traffic, the worse.
 */
const ROAD_FACTOR: Record<string, number> = {
  living_street: 1.2,
  residential: 1.5,
  unclassified: 1.8,
  road: 1.9,
  tertiary: 3,
  secondary: 5,
  primary: 8,
  trunk: 12,
};

/** A pavement makes a road safe, not quiet: it takes off less the busier the road. */
const paved = (base: number) => Math.max(1.3, base * 0.55 + 0.35);


function hasSidewalk(t: Record<string, string>): boolean {
  const s = t.sidewalk;
  if (s && s !== 'no' && s !== 'none' && s !== 'separate') return true;
  for (const k of ['sidewalk:left', 'sidewalk:right', 'sidewalk:both']) {
    const v = t[k];
    if (v && v !== 'no' && v !== 'none' && v !== 'separate') return true;
  }
  return false;
}

/** Classify a way for walking. Returns null if it must not be used. */
export function classifyWay(tags: Record<string, string>, onWaymarkedRoute: boolean): WayClass | null {
  const hw = (tags.highway ?? '').replace(/_link$/, '');
  const foot = tags.foot;
  const access = tags.access;
  const designation = tags.designation ?? '';
  const publicDesignation =
    /^(public_|restricted_byway|byway|permissive_|core_path|access_land|unclassified_(highway|county_road))/.test(
      designation,
    );
  const footAllowed = (foot !== undefined && FOOT_OK.has(foot)) || publicDesignation;

  if (foot !== undefined && BLOCKED.has(foot) && !publicDesignation) return null;
  if (access !== undefined && BLOCKED.has(access) && !footAllowed) return null;
  if (tags.motorroad === 'yes') return null;
  const sac = tags.sac_scale ?? '';
  if (sac === 'demanding_alpine_hiking' || sac === 'difficult_alpine_hiking') return null;

  const rightOfWay = footAllowed || access === 'yes' || access === 'permissive';
  const known = rightOfWay || onWaymarkedRoute;
  let kind: Kind;
  let factor: number;
  let unverified = false;

  switch (hw) {
    case 'path':
    case 'footway':
    case 'bridleway':
    case 'pedestrian':
      kind = 'path';
      factor = 1;
      if (known) factor = 0.88;
      break;
    case 'steps':
      kind = 'path';
      factor = 1.1;
      break;
    case 'cycleway':
      kind = 'path';
      factor = known ? 1 : 1.15;
      break;
    case 'track':
      kind = 'track';
      if (known) factor = 0.92;
      else {
        factor = 1.3;
        unverified = true;
      }
      break;
    case 'service':
      kind = 'lane';
      if (known) factor = 1.2;
      else {
        factor = 2;
        unverified = true;
      }
      break;
    default: {
      const base = ROAD_FACTOR[hw];
      if (base === undefined) return null;
      kind = hw === 'tertiary' || hw === 'secondary' || hw === 'primary' || hw === 'trunk' ? 'road' : 'lane';
      factor = base;
      if (hasSidewalk(tags)) factor = paved(base);
      else if (hw === 'trunk' && !footAllowed) factor *= 2;
    }
  }

  if (onWaymarkedRoute) factor *= kind === 'path' || kind === 'track' ? 0.92 : 0.8;

  let demanding = false;
  if (sac === 'demanding_mountain_hiking') {
    factor *= 1.4;
    demanding = true;
  } else if (sac === 'alpine_hiking') {
    factor *= 3;
    demanding = true;
  }
  const vis = tags.trail_visibility;
  if (vis === 'bad' || vis === 'horrible' || vis === 'no') factor *= 1.35;
  if (tags.ford === 'yes') factor *= 1.25;
  if (foot === 'discouraged') factor *= 2;

  return { kind, factor: Math.max(WAY_MIN, factor), rightOfWay, unverified, demanding };
}
