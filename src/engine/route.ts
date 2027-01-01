/** Shortest-path search over the walking network, and route assembly. */
import { Graph } from './graph';
import { fastDist } from './geo';
import { MIN_FACTOR, type Ground } from './profile';
import type { LandCrossed, ScenicLengths, WaterBeside } from './scenic';
import type { Kind } from './types';

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    const k = this.keys;
    const v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  /** Removes the smallest entry; read it first with topKey/topVal. */
  pop(): void {
    const k = this.keys;
    const v = this.vals;
    const key = k.pop()!;
    const val = v.pop()!;
    const n = k.length;
    if (n === 0) return;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && k[c + 1] < k[c]) c++;
      if (k[c] >= key) break;
      k[i] = k[c];
      v[i] = v[c];
      i = c;
    }
    k[i] = key;
    v[i] = val;
  }
  topKey(): number {
    return this.keys[0];
  }
  topVal(): number {
    return this.vals[0];
  }
}

export interface SearchOptions {
  /** Stop once this vertex is settled. */
  target?: number;
  /** Do not explore beyond this many metres from the source. */
  maxLen?: number;
  /** Extra cost multipliers per edge id (e.g. to discourage re-walking a path). */
  penalty?: Map<number, number>;
}

export interface SearchTree {
  source: number;
  /** Weighted cost from the source; Infinity if unreached. */
  cost: Float64Array;
  /** Real length in metres along the cheapest path. */
  len: Float64Array;
  /** Edge by which each vertex was reached, -1 for the source/unreached. */
  prev: Int32Array;
}

/** Dijkstra (A* when a target is given) from `source`. */
export function search(g: Graph, source: number, opts: SearchOptions = {}): SearchTree {
  const n = g.vertexCount;
  const cost = new Float64Array(n).fill(Infinity);
  const len = new Float64Array(n);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const heap = new MinHeap();
  const { target, maxLen = Infinity, penalty } = opts;
  const paidOpen = g.paidOpen;
  const tLat = target !== undefined ? g.vlat[target] : 0;
  const tLon = target !== undefined ? g.vlon[target] : 0;
  const h = (v: number) =>
    target === undefined ? 0 : fastDist(g.vlat[v], g.vlon[v], tLat, tLon) * MIN_FACTOR * 0.999;

  cost[source] = 0;
  heap.push(h(source), source);
  while (heap.size) {
    const x = heap.topVal();
    heap.pop();
    if (done[x]) continue;
    done[x] = 1;
    if (x === target) break;
    const cx = cost[x];
    const lx = len[x];
    for (const ei of g.adj[x]) {
      const e = g.edges[ei];
      const y = e.u === x ? e.v : e.u;
      if (done[y]) continue;
      const nl = lx + e.len;
      if (nl > maxLen) continue;
      let c = paidOpen && e.easy !== undefined ? e.easy : e.cost;
      if (penalty) {
        const m = penalty.get(ei);
        if (m !== undefined) c *= m;
      }
      const nc = cx + c;
      if (nc < cost[y]) {
        cost[y] = nc;
        len[y] = nl;
        prev[y] = ei;
        heap.push(nc + h(y), y);
      }
    }
  }
  return { source, cost, len, prev };
}

/** A walk through the network: vertices[i] —edges[i]→ vertices[i+1]. */
export interface Walk {
  vertices: number[];
  edges: number[];
}

export function tracePath(g: Graph, tree: SearchTree, to: number): Walk | null {
  if (!isFinite(tree.cost[to])) return null;
  const vertices = [to];
  const edges: number[] = [];
  let x = to;
  while (x !== tree.source) {
    const e = tree.prev[x];
    if (e < 0) return null;
    edges.push(e);
    x = g.other(e, x);
    vertices.push(x);
  }
  vertices.reverse();
  edges.reverse();
  return { vertices, edges };
}

