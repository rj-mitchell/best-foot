/**
 * Proposes walks of a target length from a start point: circular routes built
 * from two or three legs that avoid re-walking the same ground, and one-way
 * routes ending at public transport stops.
 */
import { angleDiff, bearing, fastDist, type LatLon } from './geo';
import type { Profile } from './elevation';
import { Graph } from './graph';
import {
  joinWalks,
  search,
  shortestPath,
  stripSpurs,
  tracePath,
  walkCoords,
  walkStats,
  type SearchTree,
  type Walk,
  type WalkStats,
} from './route';
import { going } from './profile';
import { pastOf, prizeOf } from './pub-past';
import { hillFor, labelOf } from './hills';
import { taste } from './scenic';
import { storiedAlong, storiedNear } from './storied';
import { isRefreshment, type Poi } from './types';

export type Shape = 'loop' | 'lollipop' | 'out-and-back' | 'linear';

export interface Candidate {
  shape: Shape;
  walk: Walk;
  stats: WalkStats;
  coords: number[];
  /** Notable places on or beside the route, in walking order. */
  highlights: Highlight[];
  /** 0..1-ish quality score before elevation is known. */
  score: number;
  /** For linear walks: index into the stop list passed to generateLinear. */
  stop?: number;
  /** Heights along the walk, once they have been looked up. */
  profile?: Profile;
  /** Which way of building walks produced this one: for working out why a walk was or was not offered. */
  how?: string;
  /** Why it is walked this way round and not the other, where there was a reason (see direction.ts). */
  way?: string;
  /** Times round, for a run made of laps of one circuit. */
  laps?: number;
}

export interface Highlight extends Poi {
  /** Metres along the route where it is passed. */
  at: number;
}

/** Cost multiplier for ground already used earlier in the same walk. */
const REUSE = 3.2;
const SECTORS = 12;

function penalise(g: Graph, penalty: Map<number, number>, walk: Walk, mult = REUSE): void {
  for (const e of walk.edges) for (const x of g.sameGround(e)) penalty.set(x, mult);
}

/** Area enclosed by a flat lat/lon ring, in m² (shoelace on a local flat projection). */
function enclosedArea(coords: number[]): number {
  const lat0 = coords[0];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110540;
  let a = 0;
  for (let i = 0; i + 3 < coords.length; i += 2) {
    a += coords[i + 1] * kx * (coords[i + 2] * ky) - coords[i + 3] * kx * (coords[i] * ky);
  }
  return Math.abs(a) / 2;
}

const NOTABLE: Partial<Record<Poi['kind'], number>> = {
  peak: 70,
  viewpoint: 80,
  waterfall: 100,
  historic: 90,
  attraction: 80,
  pub: 70,
  cafe: 60,
  restaurant: 60,
  shop: 60,
  tap: 40,
  picnic: 60,
  place: 250,
  church: 60,
  feature: 60,
  beach: 100,
  water: 60,
  wood: 20,
  toilets: 70,
  parking: 80,
  station: 150,
};

const CELL_LAT = 0.004;
const CELL_LON = 0.007;
const cellOf = (lat: number, lon: number) => Math.floor(lat / CELL_LAT) * 100000 + Math.floor((lon + 180) / CELL_LON);

/** POIs passed by a route (within a kind-specific distance), in order along it. */
export function findHighlights(pois: Poi[], coords: number[]): Highlight[] {
  if (!pois.length || coords.length < 4) return [];
  // Cumulative distance along the line, and its vertices bucketed into ~450 m cells.
  const n = coords.length / 2;
  const along = new Float64Array(n);
  const cells = new Map<number, number[]>();
  let south = 90, north = -90, west = 180, east = -180;
  for (let i = 0; i < n; i++) {
    const lat = coords[2 * i];
    const lon = coords[2 * i + 1];
    if (i) along[i] = along[i - 1] + fastDist(coords[2 * i - 2], coords[2 * i - 1], lat, lon);
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    const c = cellOf(lat, lon);
    const list = cells.get(c);
    if (list) list.push(i);
    else cells.set(c, [i]);
  }
  const out: Highlight[] = [];
  for (const p of pois) {
    const reach = NOTABLE[p.kind];
    if (!reach) continue;
    const dLat = reach / 111000;
    const dLon = dLat * 1.8;
    if (p.box) {
      // Area features: count how much of the route runs inside (or right beside) them.
      const [bs, bw, bn, be] = p.box;
      if (bs - dLat > north || bn + dLat < south || bw - dLon > east || be + dLon < west) continue;
      let inside = 0;
      let first = -1;
      for (let i = 1; i < n; i++) {
        const lat = coords[2 * i];
        const lon = coords[2 * i + 1];
        if (lat < bs - dLat || lat > bn + dLat || lon < bw - dLon || lon > be + dLon) continue;
        inside += along[i] - along[i - 1];
        if (first < 0) first = i;
      }
      if (inside >= 350) out.push({ ...p, at: along[first] + inside / 2 });
      continue;
    }
    if (p.lat < south - dLat || p.lat > north + dLat || p.lon < west - dLon || p.lon > east + dLon) continue;
    // The reach is always less than a cell, so the 3×3 block around the place covers it.
    const near: number[] = [];
    let best = Infinity;
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const list = cells.get(cellOf(p.lat + a * CELL_LAT, p.lon + b * CELL_LON));
        if (!list) continue;
        for (const i of list) {
          const d = fastDist(p.lat, p.lon, coords[2 * i], coords[2 * i + 1]);
          if (d > reach * 1.25) continue;
          near.push(i, d);
          if (d < best) best = d;
        }
      }
    }
    // Where a route goes by twice, count the first pass.
    let bi = Infinity;
    for (let k = 0; k < near.length; k += 2) if (near[k + 1] <= best + 15 && near[k] < bi) bi = near[k];
    // Vertices can be sparse on straight paths, so allow a little slack.
    if (best <= reach * 1.25) out.push({ ...p, at: along[bi] });
  }
  return out.sort((a, b) => a.at - b.at);
}

const GRAND = /^(castle|abbey|monastery|palace|fort|hillfort|stone_circle|lighthouse|battlefield|city_gate|cathedral)$/;
const SOLID = /^(ruins|ruined_|archaeological_site|monument|manor|tower|windmill|watermill|aqueduct|folly|standing_stone|tumulus|megalith|high_cross|cave_entrance|arch|cape|cliff|museum|garden)/;

