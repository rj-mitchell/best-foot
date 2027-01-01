/**
 * Ties the engine together: loads map data, finds and scores walks, measures
 * climb and time, and looks up public transport for one-way routes.
 */
import { isOldPub, pastOf, prizeOf } from './pub-past';
import { hillFor } from './hills';
import { storiedAlong } from './storied';
import { bboxAround, bboxOfPoints, bearing, fastDist, inBritishIsles, projectOnSegment, tileKey, tilesForBBox, type BBox, type LatLon, type Tile } from './geo';
import { directionLean, finerLean, finerReason, FINER_WEIGHT, turnRound, type Finer, type Reason } from './direction';
import { waypointsAlong } from './trace';
import { describeWalk, type Mark, type Turn } from './turns';
import { Elevation, highGround, profileOf, valleyFloor, walkingMinutes } from './elevation';
import { openAt } from './hours';
import { Graph } from './graph';
import { going, setGoing, type Going, type Ground, type Mode, type Surface } from './profile';
import { TILE_ZOOM, TileStore, type FetchLike } from './osm';
import { hazardsOf, joinWalks, shortestPath, walkCoords, walkStats, type Hazard, type Walk, type WalkStats } from './route';
import { isNamedLand, type LandCrossed, type ScenicLengths, type WaterBeside } from './scenic';
import {
  fameOf,
  findHighlights,
  generateLinear,
  goalOf,
  interestOf,
  generateLoops,
  lapsOf,
  overlap,
  pickDiverse,
  rescore,
  type Candidate,
  type Highlight,
  type Shape,
} from './suggest';
import { dayTimetable, discomfort, nextMorning, reachableStops, ukDayOf, type ReachableStop, type ServiceSummary, type TransitInfo } from './transit';
import { whyWalk } from './why';
import { isRefreshment, type Kind, type Poi, type PoiKind, type Progress, type TileData } from './types';

export interface SuggestRequest {
  start: LatLon;
  target: { kind: 'distance'; meters: number } | { kind: 'time'; minutes: number };
  /** Offer circular walks. */
  loops: boolean;
  /** Offer one-way walks with public transport back. */
  linear: boolean;
  /** Flat walking speed in km/h. */
  paceKmh: number;
  /** When the walk starts (ISO). Used to read the right day's timetable. */
  depart: string;
  /** Build walks around a stop for a drink or a bite partway round. */
  stop?: StopWish;
  /** Prefer flatter or hillier walks among those found. */
  hills?: HillWish;
  /** What the walker is after today: walks with more of these are found and put first. */
  likes?: Like[];
  /** A dog is coming: the stop for a break should be one that lets dogs in, and stiles are counted against a walk. */
  dog?: boolean;
  /** A walk (the default) or a run: see Going in profile.ts for what that changes. */
  mode?: Mode;
  /** For a run: trails, tarmac, or either. */
  surface?: Surface;
  /** Keep to streets and paths with lighting. */
  lit?: boolean;
}

export type StopWish = 'none' | 'pub' | 'cafe' | 'either';
export type HillWish = 'any' | 'gentle' | 'hilly';
export type Like = 'water' | 'summit' | 'woods' | 'history' | 'oldpub';

/** Roads a car, a bus or a taxi can bring you along. */
const DRIVABLE = /^(living_street|residential|unclassified|road|tertiary|secondary|primary|trunk)(_link)?$/;

/** A summit in its own right: the top of its hill, or one somebody has written about. */
export const isTop = (p: Poi): boolean => p.kind === 'peak' && !!p.name && ((p.dominance ?? 0) >= 700 || !!p.info?.wikipedia || !!hillFor(p));
/** Somewhere with a past worth going to see: a castle or a stone circle, not a milestone. */
const OLD = /^(castle|abbey|monastery|palace|fort|hillfort|stone_circle|battlefield|city_gate|cathedral|ruins|ruined_|archaeological_site|monument|manor|tower|windmill|watermill|aqueduct|folly|standing_stone|tumulus|megalith|high_cross|museum)/;
export const isOld = (p: Poi): boolean =>
  !!p.name &&
  interestOf(p) >= 0.6 &&
  // (Castlerigg Stone Circle is on the map as a named spot, with its period noted: the kind alone does not say.)
  (p.kind === 'historic' || p.kind === 'church' || OLD.test(p.sub ?? '') || Object.keys(p.info ?? {}).some((k) => k.startsWith('historic')));

/**
 * How well a walk gives what was asked for, from 0 to 1 for each thing asked: half the walk by
 * water, a proper summit, half of it in woods, two or three old places, a pub with a past.
 */
export function likedBy(like: Like, c: { stats: { length: number; scenic: { coast: number; water: number; wood: number } }; highlights: Highlight[]; coords?: ArrayLike<number> }): number {
  const L = c.stats.length || 1;
  switch (like) {
    case 'water':
      return Math.min(1, (c.stats.scenic.coast + c.stats.scenic.water) / L / 0.45 + (c.highlights.some((h) => h.kind === 'waterfall' && h.name) ? 0.25 : 0));
    case 'woods':
      return Math.min(1, c.stats.scenic.wood / L / 0.45);
    case 'summit': {
      let best = 0;
      for (const h of c.highlights) if (isTop(h)) best = Math.max(best, 0.6 + 0.4 * Math.min(1, (h.dominance ?? 0) / 3000));
      return best;
    }
    case 'history': {
      let sum = 0;
      for (const h of c.highlights) if (isOld(h)) sum += interestOf(h);
      // Ground with a story is history too, though nothing stands on it: a common fought for, a moor trespassed on.
      return Math.min(1, sum / 1.8 + (c.coords ? 0.6 * storiedAlong(c.coords) : 0));
    }
    case 'oldpub': {
      // One is enough, and the more of a past it has the better: a listed building will do, a starred interior is the thing.
      let best = 0;
      for (const h of c.highlights) if (isOldPub(h)) best = Math.max(best, pastOf(h));
      return best ? Math.min(1, 0.45 + 0.55 * best) : 0;
    }
  }
}

/** For telling the walker that what they asked for is not to be had here. */
const LIKE_LACK: Record<Like, string> = {
  water: 'spends much of its length beside water',
  summit: 'goes over a summit',
  woods: 'spends much of its length in woodland',
  history: 'passes much in the way of historic places',
  oldpub: 'passes a historic pub',
};

/** Somewhere to eat or drink close to where a walk ends. */
export interface NearbyPlace extends Poi {
  /** Metres from the end of the walk, in a straight line. */
  dist: number;
}

/** Somewhere people usually set off from. */
export interface StartPoint extends LatLon {
  kind: 'parking' | 'station';
  name: string;
  /** Metres from the point asked about. */
  distance: number;
  /** Whether parking is free, where the map says. */
  free?: boolean;
}

