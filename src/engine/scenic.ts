/**
 * Scenery: which stretches of path run beside water, along the coast, through
 * woodland or across open country — and which run through industrial estates
 * and car parks or beside a motorway.
 *
 * The map's rivers, lakes, coastline, woods, heaths, parks, nature reserves,
 * industrial land, car parks and trunk roads are compared with every path once, when an area is first read, and boiled
 * down to one character per path point (`OsmWay.scenic`). The shapes themselves
 * are then thrown away, so stored tiles barely grow.
 */
import { fastDist, projectOnSegment } from './geo';
import type { OsmWay } from './types';

/**
 * How much scenery and places of interest sway the choice of walk: 1 is the
 * app's normal setting, 0 ignores them (used to measure what difference they make).
 */
export const taste = { weight: 1 };

/** Bits of the per-point scenery flag. */
export const WATER = 1;
export const WOOD = 2;
export const OPEN = 4;
export const COAST = 8;
/** Somewhere you would rather not walk: industry, car parks, a motorway or main road within earshot. */
export const GRIM = 16;
/** Right beside a motorway or dual carriageway: worse again. Only ever set along with GRIM. */
export const LOUD = 32;

/**
 * Ground to be warned about, kept apart from the scenery (`OsmWay.risk`, a digit a point like `scenic`):
 * sand and mud the tide covers, and military firing ranges.
 */
export const TIDAL = 1;
export const RANGE = 2;
/** Where the two sit while a point's flags are being worked out, above the six scenery bits. */
const RISK_SHIFT = 6;

export type ScenicClass = 'water' | 'coast' | 'wood' | 'open' | 'grim' | 'tidal' | 'range';

export interface ScenicFeature {
  cls: ScenicClass;
  /** A closed shape (lake, wood) rather than a line (river, coastline). */
  area: boolean;
  /** For a line, how near (m) a path must be to count; a sensible default otherwise. */
  reach?: number;
  /** For roads: how close (m) counts as right beside the traffic. */
  loud?: number;
  /** What the river, lake or beach is called, if anything. */
  name?: string;
  /** Flat [lat, lon, …] lines. For an area: its rings, whole or in pieces, in any order. */
  lines: number[][];
}

/**
 * What kind of scenery a mapped object is, from its tags, or null if none.
 * `buildQuery` in osm.ts and the filter list in scripts/build-tiles.sh fetch
 * exactly the objects this recognises: change them together.
 */
export function scenicClass(t: Record<string, string>): { cls: ScenicClass; area: boolean; reach?: number; loud?: number } | null {
  if (t.natural === 'coastline') return { cls: 'coast', area: false };
  // Sand and mud flats that the tide covers. (A beach is not one of these: its top is dry.)
  if (t.wetland === 'tidalflat' || (t.tidal === 'yes' && /^(mud|sand|shoal|wetland)$/.test(t.natural ?? ''))) return { cls: 'tidal', area: true };
  // Where the forces fire live rounds: open to walk across on some days and shut on others.
  if (/^(danger_area|range)$/.test(t.military ?? '')) return { cls: 'range', area: true };
  // A beach is as often on a lake as on the sea, and the sea's has the coastline along it anyway.
  if (t.natural === 'beach') return { cls: 'water', area: true };
  if (t.waterway === 'river' || t.waterway === 'canal') {
    // Culverted and tunnelled water can't be seen.
    if ((t.tunnel && t.tunnel !== 'no') || t.covered === 'yes') return null;
    return { cls: 'water', area: false };
  }
  if (t.waterway === 'stream') {
    // Becks, burns and brooks: only ones with a name (the rest are mostly
    // ditches and trickles), that run all year, and only from right beside them.
    if (!t.name || (t.tunnel && t.tunnel !== 'no') || t.covered === 'yes' || t.intermittent === 'yes') return null;
    return { cls: 'water', area: false, reach: REACH_STREAM };
  }
  if (t.natural === 'water') {
    if (t.water === 'wastewater' || t.water === 'basin' || t.covered === 'yes') return null;
    return { cls: 'water', area: true };
  }
  if (t.natural === 'wood' || t.landuse === 'forest') return { cls: 'wood', area: true };
  if (OPEN_GROUND.test(t.natural ?? '') || t.leisure === 'nature_reserve' || t.leisure === 'park') return { cls: 'open', area: true };
  if (GRIM_LANDUSE.test(t.landuse ?? '') || /^(wastewater_plant|works)$/.test(t.man_made ?? '') || /^(plant|substation)$/.test(t.power ?? ''))
    return { cls: 'grim', area: true };
  if (t.amenity === 'parking' && t.parking !== 'underground') return { cls: 'grim', area: true };
  // Traffic noise: the busier the road, the further it carries.
  if (/^(motorway|trunk|primary)(_link)?$/.test(t.highway ?? '') && !(t.tunnel && t.tunnel !== 'no')) {
    if (t.highway!.startsWith('motorway')) return { cls: 'grim', area: false, reach: REACH_MOTORWAY, loud: 120 };
    // A trunk road built as a dual carriageway is half way to a motorway; any other main road is heard only from close by.
    const trunk = t.highway!.startsWith('trunk');
    const dual = t.oneway === 'yes' || t.oneway === '-1' || t.dual_carriageway === 'yes';
    if (trunk && dual) return { cls: 'grim', area: false, reach: 100, loud: 40 };
    return { cls: 'grim', area: false, reach: trunk ? 50 : 25 };
  }
  return null;
}

