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
  return { dist, ele, ascent, descent, min, max };
}

/**
 * Walking time in minutes: flat pace plus Naismith's allowance for climbing
 * (one hour per 600 m of ascent).
 */
export function walkingMinutes(lengthM: number, ascentM: number, paceKmh: number): number {
  return (lengthM / 1000 / paceKmh) * 60 + ascentM / 10;
}

export type Grade = 'easy' | 'moderate' | 'challenging' | 'strenuous';

/**
 * A rough grade for a walk from its "flat equivalent" distance: each 100 m of
 * climb counts as an extra kilometre. Rough mountain ground bumps it up one.
 */
export function gradeOf(lengthM: number, ascentM: number, demandingM = 0): Grade {
  const effort = lengthM / 1000 + ascentM / 100;
  let g = effort < 8 ? 0 : effort < 16 ? 1 : effort < 26 ? 2 : 3;
  if (demandingM > 200 && g < 3) g++;
  return (['easy', 'moderate', 'challenging', 'strenuous'] as const)[g];
}
