/**
 * The walking profile: decides whether a way may be walked, what kind of
 * ground it is, and how much the router should like it.
 */
import type { Kind } from './types';

/** On foot at a walk, or at a run. */
export type Mode = 'walk' | 'run';
/** What a runner wants underfoot: paths and trails, tarmac, or whatever makes the best route. */
export type Surface = 'any' | 'trail' | 'road';

/**
 * Who the route is for. Set for each search (see setGoing), and read wherever a way is costed
 * or a route scored: a runner minds steps, stiles and rough ground far more than a walker does,
 * may want tarmac where a walker wants a field path, and has no objection to a quiet street.
 */
export interface Going {
  mode: Mode;
  /** Only heeded at a run. */
  surface: Surface;
  /** Keep to streets and paths with lighting, for going out after dark. */
  lit: boolean;
  /** A dog is coming: a stile is something to be lifted over. */
  dog: boolean;
}
export const going: Going = { mode: 'walk', surface: 'any', lit: false, dog: false };

/** Say who the next routes are for. Returns a short key that differs whenever the costs of ways would. */
export function setGoing(g: Partial<Going> = {}): string {
  going.mode = g.mode === 'run' ? 'run' : 'walk';
  going.surface = going.mode === 'run' ? (g.surface ?? 'any') : 'any';
  going.lit = !!g.lit;
  going.dog = !!g.dog;
  return `${going.mode}:${going.surface}:${going.lit ? 'lit' : ''}:${going.dog ? 'dog' : ''}`;
}

/** What is underfoot: sealed and hard, firm (a made-up path, a good track), soft (earth and grass) or rough (mud, sand, rock). */
export type Ground = 'hard' | 'firm' | 'soft' | 'rough';

const HARD = /^(asphalt|concrete(:plates|:lanes)?|paving_stones|paved|sett|chipseal|metal|tartan|bricks?)$/;
const FIRM = /^(compacted|fine_gravel)$/;
const ROUGH = /^(mud|sand|rock|pebblestone|cobblestone|unhewn_cobblestone|stepping_stones)$/;

/** What a way is like underfoot, from what the map records of it and otherwise from what kind of way it is. */
export function groundOf(tags: Record<string, string>): Ground {
  const s = tags.surface;
  if (s) return HARD.test(s) ? 'hard' : FIRM.test(s) ? 'firm' : ROUGH.test(s) ? 'rough' : 'soft';
  const hw = tags.highway ?? '';
  if (hw === 'track') {
    const t = tags.tracktype;
    return t === 'grade1' ? 'hard' : t === 'grade3' || t === 'grade4' || t === 'grade5' ? 'soft' : 'firm';
  }
  // A path or bridleway nobody has described is earth; anything else nobody has described is tarmac.
  return hw === 'path' || hw === 'bridleway' ? 'soft' : 'hard';
}

/** Whether a way has lighting, where the map says either way. */
export function litOf(tags: Record<string, string>): boolean | undefined {
  const v = tags.lit;
  if (!v) return undefined;
  return v !== 'no' && v !== 'disused';
}

/** What each stile and kissing gate costs, in metres of path, to whoever is going (see Going). */
export function barrierCost(stiles: number, gates: number): number {
  if (!stiles && !gates) return 0;
  // At a run each one is a stop and a restart. With a dog, a stile may mean lifting it over.
  return (going.mode === 'run' ? 60 * stiles + 20 * gates : 0) + (going.dog ? 80 * stiles : 0);
}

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
  /** What it is like underfoot. */
  ground: Ground;
  /** A flight of steps. */
  steps: boolean;
  /** Has lighting (true), is known to have none (false), or the map does not say. */
  lit?: boolean;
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
 *
 * A minor road through the country (tertiary) is set just above what it costs
 * to go back along a path already walked (REUSE in suggest.ts), so that a walk
 * returns the way it came sooner than along a road with traffic and no
 * pavement; quiet lanes and streets are below it, and are taken to make a
 * round of it. Tried against thirteen well-known walks, that took a fifth off
 * the road walking suggested and added no retracing.
 */
const ROAD_FACTOR: Record<string, number> = {
  living_street: 1.2,
  residential: 1.45,
  unclassified: 1.7,
  road: 1.8,
  tertiary: 3.3,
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
  const run = going.mode === 'run';
  const ground = groundOf(tags);
  /** A road with a pavement, or a street taken to have one. */
  let pavement = false;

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
      // A flight of steps breaks a runner's stride going up and is no place to hurry going down.
      factor = run ? 4 : 1.1;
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
      if (hasSidewalk(tags) || (street && !noSidewalk(tags))) {
        factor = paved(base);
        pavement = true;
      } else if (street) factor = Math.max(1.3, base * 0.75);
      else if (hw === 'trunk' && !footAllowed) factor *= 2;
      // A runner is on a street for the going, not the view: a quiet one, or a pavement beside a
      // busier one, is no hardship. How much of the walker's dislike is left depends on what was
      // asked for. (Never on a road with traffic and no pavement: that is as bad at any speed.)
      if (run && going.surface !== 'trail' && (kind === 'lane' || pavement)) {
        const left = going.surface === 'road' ? (kind === 'lane' ? 0.35 : 0.6) : kind === 'lane' ? 0.7 : 0.85;
        factor = 1 + (factor - 1) * left;
      }
    }
  }

  if (run && hw !== 'steps') {
    // Underfoot, for a runner who asked for tarmac, for trails, or did not say.
    const by: Record<Surface, Record<Ground, number>> = {
      road: { hard: kind === 'path' ? 0.85 : 1, firm: 1.05, soft: 1.7, rough: 2.4 },
      trail: { hard: kind === 'path' || kind === 'track' ? 1.2 : 1, firm: 1, soft: 1, rough: 1.5 },
      any: { hard: 1, firm: 1, soft: 1.05, rough: 1.8 },
    };
    factor *= by[going.surface][ground];
  }

  if (onWaymarkedRoute) factor *= kind === 'path' || kind === 'track' ? 0.92 : 0.8;

  let demanding = false;
  if (sac === 'demanding_mountain_hiking') {
    factor *= run ? 2.4 : 1.4;
    demanding = true;
  } else if (sac === 'alpine_hiking') {
    factor *= run ? 6 : 3;
    demanding = true;
  }
  const vis = tags.trail_visibility;
  if (vis === 'bad' || vis === 'horrible' || vis === 'no') factor *= run ? 1.7 : 1.35;
  if (tags.ford === 'yes') factor *= run ? 2 : 1.25;
  if (foot === 'discouraged') factor *= 2;
  if (paid) factor *= PAID;

  const lit = litOf(tags);
  if (going.lit && lit !== true) {
    // Lighting is recorded for a minority of streets. Where the map is silent, a street among
    // houses very likely has it and a path across a field very likely has not.
    const street = hw === 'residential' || hw === 'living_street' || hw === 'pedestrian' || pavement;
    factor *= lit === undefined && street ? 1.35 : 3;
  }

  return { kind, factor: Math.max(WAY_MIN, factor), rightOfWay, unverified, demanding, paid, ground, steps: hw === 'steps', ...(lit === undefined ? {} : { lit }) };
}
