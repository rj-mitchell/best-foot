/**
 * The walking network: OSM ways joined at shared nodes, with runs of
 * plain shape points collapsed so that vertices are only junctions and ends.
 */
import { withHeritage } from './heritage';
import { HILLS, hillFor, hillsIn, plainName, sameHillName } from './hills';
import { fastDist, projectOnSegment, type LatLon, inScotland } from './geo';
import { MIN_FACTOR, PAID, barrierCost, classifyWay, type WayClass } from './profile';
import { nodeUses } from './osm';
import { mergeScenic, riskAlong, scenicAlong, scenicFlags, taste, TIDAL, type ScenicLengths } from './scenic';
import type { OsmRoute, OsmWay, Poi, TileData } from './types';

export interface GraphWay extends WayClass {
  id: number;
  tags: Record<string, string>;
  coords: number[];
  /** Scenery at each point of `coords` (see scenic.ts), if any. */
  scenic?: string;
  /** Ground to be warned about at each point (see TIDAL and RANGE in scenic.ts), if any. */
  risk?: string;
  /** The named water it runs beside, if any. */
  beside?: string;
  /** The named land it crosses, if any. */
  on?: string;
  /** Indices into `coords` of the stiles and kissing gates on it, if any. */
  stiles?: number[];
  gates?: number[];
  /** Indices into Graph.routes of waymarked routes using this way. */
  routes: number[];
  /** Edge ids cut from this way, in order along it. */
  edges: number[];
}

export interface Edge {
  u: number;
  v: number;
  /** Length in metres. */
  len: number;
  /** Routing cost (length × way factor). */
  cost: number;
  way: number;
  /** Shape runs from way.coords[i0] to way.coords[i1] unless `geom` is set. */
  i0: number;
  i1: number;
  /** On a path for paying visitors: what it would cost to walk for someone who has paid to be there. */
  easy?: number;
  /** Stiles and kissing gates crossed along it, where there are any. */
  stiles?: number;
  gates?: number;
  /** Metres of it that the tide covers, and metres on a military firing range, where there are any. */
  tidal?: number;
  range?: number;
  /** Explicit flat lat/lon shape from u to v, for edges split at a snapped point. */
  geom?: number[];
  /** For a split half: the whole edge it was cut from. */
  parent?: number;
  /** For a whole edge: where it has been cut by snapping, in order along it. */
  cuts?: Cut[];
  /** For a whole edge: halves cut from it by snapping. */
  kids?: number[];
}

/** A point part way along an edge at which a vertex has been made. */
interface Cut {
  /** Metres from the edge's start. */
  at: number;
  /** The segment of the way it falls on, and the point itself. */
  seg: number;
  lat: number;
  lon: number;
  vertex: number;
}

export interface Snap {
  vertex: number;
  /** Distance in metres from the requested point to the network. */
  dist: number;
  lat: number;
  lon: number;
}

/** How far scenery sways the choice of route on each kind of ground. */
const SCENIC_PULL: Record<GraphWay['kind'], number> = { path: 1, track: 1, lane: 0.6, road: 0.3 };

/**
 * The map's places with the listed summits made sure of: a summit the map has without a name or a
 * height is given the list's, and one the map has not got at all is added (its id says so).
 */
function withListed(pois: Poi[]): Poi[] {
  if (!HILLS.length || !pois.length) return pois;
  let south = 90, north = -90, west = 180, east = -180;
  for (const p of pois) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lon < west) west = p.lon;
    if (p.lon > east) east = p.lon;
  }
  const here = hillsIn([south, west, north, east]);
  if (!here.length) return pois;
  // Each hill goes to one place on the map: the one of its name if there is one, else the nearest.
  const best = new Map<number, { p: Poi; off: number }>();
  for (const p of pois) {
    if (p.kind !== 'peak') continue;
    const hill = hillFor(p);
    if (!hill) continue;
    const off = fastDist(p.lat, p.lon, hill.lat, hill.lon) + (p.name && sameHillName(p.name, hill.name) ? 0 : 1000);
    const have = best.get(hill.id);
    if (!have || off < have.off) best.set(hill.id, { p, off });
  }
  const out = pois.map((p) => {
    if (p.kind !== 'peak') return p;
    const hill = hillFor(p);
    if (!hill || best.get(hill.id)!.p !== p) return { ...p, hill: 0 };
    return { ...p, hill: hill.id, name: p.name ?? plainName(hill.name), ele: p.ele ?? hill.m };
  });
  for (const h of here) if (!best.has(h.id)) out.push({ id: `hill:${h.id}`, kind: 'peak', name: plainName(h.name), lat: h.lat, lon: h.lon, ele: h.m, hill: h.id });
  return out;
}

