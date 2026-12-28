/**
 * Heights from the open "Terrarium" elevation tiles (Mapzen/Tilezen data on AWS),
 * used for climb totals, elevation profiles and walking-time estimates.
 */
import { fastDist, latToTileY, lonToTileX } from './geo';

export const DEM_ZOOM = 12;
export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export interface Pixels {
  width: number;
  height: number;
  /** RGBA bytes. */
  data: Uint8Array | Uint8ClampedArray;
}

/** Fetches and decodes one PNG; supplied by the platform (canvas in browsers, pngjs in tests). */
export type PngLoader = (url: string) => Promise<Pixels>;

export class Elevation {
  private tiles = new Map<string, Promise<Float32Array | null>>();
  private size = 256;

  constructor(private load: PngLoader) {}

  private tile(x: number, y: number): Promise<Float32Array | null> {
    const key = `${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      const url = DEM_URL.replace('{z}', String(DEM_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
      t = this.load(url)
        .then((px) => {
          this.size = px.width;
          const out = new Float32Array(px.width * px.height);
          for (let i = 0, j = 0; i < out.length; i++, j += 4) {
            out[i] = px.data[j] * 256 + px.data[j + 1] + px.data[j + 2] / 256 - 32768;
          }
          return out;
        })
        .catch(() => null);
      this.tiles.set(key, t);
      if (this.tiles.size > 60) this.tiles.delete(this.tiles.keys().next().value!);
    }
    return t;
  }

  /** Heights in metres for a flat [lat, lon, …] list (NaN where unavailable). */
  async sample(coords: number[]): Promise<Float32Array> {
    const n = coords.length / 2;
    const out = new Float32Array(n).fill(NaN);
    const scale = 2 ** DEM_ZOOM;
    const fx = new Float64Array(n);
    const fy = new Float64Array(n);
    const need = new Set<string>();
    for (let i = 0; i < n; i++) {
      const lat = coords[2 * i];
      const lon = coords[2 * i + 1];
      const r = (lat * Math.PI) / 180;
      fx[i] = ((lon + 180) / 360) * scale;
      fy[i] = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * scale;
      need.add(`${lonToTileX(lon, DEM_ZOOM)}/${latToTileY(lat, DEM_ZOOM)}`);
    }
    const loaded = new Map<string, Float32Array | null>();
    await Promise.all(
      [...need].map(async (k) => {
        const [x, y] = k.split('/').map(Number);
        loaded.set(k, await this.tile(x, y));
      }),
    );
    const s = this.size;
    for (let i = 0; i < n; i++) {
      const tx = Math.floor(fx[i]);
      const ty = Math.floor(fy[i]);
      const t = loaded.get(`${tx}/${ty}`);
      if (!t) continue;
      // Bilinear within the tile (clamped at its edge).
      const px = Math.min(s - 1.001, Math.max(0, (fx[i] - tx) * s - 0.5));
      const py = Math.min(s - 1.001, Math.max(0, (fy[i] - ty) * s - 0.5));
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const ax = px - x0;
      const ay = py - y0;
      const a = t[y0 * s + x0];
      const b = t[y0 * s + x0 + 1];
      const c = t[(y0 + 1) * s + x0];
      const d = t[(y0 + 1) * s + x0 + 1];
      out[i] = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
    }
    return out;
  }
}

export interface Profile {
  /** Where each sample is: flat [lat, lon, …]. */
  pts: number[];
  /** Distance along the route in metres for each sample. */
  dist: number[];
  /** Smoothed height in metres for each sample. */
  ele: number[];
  ascent: number;
  descent: number;
  min: number;
  max: number;
}

/** Resample a flat lat/lon line at roughly `step` metres. Returns points and their distance along. */
export function resample(coords: number[], step = 30): { pts: number[]; dist: number[] } {
  const pts: number[] = [coords[0], coords[1]];
  const dist: number[] = [0];
  let along = 0;
  let next = step;
  for (let i = 2; i < coords.length; i += 2) {
    const seg = fastDist(coords[i - 2], coords[i - 1], coords[i], coords[i + 1]);
    while (seg > 0 && next <= along + seg) {
      const t = (next - along) / seg;
      pts.push(coords[i - 2] + (coords[i] - coords[i - 2]) * t, coords[i - 1] + (coords[i + 1] - coords[i - 1]) * t);
      dist.push(next);
      next += step;
    }
    along += seg;
  }
  if (along - dist[dist.length - 1] > 0.01) {
    pts.push(coords[coords.length - 2], coords[coords.length - 1]);
    dist.push(along);
  }
  return { pts, dist };
}

/** Elevation profile of a route, with climb and descent totals. */
export async function profileOf(elev: Elevation, coords: number[]): Promise<Profile | null> {
  const { pts, dist } = resample(coords, 30);
  const raw = await elev.sample(pts);
  const n = raw.length;
  if (n < 2) return null;
  // Fill gaps, then smooth over ~150 m so pixel noise doesn't inflate the climb.
  let last = NaN;
  for (let i = 0; i < n; i++) if (!isNaN(raw[i])) { last = raw[i]; break; }
  if (isNaN(last)) return null;
  const filled = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    if (!isNaN(raw[i])) last = raw[i];
    filled[i] = last;
  }
  const ele = new Array<number>(n);
  const half = 2;
  for (let i = 0; i < n; i++) {
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      s += filled[j];
      c++;
    }
    ele[i] = s / c;
  }
  // Count climbs only once they exceed a small threshold.
  const THRESH = 2.5;
  let ascent = 0;
  let descent = 0;
  let ref = ele[0];
  let min = ele[0];
  let max = ele[0];
  for (let i = 1; i < n; i++) {
    const d = ele[i] - ref;
    if (d > THRESH) {
      ascent += d;
      ref = ele[i];
    } else if (d < -THRESH) {
      descent -= d;
      ref = ele[i];
    }
    if (ele[i] < min) min = ele[i];
    if (ele[i] > max) max = ele[i];
  }
  return { pts, dist, ele, ascent, descent, min, max };
}

/** Looks up the lowest ground near a point; see `valleyFloor`. */
export type Floor = (lat: number, lon: number) => number;

/**
 * The lowest ground within about `radius` metres of anywhere in a box: the
 * valley floor (or the sea) that high ground is measured from. Null when no
 * heights can be had.
 */
export async function valleyFloor(
  elev: Elevation,
  box: { south: number; west: number; north: number; east: number },
  radius = 1500,
  step = 250,
): Promise<Floor | null> {
  const dLat = step / 111000;
  const dLon = step / (111000 * Math.cos((((box.south + box.north) / 2) * Math.PI) / 180));
  const r = Math.round(radius / step);
  const south = box.south - r * dLat;
  const west = box.west - r * dLon;
  const rows = Math.min(160, Math.ceil((box.north - box.south) / dLat) + 2 * r + 1);
  const cols = Math.min(160, Math.ceil((box.east - box.west) / dLon) + 2 * r + 1);
  const pts: number[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) pts.push(south + y * dLat, west + x * dLon);
  const raw = await elev.sample(pts);
  let any = false;
  const h = new Float32Array(rows * cols);
  for (let i = 0; i < h.length; i++) {
    if (isNaN(raw[i])) h[i] = Infinity;
    else {
      h[i] = raw[i];
      any = true;
    }
  }
  if (!any) return null;
  // The lowest within the radius: along the rows, then down the columns.
  const along = new Float32Array(rows * cols);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let m = Infinity;
      for (let k = Math.max(0, x - r); k <= Math.min(cols - 1, x + r); k++) if (h[y * cols + k] < m) m = h[y * cols + k];
      along[y * cols + x] = m;
    }
  const low = new Float32Array(rows * cols);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let m = Infinity;
      for (let k = Math.max(0, y - r); k <= Math.min(rows - 1, y + r); k++) if (along[k * cols + x] < m) m = along[k * cols + x];
      low[y * cols + x] = m;
    }
  return (lat, lon) => {
    const y = Math.min(rows - 1, Math.max(0, Math.round((lat - south) / dLat)));
    const x = Math.min(cols - 1, Math.max(0, Math.round((lon - west) / dLon)));
    return low[y * cols + x];
  };
}

/** Ground this far (m) above the valley floor starts to count as high, and this far above counts in full. */
const HIGH_FROM = 40;
const HIGH_FULL = 150;

/** Metres of a profiled route on high ground: the higher above the valley floor, the more each metre counts. */
export function highGround(prof: Profile, floor: Floor): number {
  let total = 0;
  for (let i = 1; i < prof.ele.length; i++) {
    const base = floor(prof.pts[2 * i], prof.pts[2 * i + 1]);
    if (!isFinite(base)) continue;
    const up = Math.min(1, Math.max(0, (prof.ele[i] - base - HIGH_FROM) / (HIGH_FULL - HIGH_FROM)));
    total += up * (prof.dist[i] - prof.dist[i - 1]);
  }
  return total;
}

/**
 * Walking time in minutes: flat pace plus Naismith's allowance for climbing
 * (one hour per 600 m of ascent).
 */
export function walkingMinutes(lengthM: number, ascentM: number, paceKmh: number, run = false): number {
  // A runner does not lose a minute to every 10 m of climb: at a run the same rule comes out as
  // so much extra distance, each metre climbed costing what about eight metres along the flat do
  // (the equivalence Naismith's own figures give, and which holds for fell runners' times too).
  if (run) return ((lengthM + 8 * ascentM) / 1000 / paceKmh) * 60;
  return (lengthM / 1000 / paceKmh) * 60 + ascentM / 10;
}

export type Grade = 'easy' | 'moderate' | 'challenging' | 'strenuous';

/**
 * The hardest stretch of a walk: the most height gained in any `span` metres
 * of it (4 km, about an hour's climbing). Rolling country gives a small figure
 * however far the walk goes, and so does a long gentle valley; a mountain
 * gives most of its height above the valley floor.
 */
export function hardestStretch(dist: number[], ele: number[], span = 4000): number {
  let best = 0;
  // Samples that could be the lowest point of a stretch ending further on, lowest first.
  const lows: number[] = [];
  let head = 0;
  for (let j = 0; j < ele.length; j++) {
    while (lows.length > head && ele[lows[lows.length - 1]] >= ele[j]) lows.pop();
    lows.push(j);
    while (dist[j] - dist[lows[head]] > span) head++;
    best = Math.max(best, ele[j] - ele[lows[head]]);
  }
  return best;
}

/**
 * A rough grade for a walk. How far it goes is said separately, so length
 * alone never makes a walk hard: the grade is the higher of two things.
 *
 * - How steeply it climbs overall, in metres of climb for each kilometre
 *   walked: under 15 is easy, under 40 moderate, under 55 challenging, more
 *   is strenuous. (So that a short pull up a bank is not called a mountain,
 *   the top two also want a real hill: a hardest stretch of 150 m and 300 m.)
 * - Its hardest stretch (see hardestStretch): 100 m is moderate, 300 m
 *   challenging, and 450 m, which is a Lakeland fell from the valley,
 *   strenuous, however many level miles come before and after.
 *
 * Rough, scrambly ground takes a walk up one grade, though not into the top
 * one by itself.
 */
export function gradeOf(lengthM: number, ascentM: number, hardestM = 0, demandingM = 0, run = false): Grade {
  const rate = ascentM / Math.max(0.5, lengthM / 1000);
  if (run) {
    // The same two measures, on a runner's scale: what a walker hardly notices is a hilly run.
    // The four grades read flat, undulating, hilly and mountainous (see GRADE_LABEL_RUN).
    let r = rate >= 40 ? 3 : rate >= 20 ? 2 : rate >= 8 ? 1 : 0;
    if (r === 3 && hardestM < 250) r = 2;
    if (r === 2 && hardestM < 80) r = 1;
    r = Math.max(r, hardestM >= 400 ? 3 : hardestM >= 150 ? 2 : hardestM >= 50 ? 1 : 0);
    if (demandingM > 200 && r < 2) r++;
    return (['easy', 'moderate', 'challenging', 'strenuous'] as const)[r];
  }
  let g = rate >= 55 ? 3 : rate >= 40 ? 2 : rate >= 15 ? 1 : 0;
  if (g === 3 && hardestM < 300) g = 2;
  if (g === 2 && hardestM < 150) g = 1;
  g = Math.max(g, hardestM >= 450 ? 3 : hardestM >= 300 ? 2 : hardestM >= 100 ? 1 : 0);
  if (demandingM > 200 && g < 2) g++;
  return (['easy', 'moderate', 'challenging', 'strenuous'] as const)[g];
}