export interface RouteResult {
  id: string;
  title: string;
  shape: Shape | 'custom';
  /** Flat [lat, lon, …]. */
  coords: number[];
  length: number;
  minutes: number;
  ascent: number;
  descent: number;
  profile: { dist: number[]; ele: number[] } | null;
  byKind: Record<Kind, number>;
  rightOfWay: number;
  unverified: number;
  demanding: number;
  /** Metres on paths open to paying visitors only. Absent on walks saved by older versions. */
  paid?: number;
  /** Offered as the gentle one among hillier walks. */
  easier?: boolean;
  /** The junctions where the walk turns, for guidance while walking (see turns.ts). */
  turns?: Turn[];
  /** Things met on the way that confirm it is the right way: stiles, footbridges, roads crossed. */
  marks?: Mark[];
  /** Why a circular walk is suggested this way round, to finish the sentence "This way round so that …". */
  direction?: string;
  /**
   * For a one-way walk found by the next morning's timetable, nothing running back at the time
   * searched for: when it is planned to set off instead (ISO).
   */
  planFor?: string;
  /** "Why this walk?": what it is for and how it differs from the others offered with it (see why.ts). */
  why?: string;
  /** Planned as a run. Absent on walks, and on anything saved by older versions. */
  mode?: Mode;
  /** For a run of several laps of one circuit: how many. */
  laps?: number;
  /** Metres on each kind of ground: sealed, firm, soft and rough. */
  ground?: Record<Ground, number>;
  /** Metres of steps. */
  steps?: number;
  /** Stiles and kissing gates on the way, where the map records them. */
  stiles?: number;
  gates?: number;
  /** Metres recorded as lit, on a route planned to keep to lighting. */
  lit?: number;
  /** Metres that the tide covers (a causeway, a way over sand or mud flats): passable only at the right state of the tide. */
  tidal?: number;
  /** Metres across a military firing range or danger area: open on some days and closed on others. */
  range?: number;
  /** Where those stretches are, so that someone following the route can be told as they come to one. */
  hazards?: Hazard[];
  repeated: number;
  trails: { name: string; length: number }[];
  /** Metres beside water, on the coast, in woods, in open country, and somewhere grim. Absent on walks saved by older versions. */
  scenic?: ScenicLengths;
  /** Named rivers, lakes and beaches the walk runs beside for a fair way, longest first. */
  waters?: (WaterBeside & { at?: number })[];
  /** Named downs, commons, heaths, parks and woods it crosses for a fair way, longest first. Absent on walks saved by older versions. */
  lands?: (LandCrossed & { at?: number })[];
  highlights: Highlight[];
  start: LatLon;
  end: LatLon;
  /** The best place on the way for a break: a pub, café or restaurant partway round that should be open. */
  refreshment?: Highlight;
  /** Places to eat or drink within a few minutes of the end of the walk. */
  atFinish?: NearbyPlace[];
  /** For one-way walks: where the walk ends and how to get back. */
  endStop?: { name: string; lat: number; lon: number };
  transit?: TransitInfo | null;
}

export interface SuggestResponse {
  routes: RouteResult[];
  /** Things worth telling the user, e.g. why no one-way walks were found. */
  notes: string[];
}

/** The area circular walks of length `d` from `start` can reach. */
export const loopBox = (start: LatLon, d: number): BBox => bboxAround(start, Math.min(0.45 * d + 600, 15000));

export interface PlannerDeps {
  tiles: TileStore;
  elevation: Elevation;
  fetchFn?: FetchLike;
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function nearestPlace(pois: Poi[], p: LatLon, maxM: number): Poi | null {
  let best: Poi | null = null;
  let bd = maxM;
  for (const poi of pois) {
    if (poi.kind !== 'place' || !poi.name || poi.place === 'locality') continue;
    const d = fastDist(p.lat, p.lon, poi.lat, poi.lon);
    // Bigger places "win" from further away.
    const w = poi.place === 'city' || poi.place === 'town' ? 0.5 : poi.place === 'village' ? 0.75 : 1;
    if (d * w < bd) {
      bd = d * w;
      best = poi;
    }
  }
  return best;
}

const wants = (wish: StopWish, kind: PoiKind): boolean =>
  wish === 'pub' ? kind === 'pub' : wish === 'cafe' ? kind === 'cafe' : isRefreshment(kind);

const STOP_NAME: Record<StopWish, string> = { none: 'a pub or café', pub: 'a pub', cafe: 'a café', either: 'a pub or café' };

/** Whether the map says a pub keeps real ale or real cider, or brews its own beer. */
export function keepsAle(p: Poi): boolean {
  if (p.kind !== 'pub') return false;
  return [p.info?.real_ale, p.info?.real_cider, p.info?.microbrewery].some((v) => !!v && v !== 'no');
}

/**
 * The best place for a break on a walk: partway round (not in the first 30%,
 * nor right at the end of a circuit), and not known to be closed when the
 * walker would get there. Places with no hours on the map are assumed open.
 */
export function pickRefreshment(
  highlights: Highlight[],
  length: number,
  minutes: number,
  depart: Date,
  oneWay: boolean,
  wish: StopWish = 'none',
  dog = false,
  /** A historic pub was asked for: then one is the place to stop, if there is one anywhere near the middle. */
  oldpub = false,
): Highlight | null {
  const hi = oneWay ? 1 : 0.8;
  const ideal = oneWay ? 0.62 : 0.55;
  let best: Highlight | null = null;
  let bq = Infinity;
  for (const h of highlights) {
    if (!h.name || !wants(wish, h.kind)) continue;
    // With a dog along, somewhere that says no dogs is no stop at all.
    if (dog && h.dogs === false) continue;
    const f = h.at / length;
    // (Asked for a historic pub, one with a real past is worth stopping at early or late.)
    const wide = oldpub && pastOf(h) >= 0.55;
    if (f < (wide ? 0.15 : 0.3) || f > (wide ? Math.max(hi, 0.92) : hi)) continue;
    const open = openAt(h.hours, new Date(depart.getTime() + minutes * f * 60000));
    if (open && !open.open) continue;
    // Nearest the middle wins; known-open beats unknown, and a pub or café beats a restaurant.
    const q =
      Math.abs(f - ideal) +
      (open ? 0 : 0.08) +
      (h.kind === 'restaurant' && wish !== 'either' ? 0.15 : 0) +
      // Most places do not say either way: one that welcomes dogs is worth going a little out of the middle for.
      (dog && h.dogs !== true ? (h.kind === 'pub' ? 0.06 : 0.12) : 0) -
      // A pub the map says keeps real ale or cider, or brews its own, is worth a little further too;
      // one with a past is worth further still, the more of one the more (three stars from CAMRA
      // for its interior most of all); and so is one that has been CAMRA's pub of the year.
      (keepsAle(h) ? 0.05 : 0) -
      (oldpub ? 0.4 : 0.13) * pastOf(h) -
      (prizeOf(h) ? 0.08 : 0);
    if (q < bq) {
      bq = q;
      best = h;
    }
  }
  return best;
}

/** Named places to eat or drink within `maxM` of a point, nearest first. */
function placesNear(pois: Poi[], p: LatLon, maxM: number, max: number): NearbyPlace[] {
  const out: NearbyPlace[] = [];
  for (const poi of pois) {
    if (!isRefreshment(poi.kind) || !poi.name) continue;
    const dist = fastDist(p.lat, p.lon, poi.lat, poi.lon);
    if (dist <= maxM) out.push({ ...poi, dist });
  }
  return out.sort((a, b) => a.dist - b.dist).slice(0, max);
}

/** How well a feature names a walk; 0 means never use it. */
function nameRank(h: Highlight): number {
  const rank = kindRank(h);
  // What somebody has written an encyclopedia article about is what people know a walk by:
  // Malham Cove names the walk, not the barn beside the path. (Every village has one, so not those.)
  const known = (h.kind !== 'place' || h.place === 'locality') && h.info?.wikipedia;
  return rank > 0 && known ? rank + 1.5 : rank;
}

function kindRank(h: Highlight): number {
  switch (h.kind) {
    case 'peak':
      // The top of the hill before the shoulders on the way up it.
      return 6 + Math.min(2, (h.ele ?? 0) / 500) + Math.min(1, (h.dominance ?? 0) / 5000);
    case 'waterfall':
      return 5.5;
    case 'water': {
      const size = h.box ? fastDist(h.box[0], h.box[1], h.box[2], h.box[3]) : 0;
      return /basin|pond|reservoir no|lagoon|sewage/i.test(h.name ?? '') ? 0 : size > 900 ? 5.8 : 3.6;
    }
    case 'place':
      return h.place === 'village' || h.place === 'town' ? 4.6 : h.place === 'hamlet' ? 4.2 : h.place === 'locality' ? (h.info?.wikipedia ? 4.5 : 2.6) : 2;
    case 'historic':
      // A castle names a walk; a war memorial doesn't.
      // Nor does a ruined barn, when there is a crag or a waterfall to name it after.
      return h.sub === 'memorial' ? 0 : /barn|building|farm|boundary|milestone/.test(h.sub ?? '') ? 2.2 : 2.8 + 1.8 * Math.min(1, interestOf(h));
    case 'beach':
      return 5;
    case 'church':
      return h.sub === 'cathedral' ? 4.4 : 2.4;
    case 'feature':
      // Crags, caves and gorges are the landscape itself.
      return 3 + 2 * interestOf(h);
    case 'wood':
      return 3.4;
    case 'viewpoint':
      return 3.2;
    case 'attraction':
      return 2.2;
    default:
      return 0;
  }
}

/** Up to `n` distinct named features that best describe where a walk goes. */
/** A name without a note in brackets after it. */
const bare = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '');