/** Peaks of known height, each with how far it is to the nearest higher one (see Poi.dominance). */
function withDominance(pois: Poi[]): Poi[] {
  const peaks = pois.filter((p) => p.kind === 'peak' && p.ele !== undefined);
  if (!peaks.length) return pois;
  const far = new Map<string, number>();
  for (const p of peaks) {
    let d = 10000;
    for (const q of peaks) {
      if (q.ele! <= p.ele! || q === p) continue;
      const x = fastDist(p.lat, p.lon, q.lat, q.lon);
      if (x < d) d = x;
    }
    far.set(p.id, d);
  }
  return pois.map((p) => (far.has(p.id) ? { ...p, dominance: far.get(p.id) } : p));
}

/** How far from its centre a place of each size is taken to be built up. */
const SETTLEMENT_RADIUS: Record<string, number> = { city: 2500, town: 1000, suburb: 600, village: 450, hamlet: 150 };
const ROAD = /^(unclassified|tertiary|secondary|primary|trunk)(_link)?$/;

/** How much longer a metre of grim surroundings feels. */
const GRIM_PUSH = 0.6;
/**
 * Each metre that the tide covers costs this many more: such ground is crossed only where there is no
 * other way (an island's causeway), never for the sake of a nicer walk.
 */
const TIDE_PUSH = 9;
/** …and how much more again right beside a motorway or dual carriageway. */
const LOUD_PUSH = 1.4;

function polylineLength(c: number[], i0: number, i1: number): number {
  let d = 0;
  for (let i = i0; i < i1; i++) d += fastDist(c[2 * i], c[2 * i + 1], c[2 * i + 2], c[2 * i + 3]);
  return d;
}

export class Graph {
  ways: GraphWay[] = [];
  routes: OsmRoute[] = [];
  pois: Poi[] = [];
  edges: Edge[] = [];
  vlat: number[] = [];
  vlon: number[] = [];
  /** Edge ids touching each vertex. */
  adj: number[][] = [];
  /**
   * Set while planning a walk for someone who means to pay to go in: paths
   * for paying visitors then cost what a public path would (see PAID).
   */
  paidOpen = false;
  /** Connected-component id per vertex, and total path length of each component. */
  comp: number[] = [];
  compLen: number[] = [];

  get vertexCount(): number {
    return this.vlat.length;
  }

  static fromTiles(tiles: TileData[]): Graph {
    const ways = new Map<number, OsmWay>();
    const routes = new Map<number, OsmRoute>();
    const pois = new Map<string, Poi>();
    for (const t of tiles) {
      for (const w of t.ways) {
        // The same way can arrive from two downloads, each knowing only the scenery in its own area.
        const have = ways.get(w.id);
        // …and each naming only the junctions it can see (see packTile): between them they have them all.
        const nodes = have && have.nodes.length === w.nodes.length && have.nodes.some((n, i) => n !== w.nodes[i]) ? w.nodes.map((n, i) => n || have.nodes[i]) : w.nodes;
        ways.set(
          w.id,
          have && (nodes !== w.nodes || have.scenic !== w.scenic || have.beside !== w.beside || have.on !== w.on || have.risk !== w.risk)
            ? { ...w, nodes, scenic: mergeScenic(have.scenic, w.scenic), risk: mergeScenic(have.risk, w.risk), beside: have.beside ?? w.beside, on: have.on ?? w.on }
            : w,
        );
      }
      for (const r of t.routes) {
        const have = routes.get(r.id);
        if (have) have.ways = [...new Set([...have.ways, ...r.ways])];
        else routes.set(r.id, { ...r, ways: [...r.ways] });
      }
      for (const p of t.pois) pois.set(p.id, p);
    }
    return Graph.build([...ways.values()], [...routes.values()], [...pois.values()]);
  }