/** Unenclosed country: moor, fell, rough grass, limestone pavement and scree. */
const OPEN_GROUND = /^(heath|fell|moor|grassland|bare_rock|scree)$/;
const GRIM_LANDUSE = /^(industrial|landfill|quarry|railway|construction|brownfield|depot)$/;

/**
 * What to call a piece of water, if it has a name. Rivers are often mapped
 * under their bare name ("Ouse", "Derwent"), which reads oddly on its own.
 */
export function scenicName(t: Record<string, string>): string | undefined {
  const name = t.name?.trim();
  if (!name) return undefined;
  const river = t.waterway === 'river' || (t.natural === 'water' && t.water === 'river');
  if (river && !/\b(river|water|afon|abhainn|uisge|avon|beck|burn|brook|stream|allt|nant|canal|navigation|cut|dyke|drain|creek|estuary|loch|lough)\b/i.test(name))
    return `River ${name}`;
  return name;
}

/** How close (m) a path must run to count as beside each kind of water. */
/** A motorway can be heard a long way off. */
export const REACH_MOTORWAY = 300;
const REACH_STREAM = 25;
const REACH_LINE = 45; // rivers and canals are drawn down their middle
const REACH_SHORE = 70;
const REACH_COAST = 200; // a cliff-top path is on the coast, though the tideline is well below it
/** Areas smaller than this across (m) are garden ponds and roadside copses. */
const MIN_SPAN: Record<ScenicClass, number> = { water: 120, coast: 60, wood: 180, open: 180, grim: 50, tidal: 80, range: 100 };

const CELL_LAT = 0.0012; // about 130 m: more than any reach but a motorway's
const CELL_LON = 0.002;
/** Motorways go in a grid of their own, three times as coarse: its cells are over 300 m even in Shetland. */
const FAR = 3;
const cell = (lat: number, lon: number, k = 1) => Math.floor(lat / (CELL_LAT * k)) * 1048576 + Math.floor((lon + 180) / (CELL_LON * k));

/** One character a point: its flags as a base-64 digit (the first 32 are the base-32 digits). */
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_';
const VALUE = new Uint8Array(128);
for (let i = 0; i < DIGITS.length; i++) VALUE[DIGITS.charCodeAt(i)] = i;
/** The flags of point `i` of a way's `scenic` string. */
export const scenicFlags = (scenic: string, i: number): number => VALUE[scenic.charCodeAt(i)] || 0;

interface Shape {
  bit: number;
  /** Index of its name, for a wood or a piece of open country that has one; -1 otherwise. */
  ni: number;
  south: number;
  west: number;
  north: number;
  east: number;
  /** Flat [lat1, lon1, lat2, lon2, …] edges. */
  seg: number[];
  /** Edge indices crossing each band of latitude, so a point is only tested against edges level with it. */
  bands: number[][];
}

function inside(s: Shape, lat: number, lon: number): boolean {
  if (lat < s.south || lat > s.north || lon < s.west || lon > s.east) return false;
  const band = s.bands[Math.min(s.bands.length - 1, Math.floor(((lat - s.south) / (s.north - s.south || 1)) * s.bands.length))];
  let odd = false;
  for (const i of band) {
    const la1 = s.seg[i];
    const la2 = s.seg[i + 2];
    if (la1 > lat === la2 > lat) continue;
    const x = s.seg[i + 1] + ((lat - la1) / (la2 - la1)) * (s.seg[i + 3] - s.seg[i + 1]);
    if (x > lon) odd = !odd;
  }
  return odd;
}