function namedFeatures(c: { highlights: Highlight[]; length: number }, avoid: Set<string>, n: number): string[] {
  const picked = c.highlights
    // (A name of a letter or two is a slip of someone's keyboard, not somewhere to name a walk after.)
    .filter((h) => h.name && h.name.trim().length >= 3 && !avoid.has(h.name) && h.at > 0.08 * c.length && h.at < 0.94 * c.length)
    .map((h) => ({ h, rank: nameRank(h) }))
    .filter((p) => p.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  const names: Highlight[] = [];
  for (const p of picked) {
    if (names.length >= n) break;
    // (Compared as they will be printed: "Roundhay Castle (folly)" and "Roundhay Castle" are one name.)
    if (names.every((x) => bare(x.name!) !== bare(p.h.name!) && Math.abs(x.at - p.h.at) > 0.12 * c.length)) names.push(p.h);
  }
  return names.sort((a, b) => a.at - b.at).map((h) => bare(h.name!));
}

/** Trim the highlight list for display: no clutter from the town you start in. */
function tidyHighlights(list: Highlight[], length: number, oneWay: boolean, keep?: Highlight): Highlight[] {
  const edge = Math.min(700, 0.12 * length);
  const mid = (h: Highlight) => h.at > edge && (oneWay || h.at < length - edge);
  const seen = new Set<string>();
  const out: Highlight[] = [];
  let refreshments = 0;
  let shops = 0;
  let memorials = 0;
  let churches = 0;
  let lesser = 0;
  for (const h of list) {
    const key = `${h.kind}:${h.name ?? h.id}`;
    if (seen.has(key)) continue;
    if (keep && h.id === keep.id) {
      // The chosen stop always stays.
    } else if (isRefreshment(h.kind)) {
      // Eight is plenty, in a town; but a pub with a real past, or a prize, is not one of the crowd.
      const notable = pastOf(h) >= 0.55 || !!prizeOf(h);
      if (!h.name || !mid(h) || (refreshments >= 8 && !notable)) continue;
      if (!notable) refreshments++;
    } else if (h.kind === 'shop') {
      if (!mid(h) || shops >= 3) continue;
      shops++;
    } else if (h.kind === 'toilets' || h.kind === 'parking' || h.kind === 'tap' || h.kind === 'picnic') {
      if (out.some((o) => o.kind === h.kind && Math.abs(o.at - h.at) < 1500)) continue;
    } else if (!h.name) continue;
    else if (h.kind === 'water' && nameRank(h) === 0) continue;
    // Lesser sights are for the walk itself, not the streets you set off through; and two memorials is plenty.
    else if (interestOf(h) > 0 && interestOf(h) < 0.5 && (!mid(h) || ++lesser > 6)) continue;
    else if (h.sub === 'memorial' && ++memorials > 2) continue;
    else if (h.kind === 'church' && interestOf(h) < 0.5 && ++churches > 3) continue;
    // Villages and hamlets on the way are worth listing; field names and the town you start in are not.
    else if (h.kind === 'place' && (h.place === 'locality' || h.place === 'suburb' || !mid(h))) continue;
    seen.add(key);
    out.push(h);
  }
  return out;
}

function listNames(names: string[]): string {
  return names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function titleFor(
  shape: Shape,
  highlights: Highlight[],
  stats: { length: number; trails: { name: string; length: number }[]; waters?: WaterBeside[]; lands?: LandCrossed[] },
  coords: number[],
  startName: string | null,
  endName: string | null,
  /** Feature names already used by other titles in this list, to keep titles distinct. */
  used: Set<string> = new Set(),
): string {
  const avoid = new Set<string>([startName ?? '', endName ?? '']);
  let feats = namedFeatures({ highlights, length: stats.length }, avoid, 2);
  if (feats.length && feats.every((f) => used.has(f))) {
    // Another walk already carries these names: describe this one by what is different about it.
    const fresh = namedFeatures({ highlights, length: stats.length }, new Set([...avoid, ...used]), 1);
    if (fresh.length) feats = [feats[0], fresh[0]];
  }
  // Country crossed for a good part of the walk is where the walk is: Epsom Downs, Ilkley Moor.
  const land = stats.lands?.find((l) => l.length >= Math.max(1500, 0.2 * stats.length) && !avoid.has(l.name) && isNamedLand(l.name));
  // (Not beside the fell of the same name that stands on it: "Wansfell and Wansfell".)
  const base = (s: string) => s.replace(/\s*\([^)]*\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const said = (name: string) => feats.some((f) => base(f).includes(base(name)) || base(name).includes(base(f)));
  if (land && !said(land.name) && !used.has(land.name)) feats = [land.name, ...feats].slice(0, 2);
  // A river or lake followed for a good part of the walk says more about it than anything it passes.
  const water = stats.waters?.find((w) => w.length >= Math.max(1200, 0.15 * stats.length) && !avoid.has(w.name) && !/basin|sewage|drain\b/i.test(w.name));
  if (water && !said(water.name) && !used.has(water.name)) feats = [water.name, ...feats].slice(0, 2);
  for (const f of feats) used.add(f);
  const trail = stats.trails[0] && stats.trails[0].length > 0.45 * stats.length ? stats.trails[0].name : null;
  if (shape === 'linear') {
    const to = endName ?? 'the bus stop';
    const from = startName ? `${startName} to ` : 'To ';
    if (feats.length) return `${from}${to} via ${listNames(feats)}`;
    if (trail) return `${from}${to} on the ${trail.replace(/^the /i, '')}`;
    return `${from}${to}`;
  }
  const kind = shape === 'out-and-back' ? 'there and back' : 'circular';
  if (feats.length) return `${listNames(feats)} ${shape === 'out-and-back' ? '— there and back' : 'circular'}`;
  if (trail) return `${trail} ${kind}`;
  // Fall back to the direction the walk heads in.
  let lat = 0;
  let lon = 0;
  const n = coords.length / 2;
  for (let i = 0; i < coords.length; i += 2) {
    lat += coords[i];
    lon += coords[i + 1];
  }
  const dir = COMPASS[Math.round(bearing(coords[0], coords[1], lat / n, lon / n) / 45) % 8];
  return `${kind[0].toUpperCase()}${kind.slice(1)} ${going.mode === 'run' ? 'run' : 'walk'} to the ${dir}${startName ? ` of ${startName}` : ''}`;
}

/**
 * How much a walk gains by ending at this stop, for the ride back it offers: a direct one, a quick
 * one, and one by rail (a station counts as its best kind of service). Worth about as much as
 * ending a tenth nearer the length asked for: enough to choose the station over the bus stop
 * between two good walks, not enough to choose a poor walk.
 */
export function rideWorth(stop: Pick<ReachableStop, 'rides' | 'minutes' | 'modes'>): number {
  const seat = stop.modes.length ? Math.min(...stop.modes.map(discomfort)) : 10;
  return (stop.rides === 1 ? 0.05 : 0) + 0.1 * (1 - seat / 10) + 0.05 * (1 - Math.min(1, stop.minutes / 60));
}

/** Keep the services a walker would actually use: drop roundabout and one-off ones when better exist. */
function usefulServices(services: ServiceSummary[]): ServiceSummary[] {
  if (!services.length) return services;
  const best = Math.min(...services.map((s) => s.typicalMinutes));
  const direct = services.some((s) => s.changes === 0);
  const regular = services.some((s) => s.journeys.length >= 4);
  return services
    .filter(
      (s) =>
        s.typicalMinutes <= Math.max(best * 2, best + 25) &&
        !(direct && s.changes > 0 && s.journeys.length < 4) &&
        !(regular && s.journeys.length < 2),
    )
    .slice(0, 3);
}

/**
 * With walks of these climbs (metres per kilometre) on offer, how gentle one
 * more would have to be to be worth adding as the easy option: the limits to
 * try, strictest first. None if the country is not hilly or one of the walks
 * already is easy.
 */
export function gentleLimit(rates: number[]): number[] {
  /** Metres climbed per kilometre from which a walk is a hill walk: 350 m in a 10 km round. */
  const HILLY = 35;
  /** And the most that anyone would call an easy one. */
  const EASY = 25;
  const sorted = [...rates].sort((a, b) => a - b);
  const usual = sorted[sorted.length >> 1];
  if (!(usual >= HILLY)) return [];
  // Among mountains, a walk with half the climb of the others is the easy one, even if it is not easy.
  const fair = Math.max(12, 0.55 * usual);
  const out: number[] = [];
  if (sorted[0] > Math.min(EASY, fair)) out.push(Math.min(EASY, fair));
  if (fair > EASY && sorted[0] > fair) out.push(fair);
  return out;
}

/** How much of a destination (see `fameOf`) a place must be for one of the walks on offer to have to go there. */
const STAR = 1.2;

let nextId = 1;

export class Planner {
  private graph: Graph | null = null;
  private graphKey = '';
  private fetchFn: FetchLike;

  constructor(private deps: PlannerDeps) {
    this.fetchFn = deps.fetchFn ?? ((u, i) => fetch(u, i));
  }

  /** Path data for every tile touching `bbox` (downloads what is missing). */
  loadTiles(bbox: BBox, progress?: Progress): Promise<TileData[]> {
    return this.deps.tiles.ensure(bbox, progress);
  }

  /**
   * The usual places to set off from near a point: railway stations and car
   * parks, nearest first. Car parks side by side count once.
   */
  /**
   * Car parks and stations near a point. With `onlyIfRemote`, none unless the point is somewhere a
   * walk cannot sensibly begin: a summit, the middle of a lake, a spot out on the moor. A village,
   * a postcode or a street is by a road already, and needs no car park suggesting.
   */
  async startsNear(p: LatLon, radius = 2000, onlyIfRemote = false): Promise<StartPoint[]> {
    const tiles = await this.deps.tiles.ensure(bboxAround(p, radius));
    if (onlyIfRemote) {
      const REACH = 120;
      const near = bboxAround(p, REACH);
      for (const t of tiles) {
        // Chosen from the search as a car park or a station: it is where it is.
        if (t.pois.some((poi) => (poi.kind === 'parking' || poi.kind === 'station') && fastDist(p.lat, p.lon, poi.lat, poi.lon) < 80)) return [];
        for (const w of t.ways) {
          if (!DRIVABLE.test(w.tags.highway ?? '')) continue;
          const c = w.coords;
          for (let i = 0; i + 3 < c.length; i += 2) {
            if (Math.min(c[i], c[i + 2]) > near.north || Math.max(c[i], c[i + 2]) < near.south) continue;
            if (Math.min(c[i + 1], c[i + 3]) > near.east || Math.max(c[i + 1], c[i + 3]) < near.west) continue;
            if (projectOnSegment(p.lat, p.lon, c[i], c[i + 1], c[i + 2], c[i + 3]).dist <= REACH) return [];
          }
        }
      }
    }
    const seen = new Set<string>();
    const all: StartPoint[] = [];
    for (const t of tiles)
      for (const poi of t.pois) {
        if ((poi.kind !== 'parking' && poi.kind !== 'station') || seen.has(poi.id)) continue;
        seen.add(poi.id);
        const distance = fastDist(p.lat, p.lon, poi.lat, poi.lon);
        if (distance > radius) continue;
        const fee = poi.info?.fee;
        all.push({
          kind: poi.kind,
          name: poi.name ?? (poi.kind === 'station' ? 'Station' : 'Car park'),
          lat: poi.lat,
          lon: poi.lon,
          distance,
          ...(fee === 'no' ? { free: true } : fee && fee !== 'no' ? { free: false } : {}),
        });
      }
    all.sort((a, b) => a.distance - b.distance);
    const out: StartPoint[] = [];
    const most = { parking: 4, station: 2 };
    for (const s of all) {
      if (out.filter((o) => o.kind === s.kind).length >= most[s.kind]) continue;
      if (s.kind === 'parking' && out.some((o) => o.kind === 'parking' && fastDist(o.lat, o.lon, s.lat, s.lon) < 200)) continue;
      out.push(s);
    }
    return out;
  }

  /**
   * Start downloading the path data a search from `start` for `meters` would
   * need, so it is already there (or on its way) when the search is run.
   */
  async warm(start: LatLon, meters: number): Promise<void> {
    await this.deps.tiles.ensure(loopBox(start, meters)).catch(() => undefined);
  }

  private graphFor(bbox: BBox, progress?: Progress): Promise<Graph> {
    return this.graphForTiles(tilesForBBox(bbox, TILE_ZOOM), progress);
  }

  private async graphForTiles(tiles: Tile[], progress?: Progress): Promise<Graph> {
    // The same paths cost a runner and a walker differently, so the network is built for one or the other.
    const who = { ...going };
    const key = `${setGoing(who)}|${tiles.map(tileKey).sort().join(',')}`;
    if (this.graph && this.graphKey === key) return this.graph;
    const data = await this.deps.tiles.ensureTiles(tiles, progress);
    // (Not before the wait: who it is for must be as set when the costs are worked out.)
    setGoing(who);
    this.graph = Graph.fromTiles(data);
    this.graphKey = key;
    return this.graph;
  }

  /**
   * Look up the heights along each candidate, and score it again now that its
   * high ground is known: how much of it is well above the valley floor.
   */
  private async withHeights(cands: Candidate[], target: number, settle?: (c: Candidate) => void): Promise<Candidate[]> {
    if (!cands.length) return cands;
    const box = { south: 90, west: 180, north: -90, east: -180 };
    for (const c of cands)
      for (let i = 0; i < c.coords.length; i += 2) {
        if (c.coords[i] < box.south) box.south = c.coords[i];
        if (c.coords[i] > box.north) box.north = c.coords[i];
        if (c.coords[i + 1] < box.west) box.west = c.coords[i + 1];
        if (c.coords[i + 1] > box.east) box.east = c.coords[i + 1];
      }
    const floor = await valleyFloor(this.deps.elevation, box).catch(() => null);
    await Promise.all(
      cands.map(async (c) => {
        const prof = await profileOf(this.deps.elevation, c.coords).catch(() => null);
        if (!prof) return;
        c.profile = prof;
        if (floor) c.stats.scenic.high = highGround(prof, floor);
        // With the heights known, a circuit can be turned to face the better way.
        settle?.(c);
        rescore(c, target);
      }),
    );
    return cands;
  }

  private async toResult(
    g: Graph,
    shape: Shape | 'custom',
    walk: Walk,
    paceKmh: number,
    pre?: { coords: number[]; highlights: Highlight[]; stats?: WalkStats; profile?: Candidate['profile']; way?: string; laps?: number },
  ): Promise<RouteResult> {
    const stats = pre?.stats ?? walkStats(g, walk);
    const coords = pre?.coords ?? walkCoords(g, walk);
    const highlights = pre?.highlights ?? findHighlights(g.pois, coords);
    const prof = pre?.profile ?? (await profileOf(this.deps.elevation, coords).catch(() => null));
    const ascent = prof?.ascent ?? 0;
    const n = coords.length;
    const said = describeWalk(g, walk);
    // A run of laps goes round the same ground again: warned of on the first lap, which is warning enough.
    const hazards = stats.tidal >= 20 || stats.range >= 50 ? hazardsOf(g, walk) : [];
    return {
      id: `r${nextId++}`,
      title: '',
      shape,
      coords,
      length: stats.length,
      minutes: walkingMinutes(stats.length, ascent, paceKmh, going.mode === 'run'),
      ...(going.mode === 'run' ? { mode: 'run' as const } : {}),
      ...(pre?.laps ? { laps: pre.laps } : {}),
      ground: stats.ground,
      steps: stats.steps,
      stiles: stats.stiles,
      gates: stats.gates,
      ...(going.lit ? { lit: stats.lit } : {}),
      ...(stats.tidal >= 20 ? { tidal: Math.round(stats.tidal) } : {}),
      ...(stats.range >= 50 ? { range: Math.round(stats.range) } : {}),
      ...(hazards.length ? { hazards } : {}),
      ascent,
      descent: prof?.descent ?? 0,
      profile: prof ? { dist: prof.dist, ele: prof.ele } : null,
      byKind: stats.byKind,
      rightOfWay: stats.rightOfWay,
      unverified: stats.unverified,
      demanding: stats.demanding,
      paid: stats.paid,
      direction: pre?.way,
      turns: said.turns,
      ...(said.marks.length ? { marks: said.marks } : {}),
      repeated: stats.repeated,
      trails: stats.trails.filter((t) => t.length > 0.06 * stats.length).slice(0, 4),
      scenic: stats.scenic,
      waters: stats.waters.filter((w) => w.length >= 400).slice(0, 3),
      lands: stats.lands.filter((l) => l.length >= 400 && isNamedLand(l.name)).slice(0, 3),
      highlights,
      start: { lat: coords[0], lon: coords[1] },
      end: { lat: coords[n - 2], lon: coords[n - 1] },
      atFinish: placesNear(g.pois, { lat: coords[n - 2], lon: coords[n - 1] }, 300, 4),
    };
  }

  /**
   * Suggest walks from a start point for a target distance or time.
   * Circular walks are ready first: `onFirst` is handed those while the
   * one-way walks, which need timetables and more of the map, are worked out.
   */
  async suggest(
    req: SuggestRequest,
    progress: Progress = () => {},
    onFirst?: (soFar: SuggestResponse) => void,
  ): Promise<SuggestResponse> {
    const notes: string[] = [];
    setGoing({ mode: req.mode, surface: req.surface, lit: req.lit, dog: req.dog });
    const run = going.mode === 'run';
    const word = run ? 'run' : 'walk';
    const pace = req.paceKmh;
    const byTime = req.target.kind === 'time';
    const targetMin = req.target.kind === 'time' ? req.target.minutes : 0;
    // For a time target, start from a flat-ground guess and correct for hills below.
    let D = req.target.kind === 'distance' ? req.target.meters : (targetMin / 60) * pace * 1000 * 0.9;
    const depart = new Date(req.depart);
    const wish: StopWish = req.stop ?? 'none';
    const hills: HillWish = req.hills ?? 'any';
    const likes: Like[] = [...new Set(req.likes ?? [])];
    const dog = !!req.dog;
    const keen = likes.includes('oldpub');
    const choosy = wish !== 'none' || hills !== 'any' || likes.length > 0;
    const flatMinutes = (len: number) => walkingMinutes(len, len * 0.02, pace, run);
    /** Places of the wished-for kind that walks could be built around. */
    const viaFor = (gr: Graph): Poi[] | undefined => {
      if (wish === 'none' && !likes.length) return undefined;
      const want = { summit: likes.includes('summit'), history: likes.includes('history'), water: likes.includes('water'), oldpub: likes.includes('oldpub') };
      return gr.pois.filter((p) => {
        if (!p.name) return false;
        if ((want.summit && isTop(p)) || (want.history && isOld(p)) || (want.water && p.kind === 'waterfall') || (want.oldpub && isOldPub(p))) return true;
        if (wish === 'none' || !wants(wish, p.kind) || (dog && p.dogs === false)) return false;
        const open = openAt(p.hours, new Date(depart.getTime() + flatMinutes(D) * 0.55 * 60000));
        return !open || open.open;
      });
    };
    /** Lift walks that pass a suitable stop, or have what was asked for, when something was. */
    const favourStops = (cands: Candidate[]): Candidate[] => {
      if (wish === 'none' && !likes.length) return cands;
      for (const c of cands) {
        const L = c.stats.length;
        const oneWay = c.shape === 'linear';
        const stop = wish === 'none' ? null : pickRefreshment(c.highlights, L, flatMinutes(L), depart, oneWay, wish, dog, keen);
        // Worth most near the middle, less towards either end of the window.
        if (stop) c.score += 0.3 - 0.4 * Math.min(0.3, Math.abs(stop.at / L - (oneWay ? 0.62 : 0.55)));
        // Asked for, it counts for more than anything else about a walk bar its length; asking for several things does not let them swamp that too.
        let liked = 0;
        for (const like of likes) liked += likedBy(like, c);
        if (likes.length) c.score += (0.7 * liked) / Math.sqrt(likes.length);
      }
      return cands;
    };

    /**
     * Turn a circuit to face the better way (see direction.ts), counting also where a stop for a
     * drink falls: past half way, not in the first half hour.
     */
    const settle = (gr: Graph) => (c: Candidate) => {
      if (c.shape !== 'loop' && c.shape !== 'lollipop') return;
      const L = c.stats.length;
      const stopOf = (hl: Highlight[]) => pickRefreshment(hl, L, flatMinutes(L), depart, false, wish, dog, keen);
      const worth = (s: Highlight | null) => (s ? 0.3 - 0.4 * Math.min(0.3, Math.abs(s.at / L - 0.55)) : 0);
      const here = stopOf(c.highlights);
      const there = stopOf(c.highlights.map((h) => ({ ...h, at: L - h.at })));
      // Asked for, the stop decides; not asked for, it is one consideration among several.
      const terms: Record<Reason, number> = { ...directionLean(gr, c), stop: (wish === 'none' ? 0.15 : 0.5) * (worth(here) - worth(there)) };
      let lean = 0;
      for (const k in terms) lean += terms[k as Reason];
      // Where those leave nothing in it, finer things decide: there is always something to choose by.
      const finer = finerLean(gr, c);
      const all: Record<string, number> = { ...terms };
      if (Math.abs(lean) < 0.02) {
        for (const k in finer) {
          all[k] = FINER_WEIGHT[k as Finer] * finer[k as Finer];
          lean += all[k];
        }
      }
      const turn = lean < 0;
      if (turn) turnRound(c);
      // The reason given is whichever counted most for the way chosen.
      let why: Reason | Finer | null = null;
      for (const k in all) {
        const v = turn ? -all[k] : all[k];
        if (v > 0 && (!why || v > (turn ? -all[why] : all[why]))) why = k as Reason | Finer;
      }
      const stop = turn ? there : here;
      const goal = goalOf(c.highlights, L, false);
      c.way =
        why === null
          ? undefined
          : why === 'steep'
            ? 'the steepest ground is climbed, not descended'
            : why === 'rough'
              ? 'the rough, scrambly ground is tackled going up'
              : why === 'goal'
                ? `${goal?.name ?? 'the best of it'} comes in the second half`
                : why === 'roads'
                  ? `the road ${going.mode === 'run' ? 'running' : 'walking'} is done early`
                  : why === 'stop'
                    ? `${stop?.name ?? 'the place to stop'} comes at a good point for a break`
                    : finerReason(why, finer[why], c.stats.waters[0]?.name);
    };

    // Buses and trains are asked about straight away: that needs no map data.
    const walkMs = (byTime ? targetMin : walkingMinutes(D, D * 0.02, pace, run)) * 60000;
    const stopsAsked: Promise<ReachableStop[] | null> = req.linear
      ? reachableStops(req.start, new Date(depart.getTime() + walkMs + 30 * 60000), { fetchFn: this.fetchFn }).catch(
          () => null,
        )
      : Promise.resolve([]);
    /** Stops a one-way walk of length `dist` could end at, and the map tiles needed to walk to them. */
    const plotLinear = (all: ReachableStop[], dist: number, base: BBox) => {
      const inBand = all.filter((s) => {
        const crow = fastDist(req.start.lat, req.start.lon, s.lat, s.lon);
        return crow >= 0.45 * dist && crow <= 0.85 * dist;
      });
      // One promising stop per compass sector decides which extra map data to fetch.
      const sectors = new Map<number, ReachableStop>();
      for (const s of inBand) {
        const k = Math.floor(bearing(req.start.lat, req.start.lon, s.lat, s.lon) / 60);
        const cur = sectors.get(k);
        if (!cur || s.rides < cur.rides || (s.rides === cur.rides && s.minutes < cur.minutes)) sectors.set(k, s);
      }
      const tiles = new Map<string, Tile>();
      for (const t of tilesForBBox(base, TILE_ZOOM)) tiles.set(tileKey(t), t);
      let budget = 30;
      for (const s of [...sectors.values()].sort((a, b) => a.rides - b.rides || a.minutes - b.minutes)) {
        // Only the strip of country between here and the stop, not everything around both.
        const extra = tilesForBBox(bboxOfPoints([req.start, s], 1800), TILE_ZOOM).filter((t) => !tiles.has(tileKey(t)));
        if (extra.length > budget) continue;
        budget -= extra.length;
        for (const t of extra) tiles.set(tileKey(t), t);
      }
      return { inBand, tiles: [...tiles.values()] };
    };

    let bbox = loopBox(req.start, D);
    if (req.linear && !byTime) {
      // Start on the map for one-way walks while the circular ones are being worked out.
      const base = bbox;
      void stopsAsked.then((all) => {
        if (!all?.length) return;
        const plot = plotLinear(all, D, base);
        if (plot.inBand.length) void this.deps.tiles.ensureTiles(plot.tiles).catch(() => undefined);
      });
    }
    let g = await this.graphFor(bbox, progress);
    let snap = g.snap(req.start, 600);
    if (!snap) throw new Error('No paths or roads found near that starting point.');
    const startName = nearestPlace(g.pois, req.start, 1500)?.name ?? null;

    type Scored = { c: Candidate; r: RouteResult; final: number };
    const measure = async (cands: Candidate[], gr: Graph): Promise<Scored[]> =>
      Promise.all(
        cands.map(async (c) => {
          const r = await this.toResult(gr, c.shape, c.walk, pace, c);
          return { c, r, final: c.score };
        }),
      );
    const fit = (r: RouteResult) =>
      byTime ? Math.abs(r.minutes - targetMin) / targetMin : Math.abs(r.length - D) / D;

    /* ---- final ranking, once distance/time fit is exact ---- */
    const rank = (list: Scored[]) => {
      for (const s of list) {
        // Metres climbed per kilometre, where 50 or more counts as properly hilly.
        const hilly = Math.min(1, ((s.r.ascent / Math.max(1, s.r.length)) * 1000) / 50);
        const lean = hills === 'hilly' ? 0.35 : hills === 'gentle' ? -0.35 : 0;
        s.final = s.c.score - 0.5 * Math.max(0, fit(s.r) - 0.05) + lean * hilly;
      }
      return list.sort((a, b) => b.final - a.final);
    };
    // The best walk first; then, each time, whichever is best once marked down for covering the
    // same ground as those already chosen — so three versions of one lakeshore don't crowd out the hill.
    const takeDiverse = (list: Scored[], gr: Graph, max: number, maxOverlap: number) => {
      const out: Scored[] = [];
      const left = rank(list);
      while (out.length < max && left.length) {
        let best = -1;
        let bestScore = -Infinity;
        for (let i = 0; i < left.length; i++) {
          let shared = 0;
          for (const o of out) shared = Math.max(shared, overlap(gr, left[i].c, o.c));
          if (shared > maxOverlap) continue;
          const score = left[i].final - 0.35 * Math.max(0, shared - 0.1);
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        }
        if (best < 0) break;
        out.push(left.splice(best, 1)[0]);
      }
      return rank(out);
    };
    /** The last touches before a walk is shown: where to stop, and a tidy list of what it passes. */
    const finish = (list: Scored[]) => {
      for (const s of list) {
        const oneWay = s.c.shape === 'linear';
        // The stop asked for if there is one, otherwise any decent place for a break.
        // (Nobody stops for a pint halfway round a run, unless they said they meant to.)
        const stop =
          run && wish === 'none'
            ? null
            : (pickRefreshment(s.r.highlights, s.r.length, s.r.minutes, depart, oneWay, wish, dog, keen) ??
              (wish === 'none' ? null : pickRefreshment(s.r.highlights, s.r.length, s.r.minutes, depart, oneWay, 'none', dog, keen)));
        s.r.refreshment = stop ?? undefined;
        // Places right at the end are listed separately as "at the finish".
        const atEnd = new Set((s.r.atFinish ?? []).map((p) => p.id));
        s.r.highlights = tidyHighlights(s.r.highlights, s.r.length, oneWay, stop ?? undefined).filter(
          (h) => h.id === stop?.id || !(atEnd.has(h.id) && h.at > s.r.length - 500),
        );
        if (s.r.transit) s.r.transit.services = usefulServices(s.r.transit.services);
      }
    };

    /* ---- circular walks ---- */
    let loops: Scored[] = [];
    let allLoops: Candidate[] = [];
    if (req.loops) {
      progress(`Looking for circular ${word}s…`);
      const pool = choosy ? 16 : 10;
      allLoops = favourStops(await this.withHeights(generateLoops(g, snap.vertex, D, { via: viaFor(g) }), D, settle(g)));
      let cands = pickDiverse(g, allLoops, pool, 0.75);
      loops = await measure(cands, g);
      if (byTime && loops.length) {
        // Hills change how far you get in the time: rescale the distance once and retry.
        const ratios = loops.map((l) => targetMin / l.r.minutes).sort((a, b) => a - b);
        const ratio = ratios[ratios.length >> 1];
        if (Math.abs(ratio - 1) > 0.07) {
          D *= Math.max(0.6, Math.min(1.5, ratio));
          bbox = loopBox(req.start, D);
          g = await this.graphFor(bbox, progress);
          snap = g.snap(req.start, 600)!;
          allLoops = favourStops(await this.withHeights(generateLoops(g, snap.vertex, D, { via: viaFor(g) }), D, settle(g)));
          cands = pickDiverse(g, allLoops, pool, 0.75);
          loops = await measure(cands, g);
        }
      }
      loops = loops.filter((l) => fit(l.r) <= 0.22);
      if (run) {
        // Laps: the best short circuit from here, two or three times round. Offered beside the
        // single rounds, and chosen or not on the same score.
        let best: Candidate | null = null;
        for (const laps of [2, 3]) {
          const per = D / laps;
          if (per < 1500) break;
          const rounds = generateLoops(g, snap.vertex, per)
            .filter((c) => c.shape === 'loop' && Math.abs(c.stats.length - per) <= 0.12 * per)
            .sort((a, b) => b.score - a.score)
            .slice(0, 2);
          for (const c of rounds) {
            const lap = lapsOf(g, c, laps, D);
            if (!best || lap.score > best.score) best = lap;
          }
        }
        if (best) {
          const lapped = (await measure(await this.withHeights([best], D), g)).filter((l) => fit(l.r) <= 0.22);
          loops.push(...lapped);
          allLoops.push(...lapped.map((l) => l.c));
        }
      }
      if (!loops.length) notes.push(`No circular ${word} of that length was found from here — try a different distance.`);
    }
    const loopGraph = g;
    // Walks that spend a good part of their length right beside a motorway are shown only for want of others.
    const quiet = loops.filter((l) => (l.r.scenic?.loud ?? 0) < 0.06 * l.r.length);
    let pickedLoops = takeDiverse(quiet, loopGraph, 4, 0.55);
    if (pickedLoops.length < 2) pickedLoops = takeDiverse(loops, loopGraph, 4, 0.55);
    // Only show there-and-back walks when there are few real circuits.
    // (For a run, out and back is as good a shape as any, and stands or falls by its score.)
    const circuits = pickedLoops.filter((l) => l.c.shape !== 'out-and-back');
    if (circuits.length >= 2 && !run) pickedLoops = circuits;

    // One of the walks should go to the best-known place within reach, if a good walk does:
    // from Glenridding that is Helvellyn, however well its neighbours score.
    if (pickedLoops.length >= 2) {
      const goal = (c: Candidate) => goalOf(c.highlights, c.stats.length, false);
      // (Not if that means walking beside a motorway to get there.)
      const inRange = allLoops.filter((c) => Math.abs(c.stats.length - D) <= 0.22 * D && c.stats.scenic.loud < 0.02 * c.stats.length);
      let star: Highlight | null = null;
      for (const c of inRange) {
        const h = goal(c);
        if (h && (!star || fameOf(h) > fameOf(star))) star = h;
      }
      const have = Math.max(...pickedLoops.map((l) => fameOf(goal(l.c) ?? ({ kind: 'place' } as Highlight))));
      if (star && fameOf(star) >= STAR && fameOf(star) > have + 0.08) {
        const id = star.id;
        const shown = new Set(loops.map((l) => l.c));
        const more = inRange
          .filter((c) => !shown.has(c) && goal(c)?.id === id)
          .sort((a, b) => b.score - a.score)
          .slice(0, 4);
        const best = rank([
          ...loops.filter((l) => !pickedLoops.includes(l) && goal(l.c)?.id === id),
          ...(await measure(more, loopGraph)).filter((l) => fit(l.r) <= 0.22),
        ]).find((l) => l.final >= pickedLoops[0].final - 0.2);
        if (best) {
          // It takes the place of the walk most like it, or of the last. The best walk of all
          // gives way only to one that is as good as makes no difference.
          let swap = -1;
          let most = 0.55;
          pickedLoops.forEach((o, i) => {
            const ov = overlap(loopGraph, best.c, o.c);
            if (ov > most) {
              most = ov;
              swap = i;
            }
          });
          if (swap === 0 && best.final < pickedLoops[0].final - 0.08) {
            // Then it takes the place of whichever of the others it is most like.
            swap = pickedLoops.length - 1;
            let like = -1;
            pickedLoops.forEach((o, i) => {
              const ov = i > 0 ? overlap(loopGraph, best.c, o.c) : -1;
              if (ov > like) {
                like = ov;
                swap = i;
              }
            });
            if (swap === 0) swap = -1;
          }
          if (swap >= 0) pickedLoops[swap] = best;
          else if (pickedLoops.length < 4) pickedLoops.push(best);
          else pickedLoops[pickedLoops.length - 1] = best;
          pickedLoops = rank(pickedLoops);
        }
      }
    }

    // Where the walks on offer are all hilly, one of them should be the easy way round: the
    // valley or the lakeshore is what many people came for.
    if (hills === 'any' && pickedLoops.length >= 2) {
      const steep = (r: { ascent: number; length: number }) => (r.ascent / Math.max(1, r.length)) * 1000;
      const shown = new Set(loops.map((l) => l.c));
      for (const gentle of gentleLimit(pickedLoops.map((l) => steep(l.r)))) {
        const flatter = allLoops
          .filter(
            (c) =>
              !shown.has(c) &&
              c.profile &&
              c.shape !== 'out-and-back' &&
              steep({ ascent: c.profile.ascent, length: c.stats.length }) <= gentle &&
              c.stats.scenic.loud < 0.02 * c.stats.length,
          )
          .sort((a, b) => b.score - a.score)
          .slice(0, 6);
        const easy = rank([
          ...loops.filter((l) => !pickedLoops.includes(l) && l.c.shape !== 'out-and-back' && steep(l.r) <= gentle),
          ...(await measure(flatter, loopGraph)).filter((l) => fit(l.r) <= 0.22 && steep(l.r) <= gentle),
        ]).find((l) => l.final >= pickedLoops[0].final - 0.5 && pickedLoops.slice(0, 3).every((o) => overlap(loopGraph, l.c, o.c) <= 0.6));
        if (easy) {
          easy.r.easier = true;
          // It takes the last place, unless that is the one walk that goes to the best-known place.
          if (pickedLoops.length >= 4) {
            const last = pickedLoops.length - 1;
            const goalId = (l: Scored) => goalOf(l.c.highlights, l.c.stats.length, false)?.id;
            const fame = (l: Scored) => {
              const h = goalOf(l.c.highlights, l.c.stats.length, false);
              return h ? fameOf(h) : 0;
            };
            const only =
              fame(pickedLoops[last]) >= STAR &&
              pickedLoops.every((o, i) => i === last || (fame(o) < fame(pickedLoops[last]) && goalId(o) !== goalId(pickedLoops[last])));
            pickedLoops.splice(only ? last - 1 : last, 1);
          }
          pickedLoops.push(easy);
          break;
        }
      }
    }
    const usedNames = new Set<string>();
    const titles = new Set<string>();
    for (const s of pickedLoops) {
      s.r.title = titleFor(s.c.shape, s.r.highlights, s.r, s.r.coords, startName, null, usedNames);
      if (s.c.laps) s.r.title += `, ${s.c.laps} laps`;
    }
    // Two walks that still end up with the same name are too alike to offer both.
    pickedLoops = pickedLoops.filter((s) => (titles.has(s.r.title) ? false : (titles.add(s.r.title), true)));
    finish(pickedLoops);
    /** Say of each walk why it is on the list, now that it is known what else is. */
    const explain = (list: Scored[]) => {
      const set = list.map((s) => s.r);
      for (const s of list) s.r.why = whyWalk(s.r, { highlights: s.c.highlights, how: s.c.how, likes }, set);
    };
    explain(pickedLoops);
    if (req.linear && pickedLoops.length) onFirst?.({ routes: pickedLoops.map((s) => s.r), notes: [] });

    /* ---- one-way walks with a ride back ---- */
    let linear: Scored[] = [];
    let linGraph = g;
    let stops: ReachableStop[] = [];
    let inBand: ReachableStop[] = [];
    /** When the ride back is looked up for: when the walker sets off, unless nothing runs then. */
    let rideFrom = depart;
    if (req.linear) {
      progress('Checking buses and trains…');
      const all = await stopsAsked;
      if (all) stops = all;
      else notes.push(`Public transport information is unavailable right now, so only circular ${word}s are shown.`);
      if (all && !all.length) {
        // Nothing runs back at that hour: late in the evening, most likely, by someone looking for
        // tomorrow's walk. One-way walks are still worth showing, by the morning's buses and trains.
        const morning = nextMorning(depart);
        const later = await reachableStops(req.start, new Date(morning.getTime() + walkMs + 30 * 60000), { fetchFn: this.fetchFn }).catch(() => null);
        if (later?.length) {
          stops = later;
          rideFrom = morning;
        }
      }
      if (stops.length) {
        const plot = plotLinear(stops, D, bbox);
        inBand = plot.inBand;
        if (inBand.length) {
          progress(`Looking for one-way ${word}s…`);
          linGraph = await this.graphForTiles(plot.tiles, progress);
          const ls = linGraph.snap(req.start, 600);
          if (ls) {
            const cands = favourStops(
              await this.withHeights(generateLinear(linGraph, ls.vertex, D, inBand, { via: viaFor(linGraph) }), D),
            );
            // Prefer the better ride back when routes are otherwise similar: direct, quick, and by
            // train or tram sooner than by bus, though that end may be a little further to walk to.
            for (const c of cands) c.score += rideWorth(inBand[c.stop!]);
            linear = await measure(pickDiverse(linGraph, cands, choosy ? 9 : 6, 0.7), linGraph);
            linear = linear.filter((l) => fit(l.r) <= 0.25);
          }
        }
        if (!linear.length)
          notes.push(`No one-way ${word} of that length ends near a bus or train back to the start.`);
      } else if (!notes.length || req.loops) {
        if (!notes.some((n) => n.startsWith('Public transport')))
          notes.push(`No bus or train back to this starting point was found, so only circular ${word}s are shown.`);
      }
    }

    const pickedLinear = takeDiverse(linear, linGraph, 3, 0.5);

    if (pickedLinear.length) {
      progress('Reading timetables…');
      const day = ukDayOf(rideFrom);
      await Promise.all(
        pickedLinear.map(async (s) => {
          const stop = inBand[s.c.stop!];
          s.r.endStop = { name: stop.name, lat: stop.lat, lon: stop.lon };
          if (rideFrom !== depart) s.r.planFor = rideFrom.toISOString();
          const endName = nearestPlace(linGraph.pois, stop, 1200)?.name ?? null;
          const samePlace = endName === startName;
          s.r.title = titleFor('linear', s.r.highlights, s.r, s.r.coords, startName, samePlace ? stop.name : (endName ?? stop.name));
          try {
            s.r.transit = await dayTimetable(s.r.end, req.start, day, this.fetchFn);
          } catch {
            s.r.transit = null;
          }
        }),
      );
    }
    // A one-way walk is only useful if something actually runs back that day.
    const usable = pickedLinear.filter((s) => s.r.transit === null || s.r.transit!.services.length > 0);
    if (pickedLinear.length && !usable.length)
      notes.push(`One-way ${word}s were found, but nothing runs back from them on that day.`);

    if (usable.length && rideFrom !== depart) {
      const on = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long' }).format(rideFrom);
      notes.push(`Nothing runs back at the time you would finish, so the one-way ${word}s go by ${on} morning's buses and trains. Change "Setting off" to plan for another time.`);
    }
    finish(usable);
    explain([...pickedLoops, ...usable]);
    if (wish !== 'none') {
      const all = [...pickedLoops, ...usable];
      const withStop = all.filter((s) => s.r.refreshment && wants(wish, s.r.refreshment.kind)).length;
      if (all.length && !withStop)
        notes.push(`No ${word} of this length passes ${STOP_NAME[wish]} partway round — these are the best ${word}s without one.`);
    }
    {
      // Say so when what was asked for is not to be had: better than leaving the walker to wonder whether it was heard.
      const all = [...pickedLoops, ...usable];
      const lacking = likes.filter((like) => all.length > 0 && all.every((s) => likedBy(like, { stats: { length: s.r.length, scenic: s.c.stats.scenic }, highlights: s.c.highlights, coords: s.r.coords }) < 0.35));
      for (const like of lacking) notes.push(`No ${word} of this length from here ${LIKE_LACK[like]} — these are the best there are.`);
    }

    // Interleave so both kinds are visible near the top.
    const routes: RouteResult[] = [];
    const a = pickedLoops.map((s) => s.r);
    const b = usable.map((s) => s.r);
    while (a.length || b.length) {
      if (a.length) routes.push(a.shift()!);
      if (b.length) routes.push(b.shift()!);
    }
    return { routes, notes };
  }

  /** Route through the given points in order, following paths and trails. */
  async route(waypoints: LatLon[], paceKmh: number, progress?: Progress, who?: Partial<Going>): Promise<RouteResult> {
    setGoing(who);
    if (waypoints.length < 2) throw new Error('Add at least two points.');
    const g = await this.graphFor(bboxOfPoints(waypoints, 1500), progress);
    const snaps = waypoints.map((p) => g.snap(p, 800));
    if (snaps.some((s) => !s)) throw new Error('One of the points is too far from any path.');
    const legs: Walk[] = [];
    for (let i = 1; i < snaps.length; i++) {
      const leg = shortestPath(g, snaps[i - 1]!.vertex, snaps[i]!.vertex);
      if (!leg) throw new Error('No route on foot links those points.');
      legs.push(leg);
    }
    return this.custom(g, joinWalks(...legs), paceKmh);
  }

  /**
   * A walk that arrives as a bare line (a shared link, a GPX file), laid back on the paths:
   * routed through points dropped along it (see trace.ts).
   */
  async trace(line: number[], paceKmh: number, title?: string, shape?: string, progress?: Progress, who?: Partial<Going>): Promise<RouteResult> {
    setGoing(who);
    const points = waypointsAlong(line);
    if (points.some((p) => !inBritishIsles(p))) throw new Error('That route is outside Britain and Ireland, which is all the app covers.');
    const g = await this.graphFor(bboxOfPoints(points, 800), progress);
    const first = g.snap(points[0], 300);
    if (!first) throw new Error('The start of that route is not near any path on the map.');
    const legs: Walk[] = [];
    let at = first.vertex;
    let from = 0;
    let missed = 0;
    for (let i = 1; i < points.length; i++) {
      const last = i === points.length - 1;
      const s = g.snap(points[i], last ? 300 : 120);
      const leg = s ? shortestPath(g, at, s.vertex) : null;
      const due = points[i].along - points[from].along;
      const lengthOf = (w: Walk) => w.edges.reduce((sum, e) => sum + g.edges[e].len, 0);
      // A point that is nowhere near a path, or can only be reached by a long way round, has
      // landed on the wrong side of something (a wall, a river, a railway): it is passed over,
      // and the walk goes on to the next.
      if (!leg || lengthOf(leg) > 2 * due + 60) {
        if (!last) {
          missed += 1;
          continue;
        }
      }
      if (!leg) throw new Error('The map has no path along part of that route, so it cannot be followed here.');
      legs.push(leg);
      at = s!.vertex;
      from = i;
    }
    if (!legs.length || missed > points.length / 3) throw new Error('Too little of that route is on paths the map knows.');
    const r = await this.custom(g, joinWalks(...legs), paceKmh);
    if (title) r.title = title;
    const closed = fastDist(r.start.lat, r.start.lon, r.end.lat, r.end.lon) < 150;
    if (shape === 'loop' || shape === 'lollipop' || shape === 'out-and-back') r.shape = closed ? shape : 'custom';
    else if (shape === 'linear' && !closed) r.shape = 'linear';
    return r;
  }

  /** A walk made by hand or brought in from elsewhere, written up as the suggested ones are. */
  private async custom(g: Graph, walk: Walk, paceKmh: number): Promise<RouteResult> {
    const r = await this.toResult(g, 'custom', walk, paceKmh);
    const closed = fastDist(r.start.lat, r.start.lon, r.end.lat, r.end.lon) < 150;
    r.refreshment = pickRefreshment(r.highlights, r.length, r.minutes, new Date(), !closed) ?? undefined;
    r.highlights = tidyHighlights(r.highlights, r.length, true, r.refreshment);
    const startName = nearestPlace(g.pois, r.start, 1200)?.name;
    const endName = nearestPlace(g.pois, r.end, 1200)?.name;
    r.title = closed
      ? `Circular route${startName ? ` from ${startName}` : ''}`
      : startName && endName && startName !== endName
        ? `${startName} to ${endName}`
        : 'Planned route';
    return r;
  }

  /** Public transport between two places for the day containing `when`. */
  async transit(from: LatLon, to: LatLon, when: string): Promise<TransitInfo> {
    const info = await dayTimetable(from, to, ukDayOf(new Date(when)), this.fetchFn);
    info.services = usefulServices(info.services);
    return info;
  }
}