/**
 * How much a place adds to a walk, from 0 (nothing) to a little over 1 (the
 * reason to go). Small things count too — a holy well, a trig point, a village
 * church — just for less than a castle or a waterfall, and anything somebody
 * has written an encyclopedia article about counts for more.
 */
export function interestOf(p: Poi): number {
  const sub = p.sub ?? '';
  let w = 0;
  switch (p.kind) {
    case 'waterfall':
      w = 1;
      break;
    case 'viewpoint':
      w = 0.9;
      break;
    case 'peak':
    case 'beach':
      w = 0.8;
      break;
    case 'water':
      w = 0.6;
      break;
    case 'historic':
      w = GRAND.test(sub) ? 1 : SOLID.test(sub) ? 0.6 : sub === 'memorial' ? 0.15 : 0.35;
      break;
    case 'church':
      w = sub === 'cathedral' ? 0.9 : 0.35;
      break;
    case 'feature':
      w = SOLID.test(sub) ? 0.6 : 0.3;
      break;
    case 'attraction':
      // "Attraction" covers a model village and Gordale Scar alike; one with an article about it is a sight.
      w = p.info?.wikipedia ? 0.6 : SOLID.test(sub) ? 0.5 : 0.4;
      break;
    case 'place':
      // A named spot with an article of its own, and nobody living there, is a landmark: Malham Cove,
      // Striding Edge. (Every village has an article, and is no more worth a detour for it.)
      w = p.place === 'locality' && p.info?.wikipedia ? 0.7 : 0;
      break;
    case 'wood':
      w = 0.15;
      break;
    case 'pub':
    case 'restaurant':
    case 'cafe':
      // A pub is a stop, not a sight, unless it has a past (an interior CAMRA lists as historic,
      // a listed building, a great age) or has been CAMRA's pub of the year.
      w = Math.max(0.6 * pastOf(p), prizeOf(p) ? 0.3 : 0);
      break;
  }
  // An article, that is: a bare catalogue entry is no sign of note, since every listed barn has one.
  if (w && p.info?.wikipedia) w = Math.min(1.2, w * 1.3 + 0.1);
  return w;
}

/**
 * How much of a destination a place is: its interest, and for a summit, more
 * if it is the top of its hill and not a shoulder on the way up. Roughly 0.85
 * and over is somewhere people set out to reach.
 */
export function fameOf(p: Poi): number {
  if (!p.name) return 0;
  const w = interestOf(p);
  const article = !!p.info?.wikipedia;
  if (p.kind === 'peak') {
    // Every hillock is the highest thing near it: without an article, only a mountain that stands well clear counts.
    const dom = p.dominance ?? 0;
    // A summit on a list is somewhere people set out for because it is on it: the more so, the better known the list.
    const tier = labelOf(hillFor(p)?.lists ?? 0)?.tier;
    const listed = tier === 1 ? 0.2 : tier === 2 ? 0.12 : tier === 3 ? 0.06 : 0;
    const top = article || listed || ((p.ele ?? 0) >= 600 && dom >= 2000) ? Math.min(1, dom / 5000) : 0;
    return w + 0.3 * top + listed;
  }
  // Anyone can mark a viewpoint on the map.
  if (p.kind === 'viewpoint' && !article) return Math.min(w, 0.7);
  return w;
}

/** The interest of everything a walk passes: things close together (a castle and its gatehouse) count once, with a little extra. */
function interestAlong(highlights: Highlight[]): number {
  let total = 0;
  let groupAt = -Infinity;
  let best = 0;
  let extra = 0;
  const close = () => (total += best + Math.min(0.3, extra * 0.2));
  for (const h of highlights) {
    const w = interestOf(h);
    if (!w) continue;
    if (h.at - groupAt > 150) {
      close();
      groupAt = h.at;
      best = 0;
      extra = 0;
    }
    if (w > best) {
      extra += best;
      best = w;
    } else extra += w;
  }
  close();
  return total;
}

/**
 * The one best thing a walk goes to, from 0 (nothing out of the ordinary) to 1
 * (a famous summit, waterfall or castle). Walks are known by their best
 * moment, which a tally of everything passed does not capture. What stands at
 * the very start or finish is not somewhere the walk goes.
 */
function headline(highlights: Highlight[], L: number, oneWay: boolean): number {
  const goal = goalOf(highlights, L, oneWay);
  return goal ? Math.max(0, Math.min(1, (fameOf(goal) - 0.6) / 0.8)) : 0;
}

/** Where a walk goes: the best-known place on it that is not just its start or finish. */
export function goalOf(highlights: Highlight[], L: number, oneWay: boolean): Highlight | null {
  const edge = Math.min(400, 0.06 * L);
  let best: Highlight | null = null;
  let most = 0;
  for (const h of highlights) {
    if (h.at < edge || (!oneWay && h.at > L - edge)) continue;
    const w = fameOf(h);
    if (w > most) {
      most = w;
      best = h;
    }
  }
  return best;
}

/**
 * What a walk scores, term by term (each already weighted, so they add up to
 * the score). Kept apart from the sum so that it is possible to see why one
 * walk was preferred to another.
 */