/** Set `scenic` on each way from the scenery around it. Ways with none are left without the field. */
export function markScenic(ways: OsmWay[], feats: ScenicFeature[]): void {
  if (!ways.length || !feats.length) return;

  /* Lines to be near (water's edge, coastline), in a grid; areas to be inside (woods, open country), by extent. */
  const near: number[] = []; // lat1, lon1, lat2, lon2, reach, bit, index of name (or -1), reach of LOUD (or 0)
  const names: string[] = [];
  const nameIndex = new Map<string, number>();
  const grid = new Map<number, number[]>();
  const farGrid = new Map<number, number[]>();
  const shapes: Shape[] = [];
  const coarse = new Map<number, Shape[]>();
  const COARSE = 0.02;
  const coarseKey = (a: number, b: number) => a * 100003 + b;

  for (const f of feats) {
    let south = 90, north = -90, west = 180, east = -180;
    for (const l of f.lines)
      for (let i = 0; i < l.length; i += 2) {
        if (l[i] < south) south = l[i];
        if (l[i] > north) north = l[i];
        if (l[i + 1] < west) west = l[i + 1];
        if (l[i + 1] > east) east = l[i + 1];
      }
    if (south > north) continue;
    if (f.area && fastDist(south, west, north, east) < MIN_SPAN[f.cls]) continue;

    if (f.cls === 'water' || f.cls === 'coast' || !f.area) {
      const reach = f.reach ?? (f.cls === 'coast' ? REACH_COAST : f.area ? REACH_SHORE : REACH_LINE);
      const bit = f.cls === 'coast' ? COAST : f.cls === 'water' ? WATER : f.cls === 'grim' ? GRIM : f.cls === 'wood' ? WOOD : OPEN;
      let ni = -1;
      if (f.name && (bit === WATER || bit === COAST)) {
        ni = nameIndex.get(f.name) ?? names.push(f.name) - 1;
        nameIndex.set(f.name, ni);
      }
      for (const l of f.lines)
        for (let i = 0; i + 3 < l.length; i += 2) {
          const at = near.length;
          near.push(l[i], l[i + 1], l[i + 2], l[i + 3], reach, bit, ni, f.loud ?? 0);
          // Note the edge in every cell it passes through.
          const scale = reach > 125 ? FAR : 1;
          const into = scale > 1 ? farGrid : grid;
          const steps = Math.max(1, Math.ceil(Math.max(Math.abs(l[i + 2] - l[i]) / CELL_LAT, Math.abs(l[i + 3] - l[i + 1]) / CELL_LON) * 2));
          let last = -1;
          for (let k = 0; k <= steps; k++) {
            const c = cell(l[i] + ((l[i + 2] - l[i]) * k) / steps, l[i + 1] + ((l[i + 3] - l[i + 1]) * k) / steps, scale);
            if (c === last) continue;
            last = c;
            const list = into.get(c);
            if (list) {
              if (list[list.length - 1] !== at) list.push(at);
            } else into.set(c, [at]);
          }
        }
      continue;
    }

    const seg: number[] = [];
    for (const l of f.lines) for (let i = 0; i + 3 < l.length; i += 2) seg.push(l[i], l[i + 1], l[i + 2], l[i + 3]);
    if (seg.length < 12) continue;
    const n = Math.max(1, Math.min(512, Math.round(Math.sqrt(seg.length / 4) * 2)));
    const bands: number[][] = Array.from({ length: n }, () => []);
    const h = (north - south || 1) / n;
    for (let i = 0; i < seg.length; i += 4) {
      const lo = Math.max(0, Math.min(n - 1, Math.floor((Math.min(seg[i], seg[i + 2]) - south) / h)));
      const hi = Math.max(0, Math.min(n - 1, Math.floor((Math.max(seg[i], seg[i + 2]) - south) / h)));
      for (let b = lo; b <= hi; b++) bands[b].push(i);
    }
    const bit = f.cls === 'wood' ? WOOD : f.cls === 'grim' ? GRIM : f.cls === 'tidal' ? TIDAL << RISK_SHIFT : f.cls === 'range' ? RANGE << RISK_SHIFT : OPEN;
    // A down, a common, a heath, a park or a wood with a name is somewhere: paths across it say so.
    let ni = -1;
    if (f.name && (bit === WOOD || bit === OPEN)) {
      ni = nameIndex.get(f.name) ?? names.push(f.name) - 1;
      nameIndex.set(f.name, ni);
    }
    const shape: Shape = { bit, ni, south, west, north, east, seg, bands };
    shapes.push(shape);
    for (let a = Math.floor(south / COARSE); a <= Math.floor(north / COARSE); a++)
      for (let b = Math.floor(west / COARSE); b <= Math.floor(east / COARSE); b++) {
        const k = coarseKey(a, b);
        const list = coarse.get(k);
        if (list) list.push(shape);
        else coarse.set(k, [shape]);
      }
  }
  if (!near.length && !shapes.length) return;

  for (const w of ways) {
    const c = w.coords;
    const n = c.length / 2;
    let any = false;
    let risky = false;
    const flags = new Uint8Array(n);
    /** How many points of this way lie beside each named water. */
    let tally: Map<number, number> | null = null;
    /** …and how many lie on each named piece of land. */
    let lands: Map<number, number> | null = null;
    const here: number[] = [];
    for (let i = 0; i < n; i++) {
      const lat = c[2 * i];
      const lon = c[2 * i + 1];
      let f = 0;
      let named = -1;
      for (const [g, scale] of [[grid, 1], [farGrid, FAR]] as const) {
        if (!g.size) continue;
        const home = cell(lat, lon, scale);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++) {
            const list = g.get(home + a * 1048576 + b);
            if (!list) continue;
            for (const at of list) {
              const bit = near[at + 5];
              const ni = near[at + 6];
              const loud = near[at + 7];
              // Already known to be beside water here: only a name (or, of a road, how close it is) could add anything.
              if (f & bit && (ni < 0 || named === ni || named === -2) && (!loud || f & LOUD)) continue;
              const d = projectOnSegment(lat, lon, near[at], near[at + 1], near[at + 2], near[at + 3]).dist;
              if (d > near[at + 4]) continue;
              f |= bit;
              if (d <= loud) f |= LOUD;
              if (ni >= 0 && named !== ni) {
                (tally ??= new Map()).set(ni, (tally.get(ni) ?? 0) + 1);
                named = named === -1 ? ni : -2; // two names at one point is plenty
              }
            }
          }
      }
      const cands = coarse.get(coarseKey(Math.floor(lat / COARSE), Math.floor(lon / COARSE)));
      if (cands) {
        here.length = 0;
        for (const s of cands) {
          // Already known to be in a wood here: only a name could add anything, and each name counts once a point.
          if (s.ni < 0 ? f & s.bit : here.includes(s.ni)) continue;
          if (!inside(s, lat, lon)) continue;
          f |= s.bit;
          if (s.ni >= 0) {
            here.push(s.ni);
            (lands ??= new Map()).set(s.ni, (lands.get(s.ni) ?? 0) + 1);
          }
        }
      }
      if (f & 63) any = true;
      if (f >> RISK_SHIFT) risky = true;
      flags[i] = f;
    }
    if (any) {
      let s = '';
      for (let i = 0; i < n; i++) s += DIGITS[flags[i] & 63];
      w.scenic = s;
    } else delete w.scenic;
    if (risky) {
      let s = '';
      for (let i = 0; i < n; i++) s += DIGITS[flags[i] >> RISK_SHIFT];
      w.risk = s;
    } else delete w.risk;
    let top = -1;
    if (tally) for (const [ni, count] of tally) if (count >= 2 && (top < 0 || count > tally.get(top)!)) top = ni;
    if (top >= 0) w.beside = names[top];
    else delete w.beside;
    // The land most of it crosses, if a good part of it is on any: a path that clips the corner of a park is not in it.
    let land = -1;
    if (lands) for (const [ni, count] of lands) if (count >= Math.max(2, 0.4 * n) && (land < 0 || count > lands.get(land)!)) land = ni;
    if (land >= 0) w.on = names[land];
    else delete w.on;
  }
}

