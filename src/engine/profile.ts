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
  /** A path open to paying visitors only (a waterfall trail, the grounds of a house). */
  paid: boolean;
}

/** The lowest any way's own factor goes… */
const WAY_MIN = 0.8;
/** …and the lowest any stretch can cost per metre once scenery is counted too (see Graph.build). */
export const MIN_FACTOR = 0.5;

const FOOT_OK = new Set(['yes', 'designated', 'permissive', 'public', 'official']);
const BLOCKED = new Set(['no', 'private', 'customers', 'delivery', 'agricultural', 'forestry', 'military']);

/**
 * How much longer a metre of each class of road feels than a metre of
 * footpath, with no pavement: in effect, how far round by path a walker would
 * go to avoid it. The busier and faster the traffic, the worse. (Larger
 * numbers were tried and sent walks 5 km round to avoid 1 km of quiet B-road.)
 */
const ROAD_FACTOR: Record<string, number> = {
  living_street: 1.2,
  residential: 1.45,
  unclassified: 1.7,
  road: 1.8,
  tertiary: 2.6,
  secondary: 3.8,
  primary: 5.5,
  trunk: 9,
};

/** A pavement makes a road safe, not quiet: it takes off less the busier the road. */
const paved = (base: number) => Math.max(1.3, base * 0.5 + 0.35);

/** A speed limit as mapped ("30 mph", or plain km/h), in mph; Infinity if there is none to read. */
function mph(v: string | undefined): number {
  const m = /^(\d+)\s*(mph)?$/.exec(v ?? '');
  return m ? (m[2] ? Number(m[1]) : Number(m[1]) / 1.609) : Infinity;
}


function hasSidewalk(t: Record<string, string>): boolean {
  // "separate" means the pavement is drawn as a path of its own. Those are not
  // fetched (they would count as footpaths), so the road stands in for them.
  for (const k of ['sidewalk', 'sidewalk:left', 'sidewalk:right', 'sidewalk:both']) {
    const v = t[k];
    if (v && v !== 'no' && v !== 'none') return true;
  }
  return false;
}

/** Whether the map says outright that a road has no pavement. */
function noSidewalk(t: Record<string, string>): boolean {
  return t.sidewalk === 'no' || t.sidewalk === 'none' || t['sidewalk:both'] === 'no';
}

/**
 * Classify a way for walking. Returns null if it must not be used.
 * `builtUp` says the way is in a town or village, where a road is a street
 * whether or not anyone has recorded its pavement.
 */
/**
 * How much longer a metre of path for paying visitors counts than a public
 * one. Nobody pays to get in just to come out the other side, so this is high
 * enough to send a walk round the outside of an abbey's grounds, and still
 * lets a route reach somewhere that can be reached no other way. (A walk that
 * is mostly such paths, a waterfall trail, is planned without it: see
 * Graph.paidOpen.)
 */
export const PAID = 6;

export function classifyWay(tags: Record<string, string>, onWaymarkedRoute: boolean, builtUp = false, roam = false): WayClass | null {
  const hw = (tags.highway ?? '').replace(/_link$/, '');
  const foot = tags.foot;
  const access = tags.access;
  const designation = tags.designation ?? '';
  const publicDesignation =
    /^(public_|restricted_byway|byway|permissive_|core_path|access_land|unclassified_(highway|county_road))/.test(
      designation,
    );
  const footAllowed = (foot !== undefined && FOOT_OK.has(foot)) || publicDesignation;

  // Paths for paying visitors are walks in their own right (Ingleton's waterfalls): allowed, and said to be so.
  // Drives and yards for customers are not.
  const paid =
    /^(path|footway|steps|bridleway|pedestrian)$/.test(hw) &&
    !footAllowed &&
    (foot === 'customers' || (access === 'customers' && foot === undefined));
  if (!paid) {
    if (foot !== undefined && BLOCKED.has(foot) && !publicDesignation) return null;
    if (access !== undefined && BLOCKED.has(access) && !footAllowed) return null;
  }
  if (tags.motorroad === 'yes') return null;
  const sac = tags.sac_scale ?? '';
  if (sac === 'demanding_alpine_hiking' || sac === 'difficult_alpine_hiking') return null;

  // In Scotland (`roam`) there is a right of responsible access to most land, so a path or a
  // track needs nobody to have recorded a right of way: one not marked private is as good as a
  // public footpath is in England. (Not drives and yards: the right stops at people's houses.)
  const free = roam && /^(path|footway|bridleway|pedestrian|steps|cycleway|track)$/.test(hw);
  const rightOfWay = footAllowed || access === 'yes' || access === 'permissive' || free;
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
      // Pavements are recorded for a minority of streets: where traffic is slow or there are houses about, assume one.
      const street = builtUp || mph(tags.maxspeed) <= 30;
      if (hasSidewalk(tags) || (street && !noSidewalk(tags))) factor = paved(base);
      else if (street) factor = Math.max(1.3, base * 0.75);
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
  if (paid) factor *= PAID;

  return { kind, factor: Math.max(WAY_MIN, factor), rightOfWay, unverified, demanding, paid };
}