  static build(osmWays: OsmWay[], routes: OsmRoute[], pois: Poi[] = []): Graph {
    const g = new Graph();
    g.routes = routes;
    g.pois = withHeritage(withDominance(withListed(pois)));

    const wayRoutes = new Map<number, number[]>();
    routes.forEach((r, ri) => {
      for (const id of r.ways) {
        const list = wayRoutes.get(id);
        if (list) list.push(ri);
        else wayRoutes.set(id, [ri]);
      }
    });

    // Towns and villages, for telling a street from a road: [lat, lon, radius in metres].
    const settlements: number[] = [];
    for (const p of pois) {
      const r = p.kind === 'place' ? SETTLEMENT_RADIUS[p.place ?? ''] : undefined;
      if (r) settlements.push(p.lat, p.lon, r);
    }
    const builtUp = (w: OsmWay): boolean => {
      if (!settlements.length || !ROAD.test(w.tags.highway ?? '')) return false;
      const mid = (w.coords.length >> 2) << 1;
      for (let i = 0; i < settlements.length; i += 3)
        if (fastDist(w.coords[mid], w.coords[mid + 1], settlements[i], settlements[i + 1]) < settlements[i + 2]) return true;
      return false;
    };

    // Keep walkable ways only.
    const kept: OsmWay[] = [];
    for (const w of osmWays) {
      const onRoute = wayRoutes.get(w.id) ?? [];
      const cls = classifyWay(w.tags, onRoute.length > 0, builtUp(w), inScotland({ lat: w.coords[0], lon: w.coords[1] }));
      if (!cls) continue;
      kept.push(w);
      g.ways.push({ id: w.id, tags: w.tags, coords: w.coords, scenic: w.scenic, risk: w.risk, beside: w.beside, on: w.on, stiles: w.stiles, gates: w.gates, routes: onRoute, edges: [], ...cls });
    }

    // A node becomes a vertex if it ends a way or is used more than once. (A point with no id, 0,
    // is one a ready-made tile knows to join nothing: see packTile.)
    const uses = nodeUses(kept);
    uses.delete(0);
    const vertexOf = new Map<number, number>();
    const vertex = (node: number, lat: number, lon: number): number => {
      let v = vertexOf.get(node);
      if (v === undefined) {
        v = g.vlat.length;
        vertexOf.set(node, v);
        g.vlat.push(lat);
        g.vlon.push(lon);
        g.adj.push([]);
      }
      return v;
    };

    kept.forEach((w, wi) => {
      const n = w.nodes;
      let i0 = 0;
      for (let i = 1; i < n.length; i++) {
        if (i < n.length - 1 && (uses.get(n[i]) ?? 0) < 2) continue;
        const u = vertex(n[i0], w.coords[2 * i0], w.coords[2 * i0 + 1]);
        const v = vertex(n[i], w.coords[2 * i], w.coords[2 * i + 1]);
        // Two junctions within half a metre can land on one spot in a tile's rounded positions: still a step.
        const len = Math.max(polylineLength(w.coords, i0, i), u === v ? 0 : 0.1);
        if (len > 0) {
          // Water, coast, woods and open country draw the route towards them — most on paths, least on roads.
          const gw = g.ways[wi];
          // and industry, car parks and motorways push it away, whatever is underfoot.
          let sway = 1;
          if (gw.scenic) {
            const sc = scenicAlong(w.coords, gw.scenic, i0, i);
            sway = (1 - sc.appeal * SCENIC_PULL[gw.kind] * taste.weight) * (1 + (taste.weight * (GRIM_PUSH * sc.grim + LOUD_PUSH * sc.loud)) / (sc.length || 1));
          }
          // Stiles and gates on this stretch (one at the far end of the way belongs to its last stretch).
          const on = (at: number[] | undefined) => {
            let k = 0;
            if (at) for (const x of at) if ((x >= i0 && x < i) || (x === i && i === n.length - 1)) k++;
            return k;
          };
          const stiles = on(w.stiles);
          const gates = on(w.gates);
          // Ground the tide covers: a causeway mapped as tidal, or any path out over mud and sand flats.
          const risk = riskAlong(w.coords, gw.risk, i0, i);
          const tidal = w.tags.tidal === 'yes' ? len : Math.min(len, risk.tidal);
          const held = barrierCost(stiles, gates) + TIDE_PUSH * tidal;
          const cost = len * Math.max(MIN_FACTOR, gw.factor * sway) + held;
          g.addEdge({
            u,
            v,
            len,
            cost,
            way: wi,
            i0,
            i1: i,
            easy: gw.paid ? len * Math.max(MIN_FACTOR, (gw.factor / PAID) * sway) + held : undefined,
            ...(stiles ? { stiles } : {}),
            ...(gates ? { gates } : {}),
            ...(tidal > 1 ? { tidal } : {}),
            ...(risk.range > 1 ? { range: Math.min(len, risk.range) } : {}),
          });
        }
        i0 = i;
      }
    });

    g.computeComponents();
    return g;
  }