/** Scenery flags of a way that reached us from two overlapping downloads: what either one saw. */
export function mergeScenic(a: string | undefined, b: string | undefined): string | undefined {
  if (!a || !b) return a ?? b;
  if (a === b || a.length !== b.length) return a;
  let s = '';
  for (let i = 0; i < a.length; i++) s += DIGITS[scenicFlags(a, i) | scenicFlags(b, i)];
  return s;
}

/** How much nicer (as a cut in routing cost, 0–1) a point with these flags is to walk past. */
export function scenicAppeal(flags: number): number {
  if (!(flags & ~(GRIM | LOUD))) return 0;
  const wet = flags & COAST ? 0.3 : flags & WATER ? 0.26 : 0;
  const green = flags & WOOD ? 0.13 : flags & OPEN ? 0.11 : 0;
  const nice = Math.min(0.36, wet + green * (wet ? 0.5 : 1));
  // A canal through an industrial estate is still a canal, but less of one.
  // …and a wood beside a motorway is hardly a wood at all.
  return flags & LOUD ? nice / 4 : flags & GRIM ? nice / 2 : nice;
}

/** Metres of points i0…i1 of a way on ground the tide covers, and on a firing range. */
export function riskAlong(coords: number[], risk: string | undefined, i0: number, i1: number): { tidal: number; range: number } {
  const out = { tidal: 0, range: 0 };
  if (!risk) return out;
  let prev = scenicFlags(risk, i0);
  for (let i = i0; i < i1; i++) {
    const next = scenicFlags(risk, i + 1);
    if (prev | next) {
      const half = fastDist(coords[2 * i], coords[2 * i + 1], coords[2 * i + 2], coords[2 * i + 3]) / 2;
      for (const f of [prev, next]) {
        if (f & TIDAL) out.tidal += half;
        if (f & RANGE) out.range += half;
      }
    }
    prev = next;
  }
  return out;
}