export function scoreTerms(c: Omit<Candidate, 'score'>, target: number): Record<string, number> {
  const s = c.stats;
  const L = s.length;
  const distFit = 1 - Math.min(1, Math.abs(L - target) / (0.25 * target));
  const natural = (s.byKind.path + 0.9 * s.byKind.track + 0.3 * s.byKind.lane) / L;
  const fresh = 1 - s.repeated / L;
  const waymarked = Math.min(1, s.trails.reduce((a, t) => a + t.length, 0) / L);
  // High ground counts as open country whatever the map calls it, where it is not road or forest.
  const high = Math.min(((s.scenic.high ?? 0) * (s.byKind.path + s.byKind.track)) / L, L - s.scenic.wood);
  const open = Math.max(s.scenic.open, high);
  // Scenery: the share of the walk beside water or on the coast, and (for less) in woods and open country.
  const scenery = Math.min(1, (s.scenic.coast + s.scenic.water + 0.55 * s.scenic.wood + 0.5 * open) / L / 0.7);
  // Places of interest, with less and less added by each one more.
  const interest = 1 - Math.exp(-interestAlong(c.highlights) / 2.2);
  const refresh = c.highlights.some((h) => isRefreshment(h.kind)) ? 1 : 0;
  const run = going.mode === 'run';
  // A runner stops to look at less, and is out for the going underfoot as much as for where it leads.
  const sights = run ? 0.5 : 1;
  // What is wanted underfoot: for a walker, and a runner who asked for trails, as little road as
  // possible; for one who asked for tarmac, as much sealed surface; for one who did not say, off
  // road still counts, for half as much.
  let underfoot = 0.3 * natural;
  if (run && going.surface === 'road') underfoot = 0.3 * ((s.ground.hard + 0.7 * s.ground.firm) / L);
  else if (run && going.surface === 'any') underfoot = 0.15 * natural;
  // After dark nobody is looking for a field path.
  if (going.lit) underfoot *= 0.25;
  const terms: Record<string, number> = {
    length: 0.3 * distFit,
    offRoad: underfoot,
    waymarked: 0.08 * waymarked,
    scenery: 0.22 * taste.weight * scenery,
    interest: (0.07 + 0.13 * taste.weight) * interest * sights,
    // Once round a lake is somewhere to go as much as a summit is.
    headline: 0.1 * taste.weight * sights * Math.max(headline(c.highlights, L, c.shape === 'linear'), c.how === 'round a lake' ? 0.7 : 0),
    // Ground with a story (a trespass, a film, a line of Wordsworth's) is somewhere to have been.
    storied: 0.1 * taste.weight * sights * storiedAlong(c.coords),
    // A walker wants somewhere to stop on the way; a runner, water on the way.
    refreshment: run ? (c.highlights.some((h) => h.kind === 'tap') ? 0.03 : 0) : 0.03 * refresh,
    grim: -0.3 * taste.weight * Math.min(1, s.scenic.grim / L / 0.25),
    // Right beside a motorway is worse than anything else on the list: a tenth of the walk there costs as much as the wrong length.
    motorway: -0.3 * taste.weight * Math.min(1, s.scenic.loud / L / 0.1),
    // (For a runner on tarmac the cost of each road already tells pavement from none: see classifyWay.)
    busyRoad: (run && going.surface === 'road' ? -0.3 : -0.45) * (s.byKind.road / L),
    unverified: -0.15 * (s.unverified / L),
    demanding: (run ? -0.35 : -0.1) * (s.demanding / L),
    paid: -0.1 * (s.paid / L),
  };
  const km = L / 1000;
  if (run) {
    // Whatever stops a run: a stile, a kissing gate, a flight of steps. Two to the kilometre is as bad as it gets.
    terms.stopStart = -0.18 * Math.min(1, (s.stiles + 0.35 * s.gates + s.steps / 40) / km / 2);
    terms.rough = -0.2 * (s.ground.rough / L);
  }
  if (going.dog) terms.stiles = -0.1 * Math.min(1, s.stiles / km / 2);
  if (going.lit) terms.lit = 0.35 * (s.lit / L);
  if (c.shape === 'linear') {
    terms.shape = 0.2;
  } else if (c.laps) {
    // Laps are chosen on purpose, and are no worse for being the same ground again: a little less than a single round, all the same.
    terms.fresh = 0.03;
    terms.shape = 0.05 * Math.min(1, (4 * Math.PI * enclosedArea(c.coords) * c.laps) / (L * L) / 0.35);
  } else {
    const round = Math.min(1, (4 * Math.PI * enclosedArea(c.coords)) / (L * L) / 0.35);
    // Out and back the same way is a poor walk and a perfectly good run.
    terms.fresh = (run ? 0.06 : 0.16) * fresh;
    terms.shape = (run ? 0.05 : 0.1) * round - (c.shape === 'out-and-back' && !run ? 0.12 : 0);
  }
  return terms;
}

function scoreCandidate(c: Omit<Candidate, 'score'>, target: number): number {
  let score = 0;
  for (const v of Object.values(scoreTerms(c, target))) score += v;
  return score;
}

/** Score a candidate afresh, after something about it (its heights, say) has become known. */
export function rescore(c: Candidate, target: number): void {
  c.score = scoreCandidate(c, target);
}

/** A walk made some other way (a planned route, a well-known walk), rated as a suggestion would be. */
/** More metres than this under the tide's reach, and a walk is not offered (a few are let by: shapes on the map overlap a little). */
export const TIDE_LIMIT = 30;

export function rateWalk(g: Graph, walk: Walk, target: number, shape?: Shape): Candidate | null {
  return finish(g, walk, target, shape);
}

function finish(
  g: Graph,
  raw: Walk,
  target: number,
  forced?: Shape,
  stop?: number,
  /** The walk goes out of its way on purpose (up to a summit and back): leave it be. */
  keepSpurs = false,
): Candidate | null {
  const walk = keepSpurs || forced === 'out-and-back' || forced === 'linear' ? raw : stripSpurs(raw);
  if (walk.edges.length < 2) return null;
  const stats = walkStats(g, walk);
  // Nothing is suggested that crosses ground the tide covers: whether it can be crossed depends on the hour.
  if (stats.tidal > TIDE_LIMIT) return null;
  const frac = stats.repeated / stats.length;
  const shape: Shape = forced ?? (frac < 0.12 ? 'loop' : frac < 0.6 ? 'lollipop' : 'out-and-back');
  const coords = walkCoords(g, walk);
  const base = { shape, walk, stats, coords, highlights: findHighlights(g.pois, coords), stop };
  return { ...base, score: scoreCandidate(base, target) };
}

/**
 * A run made of `laps` times round one circuit: for a runner, a good loop of a third of the
 * distance run three times can beat one long round that has to leave the park to make its length.
 */
export function lapsOf(g: Graph, c: Candidate, laps: number, target: number): Candidate {
  const walk = joinWalks(...Array.from({ length: laps }, () => c.walk));
  const stats = walkStats(g, walk);
  const coords = walkCoords(g, walk);
  // What it passes, it passes every time round: listed once, where first met.
  const base = { shape: 'loop' as const, walk, stats, coords, highlights: c.highlights, laps, how: 'laps' };
  return { ...base, score: scoreCandidate(base, target) };
}

interface Pick {
  v: number;
  q: number;
}