  /** Metres of each kind of scenery along an edge. */
  scenicOf(ei: number): ScenicLengths | null {
    const e = this.edges[ei];
    const w = this.ways[e.way];
    if (!w.scenic) return null;
    const all = scenicAlong(w.coords, w.scenic, e.i0, e.i1);
    // Half of an edge cut in two by a snapped point: its share of the whole.
    const k = e.geom && all.length ? e.len / all.length : 1;
    return { water: all.water * k, coast: all.coast * k, wood: all.wood * k, open: all.open * k, grim: all.grim * k, loud: all.loud * k };
  }

  private addEdge(e: Edge, register = true): number {
    const id = this.edges.length;
    this.edges.push(e);
    this.adj[e.u].push(id);
    if (e.v !== e.u) this.adj[e.v].push(id);
    if (register) this.ways[e.way].edges.push(id);
    return id;
  }

  private computeComponents(): void {
    const n = this.vertexCount;
    this.comp = new Array(n).fill(-1);
    this.compLen = [];
    for (let s = 0; s < n; s++) {
      if (this.comp[s] !== -1) continue;
      const c = this.compLen.length;
      let total = 0;
      const stack = [s];
      this.comp[s] = c;
      while (stack.length) {
        const x = stack.pop()!;
        for (const ei of this.adj[x]) {
          const e = this.edges[ei];
          if (e.u === x) total += e.len;
          const y = e.u === x ? e.v : e.u;
          if (this.comp[y] === -1) {
            this.comp[y] = c;
            stack.push(y);
          }
        }
      }
      this.compLen.push(total);
    }
  }

  /** An edge plus the edges that cover the same ground (its split halves or its parent). */
  sameGround(edge: number): number[] {
    const e = this.edges[edge];
    if (e.parent !== undefined) return [edge, e.parent];
    return e.kids ? [edge, ...e.kids] : [edge];
  }

  other(edge: number, vertex: number): number {
    const e = this.edges[edge];
    return e.u === vertex ? e.v : e.u;
  }

  /** Flat lat/lon shape of an edge, oriented to start at `from`. */
  edgeCoords(edge: number, from: number): number[] {
    const e = this.edges[edge];
    const shape = e.geom ?? this.ways[e.way].coords.slice(2 * e.i0, 2 * e.i1 + 2);
    if (from === e.u) return shape;
    const out: number[] = new Array(shape.length);
    for (let i = 0, j = shape.length - 2; j >= 0; i += 2, j -= 2) {
      out[i] = shape[j];
      out[i + 1] = shape[j + 1];
    }
    return out;
  }