export interface ScenicLengths {
  water: number;
  coast: number;
  wood: number;
  open: number;
  /** Metres through industry and car parks, or within earshot of a motorway or main road. */
  grim: number;
  /** Metres of that right beside a motorway or dual carriageway. */
  loud: number;
  /** Metres on high ground, well above the valley floor: worked out from the lie of the land, when heights are to hand. */
  high?: number;
}

/** A named river, lake or beach and how far a walk runs beside it. */
export interface WaterBeside {
  name: string;
  length: number;
}

/** A named down, common, heath, moor, park or wood and how far a walk goes across it. */
export interface LandCrossed {
  name: string;
  length: number;
}

/** Names that say what kind of ground it is and not where: nobody sets out for "Recreation Ground". */
const NO_PLACE = /^(the )?(recreation ground|playing fields?|sports (ground|field)|football (ground|pitch)|cricket (ground|pitch)|golf course|village green|green|park|open space|amenity (area|space)|field|meadow|woodland|wood|woods|plantation|copse)$/i;

/** Is a piece of land's name one a walk could be said to cross? */
export const isNamedLand = (name: string): boolean => !NO_PLACE.test(name.trim()) && !/\b(recreation ground|playing fields?|sports (ground|field)|cemetery|churchyard|car park|allotments?|school|academy|college|campus)\b/i.test(name);

/**
 * Lengths (m) of each kind of scenery along points i0…i1 of a way, and the
 * average appeal over that stretch. Each step between two points is split
 * between what its two ends have.
 */
export function scenicAlong(coords: number[], scenic: string | undefined, i0: number, i1: number): ScenicLengths & { appeal: number; length: number } {
  const out = { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0, appeal: 0, length: 0 };
  if (!scenic) return out;
  let weighted = 0;
  let prev = scenicFlags(scenic, i0);
  for (let i = i0; i < i1; i++) {
    const next = scenicFlags(scenic, i + 1);
    const d = fastDist(coords[2 * i], coords[2 * i + 1], coords[2 * i + 2], coords[2 * i + 3]);
    out.length += d;
    if (prev | next) {
      const half = d / 2;
      for (const f of [prev, next]) {
        // The coast is water too: count each metre as one or the other.
        if (f & COAST) out.coast += half;
        else if (f & WATER) out.water += half;
        if (f & WOOD) out.wood += half;
        if (f & OPEN) out.open += half;
        if (f & GRIM) out.grim += half;
        if (f & LOUD) out.loud += half;
      }
      weighted += ((scenicAppeal(prev) + scenicAppeal(next)) / 2) * d;
    }
    prev = next;
  }
  out.appeal = out.length ? weighted / out.length : 0;
  return out;
}