export function shortestPath(g: Graph, from: number, to: number, opts: SearchOptions = {}): Walk | null {
  if (from === to) return { vertices: [from], edges: [] };
  return tracePath(g, search(g, from, { ...opts, target: to }), to);
}

export function joinWalks(...walks: Walk[]): Walk {
  const out: Walk = { vertices: [walks[0].vertices[0]], edges: [] };
  for (const w of walks) {
    out.edges.push(...w.edges);
    out.vertices.push(...w.vertices.slice(1));
  }
  return out;
}

/** Remove there-and-back spurs: an edge immediately followed by itself in reverse. */
export function stripSpurs(walk: Walk): Walk {
  const vertices = [walk.vertices[0]];
  const edges: number[] = [];
  for (let i = 0; i < walk.edges.length; i++) {
    const e = walk.edges[i];
    if (edges.length && edges[edges.length - 1] === e) {
      edges.pop();
      vertices.pop();
    } else {
      edges.push(e);
      vertices.push(walk.vertices[i + 1]);
    }
  }
  return { vertices, edges };
}

export interface WalkStats {
  length: number;
  byKind: Record<Kind, number>;
  /** Metres on recorded rights of way or waymarked routes. */
  rightOfWay: number;
  /** Metres on tracks/service roads with no recorded right for walkers. */
  unverified: number;
  /** Metres on hard, scrambly ground. */
  demanding: number;
  /** Metres on paths open to paying visitors only. */
  paid: number;
  /** Metres walked more than once. */
  repeated: number;
  /** Waymarked routes followed, longest share first. */
  trails: { name: string; length: number }[];
  /** Metres beside water, on the coast, in woodland, in open country or parkland — and somewhere grim. */
  scenic: ScenicLengths;
  /** Named rivers, lakes and beaches walked beside, longest first; `at` is how far along the walk the middle of that stretch is. */
  waters: (WaterBeside & { at: number })[];
  /** Named downs, commons, heaths, parks and woods crossed, longest first. */
  lands: (LandCrossed & { at: number })[];
  /** Metres on each kind of ground: sealed, firm, soft and rough. */
  ground: Record<Ground, number>;
  /** Metres of steps. */
  steps: number;
  /** Stiles to climb and kissing gates to go through, where the map records them. */
  stiles: number;
  gates: number;
  /** Metres recorded as having lighting. */
  lit: number;
  /** Metres that the tide covers, and metres across a military firing range. */
  tidal: number;
  range: number;
}

/** A stretch of a walk to be warned of: where it begins and ends, in metres from the start. */
export interface Hazard {
  kind: 'tidal' | 'range';
  from: number;
  to: number;
}

/**
 * Where on a walk the tide covers the way, and where it crosses a firing range: each as a stretch,
 * to the nearest edge of the graph. Stretches of a kind that all but touch are one stretch, and a
 * few metres of either are not worth a word.
 */
export function hazardsOf(g: Graph, walk: Walk): Hazard[] {
  const out: Hazard[] = [];
  const add = (kind: Hazard['kind'], from: number, to: number) => {
    const last = [...out].reverse().find((h) => h.kind === kind);
    if (last && from - last.to < 150) last.to = to;
    else out.push({ kind, from, to });
  };
  let at = 0;
  for (const ei of walk.edges) {
    const e = g.edges[ei];
    if ((e.tidal ?? 0) >= 10) add('tidal', at, at + e.len);
    if ((e.range ?? 0) >= 10) add('range', at, at + e.len);
    at += e.len;
  }
  return out
    .filter((h) => h.to - h.from >= (h.kind === 'tidal' ? 20 : 50))
    .map((h) => ({ kind: h.kind, from: Math.round(h.from), to: Math.round(h.to) }))
    .sort((a, b) => a.from - b.from);
}