/** Best vertex per compass sector among those passing `accept`, by lowest `quality`. */
function pickBySector(
  g: Graph,
  origin: number,
  accept: (v: number) => boolean,
  quality: (v: number) => number,
  perSector = 1,
): number[] {
  const sectors: Pick[][] = Array.from({ length: SECTORS }, () => []);
  const oLat = g.vlat[origin];
  const oLon = g.vlon[origin];
  for (let v = 0; v < g.vertexCount; v++) {
    if (g.adj[v].length < 3 || !accept(v)) continue;
    const s = Math.floor(bearing(oLat, oLon, g.vlat[v], g.vlon[v]) / (360 / SECTORS)) % SECTORS;
    sectors[s].push({ v, q: quality(v) });
  }
  const out: number[] = [];
  for (const list of sectors) {
    list.sort((a, b) => a.q - b.q);
    const chosen: number[] = [];
    for (const p of list) {
      if (chosen.length >= perSector) break;
      // Keep picks in the same sector well apart.
      if (chosen.every((c) => fastDist(g.vlat[c], g.vlon[c], g.vlat[p.v], g.vlon[p.v]) > 500)) chosen.push(p.v);
    }
    out.push(...chosen);
  }
  return out;
}

/** How "trail-like" the approach to v is: weighted cost per metre (lower is better). */
const approach = (t: SearchTree, v: number) => t.cost[v] / Math.max(1, t.len[v]);

export interface LoopOptions {
  /** Called now and then so long searches can report progress. */
  tick?: () => void;
  /** Places the walker would like to pass (a pub, say): walks are also built to turn at these. */
  via?: LatLon[];
}

/** At most `max` of `verts`, one per compass sector from `origin` where possible, lowest `quality` first. */
function spread(g: Graph, origin: number, verts: Iterable<number>, quality: (v: number) => number, max: number): number[] {
  const best = new Map<number, Pick>();
  const oLat = g.vlat[origin];
  const oLon = g.vlon[origin];
  for (const v of verts) {
    const k = Math.floor(bearing(oLat, oLon, g.vlat[v], g.vlon[v]) / (360 / SECTORS)) % SECTORS;
    const q = quality(v);
    const cur = best.get(k);
    if (!cur || q < cur.q) best.set(k, { v, q });
  }
  return [...best.values()]
    .sort((a, b) => a.q - b.q)
    .slice(0, max)
    .map((p) => p.v);
}

/** Snap wished-for places to the path network (which adds vertices, so do it before searching). */
function snapVia(g: Graph, via: LatLon[] | undefined, keep: (p: LatLon) => boolean): Set<number> {
  const out = new Set<number>();
  for (const p of via ?? []) {
    if (!keep(p)) continue;
    const sn = g.snap(p, 150);
    if (sn) out.add(sn.vertex);
  }
  return out;
}

/** A walk may stray onto paths for paying visitors for this many metres (through a gate, round a ticket hut) and still be free. */
const PAID_SLIP = 60;
/** The least length of paying path in one piece that could be a trail in its own right, and not just the paths round a ruin. */
const PAID_RUN = 800;
/** A walk with this much of its length on paths for paying visitors is one you pay to do: the waterfall trail, not the short cut. */
const PAID_SHARE = 0.3;

/**
 * Circular walk candidates of about `target` metres from vertex `s`.
 *
 * Paths for paying visitors are not a way through: an abbey or a garden that
 * charges is something a walk passes and you may choose to go into, so walks
 * are planned round the outside. The exception is a trail that is itself what
 * you pay for. Where there is enough paying path about for that, walks are
 * planned a second time as if it were public, and those that turn out to be
 * mostly on it are offered too (and say so).
 */
export function generateLoops(g: Graph, s: number, target: number, opts: LoopOptions = {}): Candidate[] {
  const free = loopsOnce(g, s, target, opts).filter((c) => c.stats.paid <= PAID_SLIP);
  // No walk can be three-tenths on paying paths unless there is about that much of them within
  // reach, and a fair length of it joined up: a trail (which may cross a public lane or two),
  // not the paths of every garden in town added together.
  const enough = 0.2 * target;
  const far = 0.5 * target;
  const seen = new Set<number>();
  let most = 0;
  let all = 0;
  for (let v = 0; v < g.vertexCount; v++) {
    if (seen.has(v) || fastDist(g.vlat[s], g.vlon[s], g.vlat[v], g.vlon[v]) > far) continue;
    if (!g.adj[v].some((ei) => g.edges[ei].easy !== undefined)) continue;
    // One set of grounds: everything that can be reached from here without leaving the paying paths.
    let joined = 0;
    const counted = new Set<number>();
    const todo = [v];
    seen.add(v);
    while (todo.length) {
      const x = todo.pop()!;
      for (const ei of g.adj[x]) {
        const e = g.edges[ei];
        if (e.easy === undefined) continue;
        if (!counted.has(ei)) {
          counted.add(ei);
          joined += e.len;
        }
        const y = e.u === x ? e.v : e.u;
        if (!seen.has(y)) {
          seen.add(y);
          todo.push(y);
        }
      }
    }
    if (joined > most) most = joined;
    all += joined;
  }
  if (all < enough || most < PAID_RUN) return free;
  g.paidOpen = true;
  try {
    return [...free, ...loopsOnce(g, s, target, opts).filter((c) => c.stats.paid >= PAID_SHARE * c.stats.length)];
  } finally {
    g.paidOpen = false;
  }
}