  /**
   * Attach a point to the network: finds the nearest spot on any way (ignoring
   * tiny disconnected fragments), and returns a vertex there, splitting the
   * edge if the spot is mid-way along one.
   */
  snap(p: LatLon, maxDist = 600, publicOnly = false): Snap | null {
    // Only the ways that come near enough to matter are looked at: on a long walk's worth of map
    // there are hundreds of thousands, and hundreds of places to attach.
    const near = this.waysNear(p, maxDist);
    const pass = (minCompLen: number, dry: boolean): Snap | null => {
      let best = Infinity;
      let bw = -1;
      let bi = -1;
      let bp = { t: 0, lat: 0, lon: 0, dist: 0 };
      const dLatMax = maxDist / 111000;
      for (const wi of near) {
        const w = this.ways[wi];
        if (!w.edges.length || (publicOnly && w.paid)) continue;
        if (this.compLen[this.comp[this.edges[w.edges[0]].u]] < minCompLen) continue;
        if (dry && w.tags.tidal === 'yes') continue;
        const c = w.coords;
        for (let i = 0; i + 3 < c.length; i += 2) {
          if (dry && w.risk && scenicFlags(w.risk, i / 2) & scenicFlags(w.risk, i / 2 + 1) & TIDAL) continue;
          const dl = Math.min(Math.abs(c[i] - p.lat), Math.abs(c[i + 2] - p.lat));
          if (dl > dLatMax && (c[i] - p.lat) * (c[i + 2] - p.lat) > 0) continue;
          const pr = projectOnSegment(p.lat, p.lon, c[i], c[i + 1], c[i + 2], c[i + 3]);
          if (pr.dist < best) {
            best = pr.dist;
            bw = wi;
            bi = i / 2;
            bp = pr;
          }
        }
      }
      if (bw < 0 || best > maxDist) return null;
      return { vertex: this.vertexAt(bw, bi, bp.lat, bp.lon), dist: best, lat: bp.lat, lon: bp.lon };
    };
    // Prefer the connected network; fall back to fragments only if nothing else is near. And prefer dry
    // land: a place by the shore is not to be begun from (or a ride caught at) a path the tide covers.
    return pass(2000, true) ?? pass(2000, false) ?? pass(0, false);
  }

  /** Ways by the squares of a grid (about 550 m) that their extent touches: made when first wanted, and again if ways are added. */
  private wayGrid: { n: number; cells: Map<number, number[]>; seen: Uint32Array; tick: number } | null = null;