export function walkStats(g: Graph, walk: Walk): WalkStats {
  const byKind: Record<Kind, number> = { path: 0, track: 0, lane: 0, road: 0 };
  let length = 0;
  let rightOfWay = 0;
  let unverified = 0;
  let demanding = 0;
  let paid = 0;
  let repeated = 0;
  let steps = 0;
  let stiles = 0;
  let gates = 0;
  let lit = 0;
  let tidal = 0;
  let range = 0;
  const ground: Record<Ground, number> = { hard: 0, firm: 0, soft: 0, rough: 0 };
  const scenic: ScenicLengths = { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 };
  const beside = new Map<string, number>();
  const across = new Map<string, number>();
  /** Where along the walk each of those falls: the sum of metres times distance, to be divided by the metres. */
  const moment = new Map<string, number>();
  const seen = new Set<string>();
  const trail = new Map<number, number>();
  for (const ei of walk.edges) {
    const e = g.edges[ei];
    const w = g.ways[e.way];
    length += e.len;
    byKind[w.kind] += e.len;
    if (w.rightOfWay || w.routes.length) rightOfWay += e.len;
    if (w.unverified) unverified += e.len;
    if (w.demanding) demanding += e.len;
    if (w.paid) paid += e.len;
    ground[w.ground] += e.len;
    if (w.steps) steps += e.len;
    if (w.lit) lit += e.len;
    stiles += e.stiles ?? 0;
    gates += e.gates ?? 0;
    tidal += e.tidal ?? 0;
    range += e.range ?? 0;
    // Split edges share their parent's stretch of way, so key on geometry not edge id.
    const key = e.geom ? `${e.way}:${e.u}:${e.v}` : `${e.way}:${e.i0}`;
    const again = seen.has(key);
    if (again) repeated += e.len;
    else seen.add(key);
    for (const r of w.routes) trail.set(r, (trail.get(r) ?? 0) + e.len);
    const sc = g.scenicOf(ei);
    if (sc) {
      scenic.water += sc.water;
      scenic.coast += sc.coast;
      scenic.wood += sc.wood;
      scenic.open += sc.open;
      scenic.grim += sc.grim;
      scenic.loud += sc.loud;
      const mid = length - e.len / 2;
      if (w.beside && !again) {
        const m = sc.water + sc.coast;
        beside.set(w.beside, (beside.get(w.beside) ?? 0) + m);
        moment.set(w.beside, (moment.get(w.beside) ?? 0) + m * mid);
      }
      if (w.on && !again) {
        const m = Math.min(e.len, sc.wood + sc.open);
        across.set(w.on, (across.get(w.on) ?? 0) + m);
        moment.set(`on ${w.on}`, (moment.get(`on ${w.on}`) ?? 0) + m * mid);
      }
    }
  }
  const trails = [...trail.entries()]
    .map(([r, l]) => ({ name: g.routes[r].name, length: l }))
    .sort((a, b) => b.length - a.length);
  const waters = [...beside.entries()].map(([name, l]) => ({ name, length: l, at: l > 0 ? moment.get(name)! / l : length / 2 })).sort((a, b) => b.length - a.length);
  const lands = [...across.entries()].map(([name, l]) => ({ name, length: l, at: l > 0 ? moment.get(`on ${name}`)! / l : length / 2 })).sort((a, b) => b.length - a.length);
  return { length, byKind, rightOfWay, unverified, demanding, paid, repeated, trails, scenic, waters, lands, ground, steps, stiles: Math.round(stiles), gates: Math.round(gates), lit, tidal, range };
}

/** Flat [lat, lon, …] line for a walk. */
export function walkCoords(g: Graph, walk: Walk): number[] {
  const out: number[] = [];
  if (!walk.edges.length) {
    const v = walk.vertices[0];
    return [g.vlat[v], g.vlon[v]];
  }
  for (let i = 0; i < walk.edges.length; i++) {
    const c = g.edgeCoords(walk.edges[i], walk.vertices[i]);
    for (let j = i === 0 ? 0 : 2; j < c.length; j++) out.push(c[j]);
  }
  return out;
}