function loopsOnce(g: Graph, s: number, target: number, opts: LoopOptions): Candidate[] {
  const D = target;
  const out: Candidate[] = [];
  const sLat = g.vlat[s];
  const sLon = g.vlon[s];
  const bearingOf = (v: number) => bearing(sLat, sLon, g.vlat[v], g.vlon[v]);

  // Vertices next to something worth walking to make attractive turning points: the more
  // interesting, the stronger the pull. (Snapping can add vertices, so it has to happen before any search.)
  const pull = new Map<number, number>();
  const pullId = new Map<number, string>();
  /** Places people set out to reach, by the junction nearest each: how much of a destination it is. */
  const fame = new Map<number, number>();
  for (const p of g.pois) {
    if (p.box) continue; // lakes, beaches and edges are followed, not turned at
    const w = interestOf(p);
    if (w < 0.3 || fastDist(sLat, sLon, p.lat, p.lon) > 0.55 * D) continue;
    // Somewhere inside paying grounds is seen from the nearest public path, unless this walk is one that goes in.
    const sn = g.snap(p, 80, !g.paidOpen);
    if (!sn) continue;
    if (w > (pull.get(sn.vertex) ?? 0)) pull.set(sn.vertex, w);
    const f = fameOf(p);
    if (f >= FAMOUS && f > (fame.get(sn.vertex) ?? 0)) {
      fame.set(sn.vertex, f);
      pullId.set(sn.vertex, p.id);
    }
  }
  // Ground with a story pulls too, for a little less than a sight of the same standing: the point set down for
  // it is the middle of a common or a moor, and anywhere near will do.
  for (const p of storiedNear(sLat, sLon, 0.5 * D)) {
    const sn = g.snap({ lat: p[0], lon: p[1] }, Math.min(500, p[2] * 1000 * 0.5), true);
    if (!sn) continue;
    const w = 0.65 * Math.min(1, p[3]);
    if (w > (pull.get(sn.vertex) ?? 0)) pull.set(sn.vertex, w);
  }
  const lakes = lakesToCircle(g, sLat, sLon, D);
  // The best few are tried as turning points whatever else is on offer.
  const poiVertex = new Set(spread(g, s, pull.keys(), (v) => -pull.get(v)!, 14).filter((v) => pull.get(v)! >= 0.55));
  const viaVertex = snapVia(g, opts.via, (p) => fastDist(sLat, sLon, p.lat, p.lon) <= 0.5 * D);
  const tree0 = search(g, s, { maxLen: 0.66 * D });
  const bonus = (v: number) => (viaVertex.has(v) ? 0.6 : 1 - (0.2 + 0.18 * taste.weight) * Math.min(1, pull.get(v) ?? 0));
  const reachable = (v: number) => isFinite(tree0.cost[v]);

  /* --- three-leg loops: start → a → b → start --- */
  const farPoints = pickBySector(
    g,
    s,
    (v) => tree0.len[v] >= 0.24 * D && tree0.len[v] <= 0.4 * D && isFinite(tree0.cost[v]),
    (v) => approach(tree0, v) * bonus(v) + Math.abs(tree0.len[v] - 0.32 * D) / D,
    2,
  );
  for (const p of poiVertex) {
    if (isFinite(tree0.cost[p]) && tree0.len[p] >= 0.2 * D && tree0.len[p] <= 0.42 * D && !farPoints.includes(p))
      farPoints.push(p);
  }
  const viaFar = [...viaVertex].filter((v) => reachable(v) && tree0.len[v] >= 0.2 * D && tree0.len[v] <= 0.42 * D);
  for (const v of spread(g, s, viaFar, (v) => Math.abs(tree0.len[v] - 0.32 * D), 8)) if (!farPoints.includes(v)) farPoints.push(v);

  for (const a of farPoints) {
    opts.tick?.();
    const p1 = tracePath(g, tree0, a);
    if (!p1) continue;
    const pen = new Map<number, number>();
    penalise(g, pen, p1);
    const tree1 = search(g, a, { maxLen: 0.5 * D, penalty: pen });
    const ba = bearingOf(a);
    const la = tree0.len[a];
    // Second turning points on each side of the outward leg, best first.
    const side: Pick[][] = [[], []];
    for (let x = 0; x < g.vertexCount; x++) {
      if (g.adj[x].length < 3 && !viaVertex.has(x)) continue;
      const l1 = tree1.len[x];
      const l0 = tree0.len[x];
      if (!isFinite(tree1.cost[x]) || !isFinite(tree0.cost[x])) continue;
      if (l1 < 0.18 * D || l0 < 0.18 * D || l0 > 0.45 * D) continue;
      const est = la + l1 + l0;
      if (Math.abs(est - D) > 0.1 * D) continue;
      const bx = bearingOf(x);
      const sep = angleDiff(ba, bx);
      if (sep < 35 || sep > 140) continue;
      const q = approach(tree1, x) * bonus(x) + Math.abs(est - D) / D + Math.abs(sep - 75) / 400;
      side[(bx - ba + 360) % 360 < 180 ? 0 : 1].push({ v: x, q });
    }
    // From a sight worth the walk, a second way round on each side is tried too: the best of the rest that is somewhere else.
    const picks: Pick[] = [];
    for (const list of side) {
      if (!list.length) continue;
      list.sort((m, n) => m.q - n.q);
      picks.push(list[0]);
      if (!poiVertex.has(a)) continue;
      const other = list.find((x) => fastDist(g.vlat[x.v], g.vlon[x.v], g.vlat[list[0].v], g.vlon[list[0].v]) > 0.12 * D);
      if (other) picks.push(other);
    }
    for (const pick of picks) {
      const p2 = tracePath(g, tree1, pick.v);
      if (!p2) continue;
      const pen2 = new Map(pen);
      penalise(g, pen2, p2);
      const p3 = shortestPath(g, pick.v, s, { penalty: pen2, maxLen: 0.7 * D });
      if (!p3) continue;
      const c = finish(g, joinWalks(p1, p2, p3), D);
      if (c) out.push({ ...c, how: 'two turns' });
    }
  }

  /* --- two-leg loops: out one way, back another --- */
  const turnPoints = pickBySector(
    g,
    s,
    (v) => tree0.len[v] >= 0.4 * D && tree0.len[v] <= 0.54 * D && isFinite(tree0.cost[v]),
    (v) => approach(tree0, v) * bonus(v) + Math.abs(tree0.len[v] - 0.47 * D) / D,
  );
  for (const p of poiVertex) {
    if (isFinite(tree0.cost[p]) && tree0.len[p] >= 0.36 * D && tree0.len[p] <= 0.56 * D && !turnPoints.includes(p))
      turnPoints.push(p);
  }
  const viaTurn = [...viaVertex].filter((v) => reachable(v) && tree0.len[v] >= 0.33 * D && tree0.len[v] <= 0.56 * D);
  for (const v of spread(g, s, viaTurn, (v) => Math.abs(tree0.len[v] - 0.47 * D), 8)) if (!turnPoints.includes(v)) turnPoints.push(v);
  for (const a of turnPoints) {
    opts.tick?.();
    const p1 = tracePath(g, tree0, a);
    if (!p1) continue;
    const pen = new Map<number, number>();
    penalise(g, pen, p1);
    const back = shortestPath(g, a, s, { penalty: pen, maxLen: 0.8 * D });
    if (back) {
      const c = finish(g, joinWalks(p1, back), D);
      if (c) out.push({ ...c, how: 'one turn' });
    }
    // A straight there-and-back, in case nothing better exists (or the goal is worth it).
    const rev: Walk = { vertices: [...p1.vertices].reverse(), edges: [...p1.edges].reverse() };
    const oab = finish(g, joinWalks(p1, rev), D, 'out-and-back');
    if (oab) out.push({ ...oab, how: 'there and back' });
  }

  /* --- loops that string together the best two or three things to see --- */
  const tops = [...fame.entries()]
    .filter(([v]) => reachable(v) && tree0.len[v] >= 0.08 * D && tree0.len[v] <= 0.5 * D)
    .sort((m, n) => n[1] - m[1]);
  const sights: number[] = [];
  for (const [v] of tops) {
    if (sights.length >= 7) break;
    if (sights.every((o) => fastDist(g.vlat[o], g.vlon[o], g.vlat[v], g.vlon[v]) > Math.max(300, 0.05 * D))) sights.push(v);
  }
  if (sights.length >= 2) {
    opts.tick?.();
    const from = new Map(sights.map((v) => [v, search(g, v, { maxLen: 0.55 * D })]));
    const hop = (a: number, b: number) => from.get(a)!.len[b];
    const chains: { seq: number[]; q: number }[] = [];
    const consider = (seq: number[]) => {
      let est = tree0.len[seq[0]] + tree0.len[seq[seq.length - 1]];
      for (let i = 1; i < seq.length; i++) est += hop(seq[i - 1], seq[i]);
      if (!isFinite(est) || est < 0.8 * D || est > 1.08 * D) return;
      let worth = 0;
      for (const v of seq) worth += fame.get(v)!;
      chains.push({ seq, q: worth - 3 * (Math.abs(est - D) / D) });
    };
    for (const a of sights)
      for (const b of sights) {
        if (a === b) continue;
        // One way round is enough: the other is the same walk backwards.
        if (a < b) consider([a, b]);
        for (const c of sights) if (c !== a && c !== b && a < c) consider([a, b, c]);
      }
    chains.sort((m, n) => n.q - m.q);
    for (const { seq } of chains.slice(0, 10)) {
      opts.tick?.();
      const first = tracePath(g, tree0, seq[0]);
      if (!first) continue;
      const legs = [first];
      const pen = new Map<number, number>();
      penalise(g, pen, first);
      let ok = true;
      for (let i = 1; i <= seq.length && ok; i++) {
        const leg = shortestPath(g, seq[i - 1], i < seq.length ? seq[i] : s, { penalty: pen, maxLen: 0.7 * D });
        if (!leg) ok = false;
        else {
          legs.push(leg);
          penalise(g, pen, leg);
        }
      }
      const c = ok ? finish(g, joinWalks(...legs), D) : null;
      if (c) out.push({ ...c, how: 'sights' });
    }
  }

  /* --- once round a lake --- */
  for (const lake of lakes) {
    opts.tick?.();
    const pts = lake.shore.filter(reachable);
    if (pts.length < 3) continue;
    // Start round from the nearest point, and go both ways.
    let near = 0;
    for (let i = 1; i < pts.length; i++) if (tree0.len[pts[i]] < tree0.len[pts[near]]) near = i;
    for (const dir of [1, -1]) {
      const seq = pts.map((_, i) => pts[(near + dir * i + pts.length) % pts.length]);
      const first = tracePath(g, tree0, seq[0]);
      if (!first) continue;
      const legs = [first];
      const pen = new Map(lake.away);
      penalise(g, pen, first);
      let ok = true;
      for (let i = 1; i <= seq.length && ok; i++) {
        const leg = shortestPath(g, seq[i - 1], i < seq.length ? seq[i] : s, { penalty: pen, maxLen: 0.8 * D });
        if (!leg) ok = false;
        else {
          legs.push(leg);
          penalise(g, pen, leg);
        }
      }
      const c = ok ? finish(g, joinWalks(...legs), D) : null;
      // A lake with a motorway along one side is not worth a walk of its own.
      if (c && !c.stats.scenic.loud) out.push({ ...c, how: 'round a lake' });
    }
  }

  /* --- so near and yet so far: a walk that passes close to something famous goes to it --- */
  const famous = [...fame.keys()];
  const reach = Math.max(400, Math.min(800, 0.08 * D));
  const around = new Map<number, SearchTree>();
  const fitted = out.filter((c) => c.stats.length >= 0.78 * D && c.stats.length <= 1.25 * D);
  if (!famous.length) return fitted;
  const final: Candidate[] = [];
  for (let c of fitted) {
    for (let round = 0; round < 3; round++) {
      const went = detour(g, c, famous, pullId, fame, reach, around, D);
      if (!went) break;
      // A little further is no reason to offer the walk without it; a lot further is a different walk, offered as well.
      // A walk round a lake is kept as it is too: it may be the one easy walk here.
      if (c.how === 'round a lake' || went.stats.length - c.stats.length > 0.1 * D || went.stats.length > 1.15 * D) {
        if (went.stats.length <= 1.25 * D) final.push(went);
        break;
      }
      c = went;
    }
    final.push(c);
  }
  return final;
}