  /** The ways whose extent comes within `maxDist` metres of a point (and a margin), in their own order. */
  private waysNear(p: LatLon, maxDist: number): number[] {
    const CELL = 0.005;
    const WIDE = 0.008;
    const key = (cy: number, cx: number) => (cy + 20000) * 65536 + (cx + 30000);
    if (!this.wayGrid || this.wayGrid.n !== this.ways.length) {
      const cells = new Map<number, number[]>();
      for (let wi = 0; wi < this.ways.length; wi++) {
        const c = this.ways[wi].coords;
        if (c.length < 4) continue;
        let s = 90, n = -90, w = 180, e = -180;
        for (let i = 0; i + 1 < c.length; i += 2) {
          if (c[i] < s) s = c[i];
          if (c[i] > n) n = c[i];
          if (c[i + 1] < w) w = c[i + 1];
          if (c[i + 1] > e) e = c[i + 1];
        }
        for (let cy = Math.floor(s / CELL); cy <= Math.floor(n / CELL); cy++)
          for (let cx = Math.floor(w / WIDE); cx <= Math.floor(e / WIDE); cx++) {
            const k = key(cy, cx);
            const list = cells.get(k);
            if (list) list.push(wi);
            else cells.set(k, [wi]);
          }
      }
      this.wayGrid = { n: this.ways.length, cells, seen: new Uint32Array(this.ways.length), tick: 0 };
    }
    const g = this.wayGrid;
    // A tenth more than asked, since distances are measured a little differently from degrees.
    const dLat = (maxDist * 1.1) / 111000;
    const dLon = dLat / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180));
    const tick = ++g.tick;
    const out: number[] = [];
    for (let cy = Math.floor((p.lat - dLat) / CELL); cy <= Math.floor((p.lat + dLat) / CELL); cy++)
      for (let cx = Math.floor((p.lon - dLon) / WIDE); cx <= Math.floor((p.lon + dLon) / WIDE); cx++)
        for (const wi of g.cells.get(key(cy, cx)) ?? []) {
          if (g.seen[wi] === tick) continue;
          g.seen[wi] = tick;
          out.push(wi);
        }
    // In the ways' own order, so that of two spots equally near the same one is chosen as ever.
    return out.sort((a, b) => a - b);
  }

  /** Vertex at parameter t along segment `seg` of way `wi`, creating one if needed. */
  private vertexAt(wi: number, seg: number, lat: number, lon: number): number {
    const w = this.ways[wi];
    const ei = w.edges.find((id) => this.edges[id].i0 <= seg && seg < this.edges[id].i1);
    if (ei === undefined) return this.edges[w.edges[0]].u;
    const e = this.edges[ei];
    const c = w.coords;
    const before = polylineLength(c, e.i0, seg) + fastDist(c[2 * seg], c[2 * seg + 1], lat, lon);
    if (before < 3) return e.u;
    if (e.len - before < 3) return e.v;
    // Somewhere this edge has been cut already is the same place again.
    const cuts = (e.cuts ??= []);
    const same = cuts.find((k) => Math.abs(k.at - before) < 3);
    if (same) return same.vertex;
    const x = this.vlat.length;
    this.vlat.push(lat);
    this.vlon.push(lon);
    this.adj.push([]);
    this.comp.push(this.comp[e.u]);
    const head = c.slice(2 * e.i0, 2 * seg + 2);
    head.push(lat, lon);
    const tail = [lat, lon, ...c.slice(2 * seg + 2, 2 * e.i1 + 2)];
    const base = { way: wi, i0: e.i0, i1: e.i1, parent: ei };
    // (A stile on a stretch cut in two is shared between the halves by length: near enough for a count along a whole walk.)
    const share = (len: number) => ({
      ...(e.stiles ? { stiles: (e.stiles * len) / e.len } : {}),
      ...(e.gates ? { gates: (e.gates * len) / e.len } : {}),
      ...(e.tidal ? { tidal: (e.tidal * len) / e.len } : {}),
      ...(e.range ? { range: (e.range * len) / e.len } : {}),
    });
    const rest = e.len - before;
    const perMetre = e.cost / e.len;
    const easy = (len: number) => (e.easy === undefined ? undefined : (len * e.easy) / e.len);
    const a = this.addEdge({ ...base, u: e.u, v: x, len: before, cost: before * perMetre, easy: easy(before), geom: head, ...share(before) }, false);
    const b = this.addEdge({ ...base, u: x, v: e.v, len: rest, cost: rest * perMetre, easy: easy(rest), geom: tail, ...share(rest) }, false);
    (e.kids ??= []).push(a, b);
    // Two points on the same stretch of path are joined to each other directly as well: without
    // that, the way from one to the other would be out to the end of the stretch and back.
    const link = (k: Cut, first: boolean) => {
      const [p, q] = first ? [k, { at: before, seg, lat, lon, vertex: x }] : [{ at: before, seg, lat, lon, vertex: x }, k];
      const len = q.at - p.at;
      const geom = [p.lat, p.lon, ...c.slice(2 * p.seg + 2, 2 * q.seg + 2), q.lat, q.lon];
      (e.kids ??= []).push(this.addEdge({ ...base, u: p.vertex, v: q.vertex, len, cost: len * perMetre, easy: easy(len), geom, ...share(len) }, false));
    };
    const at = cuts.findIndex((k) => k.at > before);
    const prev = at < 0 ? cuts[cuts.length - 1] : cuts[at - 1];
    const next = at < 0 ? undefined : cuts[at];
    if (prev) link(prev, true);
    if (next) link(next, false);
    cuts.splice(at < 0 ? cuts.length : at, 0, { at: before, seg, lat, lon, vertex: x });
    return x;
  }
}
