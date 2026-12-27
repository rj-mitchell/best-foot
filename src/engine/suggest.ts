/**
 * Proposes walks of a target length from a start point: circular routes built
 * from two or three legs that avoid re-walking the same ground, and one-way
 * routes ending at public transport stops.
 */
import { angleDiff, bearing, fastDist, type LatLon } from './geo';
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
import { taste } from './scenic';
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
      w = SOLID.test(sub) ? 0.5 : 0.4;
      break;
    case 'wood':
      w = 0.15;
      break;
  }
  // An article, that is: a bare catalogue entry is no sign of note, since every listed barn has one.
  if (w && p.info?.wikipedia) w = Math.min(1.2, w * 1.3 + 0.1);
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
  // Scenery: the share of the walk beside water or on the coast, and (for less) in woods and open country.
  const scenery = Math.min(1, (s.scenic.coast + s.scenic.water + 0.55 * s.scenic.wood + 0.5 * s.scenic.open) / L / 0.7);
  // Places of interest, with less and less added by each one more.
  const interest = 1 - Math.exp(-interestAlong(c.highlights) / 2.2);
  const refresh = c.highlights.some((h) => isRefreshment(h.kind)) ? 1 : 0;
  const terms: Record<string, number> = {
    length: 0.3 * distFit,
    offRoad: 0.3 * natural,
    waymarked: 0.08 * waymarked,
    scenery: 0.22 * taste.weight * scenery,
    interest: (0.07 + 0.13 * taste.weight) * interest,
    refreshment: 0.03 * refresh,
    grim: -0.3 * taste.weight * Math.min(1, s.scenic.grim / L / 0.25),
    // Right beside a motorway is worse than anything else on the list: a tenth of the walk there costs as much as the wrong length.
    motorway: -0.3 * taste.weight * Math.min(1, s.scenic.loud / L / 0.1),
    busyRoad: -0.45 * (s.byKind.road / L),
    unverified: -0.15 * (s.unverified / L),
    demanding: -0.1 * (s.demanding / L),
  };
  if (c.shape === 'linear') {
    terms.shape = 0.2;
  } else {
    const round = Math.min(1, (4 * Math.PI * enclosedArea(c.coords)) / (L * L) / 0.35);
    terms.fresh = 0.16 * fresh;
    terms.shape = 0.1 * round - (c.shape === 'out-and-back' ? 0.12 : 0);
  }
  return terms;
}

function scoreCandidate(c: Omit<Candidate, 'score'>, target: number): number {
  let score = 0;
  for (const v of Object.values(scoreTerms(c, target))) score += v;
  return score;
}

/** A walk made some other way (a planned route, a well-known walk), rated as a suggestion would be. */
export function rateWalk(g: Graph, walk: Walk, target: number, shape?: Shape): Candidate | null {
  return finish(g, walk, target, shape);
}

function finish(
  g: Graph,
  raw: Walk,
  target: number,
  forced?: Shape,
  stop?: number,
): Candidate | null {
  const walk = forced === 'out-and-back' || forced === 'linear' ? raw : stripSpurs(raw);
  if (walk.edges.length < 2) return null;
  const stats = walkStats(g, walk);
  const frac = stats.repeated / stats.length;
  const shape: Shape = forced ?? (frac < 0.12 ? 'loop' : frac < 0.6 ? 'lollipop' : 'out-and-back');
  const coords = walkCoords(g, walk);
  const base = { shape, walk, stats, coords, highlights: findHighlights(g.pois, coords), stop };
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

/** Circular walk candidates of about `target` metres from vertex `s`. */
export function generateLoops(g: Graph, s: number, target: number, opts: LoopOptions = {}): Candidate[] {
  const D = target;
  const out: Candidate[] = [];
  const sLat = g.vlat[s];
  const sLon = g.vlon[s];
  const bearingOf = (v: number) => bearing(sLat, sLon, g.vlat[v], g.vlon[v]);

  // Vertices next to something worth walking to make attractive turning points: the more
  // interesting, the stronger the pull. (Snapping can add vertices, so it has to happen before any search.)
  const pull = new Map<number, number>();
  for (const p of g.pois) {
    if (p.box) continue; // lakes, beaches and edges are followed, not turned at
    const w = interestOf(p);
    if (w < 0.3 || fastDist(sLat, sLon, p.lat, p.lon) > 0.55 * D) continue;
    const sn = g.snap(p, 80);
    if (sn && w > (pull.get(sn.vertex) ?? 0)) pull.set(sn.vertex, w);
  }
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
    // Best second turning point on each side of the outward leg.
    const side: (Pick | null)[] = [null, null];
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
      const k = (bx - ba + 360) % 360 < 180 ? 0 : 1;
      if (!side[k] || q < side[k]!.q) side[k] = { v: x, q };
    }
    for (const pick of side) {
      if (!pick) continue;
      const p2 = tracePath(g, tree1, pick.v);
      if (!p2) continue;
      const pen2 = new Map(pen);
      penalise(g, pen2, p2);
      const p3 = shortestPath(g, pick.v, s, { penalty: pen2, maxLen: 0.7 * D });
      if (!p3) continue;
      const c = finish(g, joinWalks(p1, p2, p3), D);
      if (c) out.push(c);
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
      if (c) out.push(c);
    }
    // A straight there-and-back, in case nothing better exists (or the goal is worth it).
    const rev: Walk = { vertices: [...p1.vertices].reverse(), edges: [...p1.edges].reverse() };
    const oab = finish(g, joinWalks(p1, rev), D, 'out-and-back');
    if (oab) out.push(oab);
  }

  return out.filter((c) => c.stats.length >= 0.78 * D && c.stats.length <= 1.25 * D);
}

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