/** How much of a destination a place must be (see `fameOf`) to be worth going out of the way for. */
const FAMOUS = 0.85;

/**
 * The walk remade to call at the best famous place it passes within `reach`
 * metres of without visiting, or null if there is none. It leaves the walk
 * where that costs least, which for a summit off to one side means there and back.
 */
function detour(
  g: Graph,
  c: Candidate,
  famous: number[],
  idOf: Map<number, string>,
  worth: Map<number, number>,
  reach: number,
  trees: Map<number, SearchTree>,
  D: number,
): Candidate | null {
  const verts = c.walk.vertices;
  const on = new Set(verts);
  const seen = new Set(c.highlights.map((h) => h.id));
  let goal = -1;
  let goalAt = -1;
  let goalWorth = 0;
  for (const t of famous) {
    if (on.has(t) || seen.has(idOf.get(t)!) || worth.get(t)! <= goalWorth) continue;
    let best = Infinity;
    for (let i = 0; i < c.coords.length && best > reach; i += 2) {
      const d = fastDist(g.vlat[t], g.vlon[t], c.coords[i], c.coords[i + 1]);
      if (d < best) best = d;
    }
    if (best > reach) continue;
    goal = t;
    goalWorth = worth.get(t)!;
  }
  if (goal < 0) return null;
  // The junction on the walk nearest to it.
  let nearest = Infinity;
  for (let i = 0; i < verts.length; i++) {
    const d = fastDist(g.vlat[goal], g.vlon[goal], g.vlat[verts[i]], g.vlon[verts[i]]);
    if (d < nearest) {
      nearest = d;
      goalAt = i;
    }
  }
  let tree = trees.get(goal);
  if (!tree) trees.set(goal, (tree = search(g, goal, { maxLen: 3.5 * reach })));
  // Distance along the walk to each of its vertices.
  const along = new Float64Array(verts.length);
  for (let i = 1; i < verts.length; i++) along[i] = along[i - 1] + g.edges[c.walk.edges[i - 1]].len;
  const span = 3 * reach;
  let lo = goalAt;
  let hi = goalAt;
  while (lo > 0 && along[goalAt] - along[lo - 1] <= span) lo--;
  while (hi < verts.length - 1 && along[hi + 1] - along[goalAt] <= span) hi++;
  // Junctions can be far apart on a hill path: always look one each way.
  if (lo === goalAt && lo > 0) lo--;
  if (hi === goalAt && hi < verts.length - 1) hi++;
  let bi = -1;
  let bj = -1;
  let extra = Infinity;
  for (let i = lo; i <= hi; i++) {
    const out = tree.len[verts[i]];
    if (!isFinite(tree.cost[verts[i]])) continue;
    for (let j = i; j <= hi; j++) {
      if (!isFinite(tree.cost[verts[j]])) continue;
      const e = out + tree.len[verts[j]] - (along[j] - along[i]);
      if (e < extra - 1) {
        extra = e;
        bi = i;
        bj = j;
      }
    }
  }
  if (bi < 0 || c.stats.length + extra > 1.25 * D) return null;
  const up = tracePath(g, tree, verts[bi]);
  const down = tracePath(g, tree, verts[bj]);
  if (!up || !down) return null;
  const walk = joinWalks(
    { vertices: verts.slice(0, bi + 1), edges: c.walk.edges.slice(0, bi) },
    { vertices: [...up.vertices].reverse(), edges: [...up.edges].reverse() },
    down,
    { vertices: verts.slice(bj), edges: c.walk.edges.slice(bj) },
  );
  const made = finish(g, walk, D, c.shape === 'out-and-back' ? 'out-and-back' : undefined, c.stop, true);
  // Only worth having if the place is now actually on the way.
  return made && made.highlights.some((h) => h.id === idOf.get(goal)) ? { ...made, how: `${c.how}, detour` } : null;
}

interface Lake {
  /** Junctions on the shore path, in order round the water. */
  shore: number[];
  /** What it costs, round this lake, to leave the water's edge: a multiplier for each path near it that is not beside water. */
  away: Map<number, number>;
}

/**
 * Lakes, tarns and reservoirs of a size to walk round within the distance,
 * and pairs of neighbouring ones that could be walked round together
 * (Grasmere and Rydal Water). All the map keeps of a lake is the box it fits
 * in, so its shore is found from the paths: looking out from the middle of
 * the box in eight directions, the nearest path that runs beside water.
 */
function lakesToCircle(g: Graph, sLat: number, sLon: number, D: number): Lake[] {
  type Box = [number, number, number, number];
  const gapTo = (b: Box, lat: number, lon: number) => fastDist(lat, lon, Math.min(b[2], Math.max(b[0], lat)), Math.min(b[3], Math.max(b[1], lon)));
  const lakes: Box[] = [];
  for (const p of g.pois) {
    if (p.kind !== 'water' || !p.box || !p.name || /^(river|canal|stream)$/.test(p.sub ?? '')) continue;
    const [bs, bw, bn, be] = p.box;
    if (Math.max(fastDist(bs, bw, bn, bw), fastDist(bs, bw, bs, be)) < 300) continue;
    if (gapTo(p.box, sLat, sLon) > 0.5 * D) continue;
    lakes.push(p.box);
  }
  if (!lakes.length) return [];

  /** Shore points of one lake, and the paths about it that are not on the shore. */
  const about = (box: Box): { pts: number[]; away: number[] } => {
    const [bs, bw, bn, be] = box;
    const cLat = (bs + bn) / 2;
    const cLon = (bw + be) / 2;
    const mLat = 250 / 111000;
    const mLon = 250 / (111320 * Math.cos((cLat * Math.PI) / 180));
    const best = new Array<number>(8).fill(-1);
    const bestD = new Array<number>(8).fill(Infinity);
    const away: number[] = [];
    const seen = new Set<number>();
    for (let v = 0; v < g.vertexCount; v++) {
      const lat = g.vlat[v];
      const lon = g.vlon[v];
      if (lat < bs - mLat || lat > bn + mLat || lon < bw - mLon || lon > be + mLon) continue;
      let beside = false;
      for (const ei of g.adj[v]) {
        const wet = (g.scenicOf(ei)?.water ?? 0) >= 0.5 * g.edges[ei].len;
        if (wet) beside = true;
        else if (!seen.has(ei)) {
          seen.add(ei);
          away.push(ei);
        }
      }
      if (!beside) continue;
      const d = fastDist(cLat, cLon, lat, lon);
      const k = Math.floor(((Math.atan2(lat - cLat, (lon - cLon) * Math.cos((cLat * Math.PI) / 180)) + Math.PI) / (2 * Math.PI)) * 8) % 8;
      if (d < bestD[k]) {
        bestD[k] = d;
        best[k] = v;
      }
    }
    return { pts: best.filter((v) => v >= 0), away };
  };

  const found: { d: number; lake: Lake }[] = [];
  const consider = (box: Box, parts: { pts: number[]; away: number[] }[]) => {
    const [bs, bw, bn, be] = box;
    const h = fastDist(bs, bw, bn, bw);
    const w = fastDist(bs, bw, bs, be);
    // A lake is rounder than its box, but the path round it wanders.
    const round = 1.7 * (h + w);
    const d = gapTo(box, sLat, sLon);
    if (round + 2 * d < 0.6 * D || round + 2 * d > 1.3 * D) return;
    const cLat = (bs + bn) / 2;
    const cLon = (bw + be) / 2;
    const angle = (v: number) => Math.atan2(g.vlat[v] - cLat, (g.vlon[v] - cLon) * Math.cos((cLat * Math.PI) / 180));
    let pts = parts.flatMap((x) => x.pts);
    if (parts.length > 1) {
      // Of two lakes' shores, the outer side of each: looking out from between them, the furthest point each way.
      const far = new Array<number>(8).fill(-1);
      for (const v of pts) {
        const k = Math.floor(((angle(v) + Math.PI) / (2 * Math.PI)) * 8) % 8;
        if (far[k] < 0 || fastDist(cLat, cLon, g.vlat[v], g.vlon[v]) > fastDist(cLat, cLon, g.vlat[far[k]], g.vlon[far[k]])) far[k] = v;
      }
      pts = far.filter((v) => v >= 0);
    }
    pts = [...new Set(pts)].sort((x, y) => angle(x) - angle(y));
    if (pts.length < 3) return;
    const away = new Map<number, number>();
    for (const part of parts) for (const e of part.away) away.set(e, AWAY);
    found.push({ d, lake: { shore: pts, away } });
  };

  const each = lakes.map(about);
  lakes.forEach((box, i) => consider(box, [each[i]]));
  for (let i = 0; i < lakes.length; i++)
    for (let j = i + 1; j < lakes.length; j++) {
      const a = lakes[i];
      const b = lakes[j];
      // How far apart the two are, as near as their boxes say.
      const dLat = Math.max(0, Math.max(a[0], b[0]) - Math.min(a[2], b[2]));
      const dLon = Math.max(0, Math.max(a[1], b[1]) - Math.min(a[3], b[3]));
      if (fastDist(a[0], a[1], a[0] + dLat, a[1] + dLon) > 1200) continue;
      consider([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [each[i], each[j]]);
    }
  return found
    .sort((x, y) => x.d - y.d)
    .slice(0, 4)
    .map((f) => f.lake);
}

/** Going round a lake, a metre off the shore path counts as this many on it. */
const AWAY = 2;

export interface StopPoint extends LatLon {
  name: string;
}

/**
 * One-way walk candidates from `s` to each stop that lies about `target`
 * metres away on foot. With `via`, also walks that go by one of those places
 * on the way to a stop.
 */
export function generateLinear(g: Graph, s: number, target: number, stops: StopPoint[], opts: { via?: LatLon[] } = {}): Candidate[] {
  const out: Candidate[] = [];
  const sLat = g.vlat[s];
  const sLon = g.vlon[s];
  // Snap first: snapping can add vertices, which the search must know about.
  const snapped = stops.map((st) => {
    const crow = fastDist(sLat, sLon, st.lat, st.lon);
    if (crow > 1.05 * target || crow < 0.35 * target) return null;
    return g.snap(st, 120);
  });
  const viaVertex = snapVia(g, opts.via, (p) => {
    const crow = fastDist(sLat, sLon, p.lat, p.lon);
    return crow >= 0.15 * target && crow <= 0.8 * target;
  });
  const tree = search(g, s, { maxLen: 1.22 * target });
  // Stops come in clusters (both sides of a road, neighbouring stops): one walk per end point.
  const seen = new Set<number>();
  const ends: { vertex: number; stop: number }[] = [];
  snapped.forEach((sn, i) => {
    if (!sn || !isFinite(tree.cost[sn.vertex]) || seen.has(sn.vertex)) return;
    seen.add(sn.vertex);
    ends.push({ vertex: sn.vertex, stop: i });
    const l = tree.len[sn.vertex];
    if (l < 0.8 * target || l > 1.2 * target) return;
    const walk = tracePath(g, tree, sn.vertex);
    if (!walk) return;
    const c = finish(g, walk, target, 'linear', i);
    if (c) out.push(c);
  });

  // Walks that call at a wished-for place between 30% and 80% of the way.
  const mid = [...viaVertex].filter((v) => isFinite(tree.cost[v]) && tree.len[v] >= 0.3 * target && tree.len[v] <= 0.8 * target);
  for (const p of spread(g, s, mid, (v) => Math.abs(tree.len[v] - 0.55 * target), 6)) {
    const p1 = tracePath(g, tree, p);
    if (!p1) continue;
    const pen = new Map<number, number>();
    penalise(g, pen, p1);
    const onward = search(g, p, { maxLen: 1.2 * target - tree.len[p], penalty: pen });
    const fits = ends
      .map((e) => ({ ...e, total: tree.len[p] + onward.len[e.vertex] }))
      .filter((e) => isFinite(onward.cost[e.vertex]) && e.total >= 0.82 * target && e.total <= 1.18 * target)
      .sort((a, b) => Math.abs(a.total - target) - Math.abs(b.total - target))
      .slice(0, 3);
    for (const e of fits) {
      const p2 = tracePath(g, onward, e.vertex);
      if (!p2) continue;
      const c = finish(g, joinWalks(p1, p2), target, 'linear', e.stop);
      // Doubling back to reach the stop is not much of a one-way walk.
      if (c && c.stats.repeated <= 0.15 * c.stats.length) out.push(c);
    }
  }
  return out;
}

/** Share of the shorter route's length that the two routes have in common (0..1). */
export function overlap(g: Graph, a: Candidate, b: Candidate): number {
  const ground = (c: Candidate) => {
    const m = new Map<string, number>();
    for (const ei of c.walk.edges) {
      const e = g.edges[ei];
      m.set(`${e.way}:${e.i0}`, e.len);
    }
    return m;
  };
  const ga = ground(a);
  const gb = ground(b);
  let shared = 0;
  let la = 0;
  let lb = 0;
  for (const [k, l] of ga) {
    la += l;
    if (gb.has(k)) shared += l;
  }
  for (const l of gb.values()) lb += l;
  return shared / Math.max(1, Math.min(la, lb));
}

/** Highest-scoring candidates that are not near-duplicates of one another. */
export function pickDiverse(g: Graph, cands: Candidate[], max: number, maxOverlap = 0.6): Candidate[] {
  const sorted = [...cands].sort((a, b) => b.score - a.score);
  const chosen: Candidate[] = [];
  for (const c of sorted) {
    if (chosen.length >= max) break;
    if (chosen.every((o) => overlap(g, c, o) <= maxOverlap)) chosen.push(c);
  }
  return chosen;
}
