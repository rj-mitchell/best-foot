/**
 * Passing a walk on: as a link that opens it in the app, and reading a GPX
 * file made elsewhere.
 *
 * A link carries the line of the walk and its name, nothing else, packed
 * into the part of the address after "#" (which is never sent to a server).
 * The app that opens it lays the line back on the paths it knows and works
 * out everything else afresh, as it does for a GPX file.
 */
import { fastDist, projectOnSegment } from '../engine/geo';
import type { RouteResult } from '../engine/planner';

/** A line is thinned to within this many metres of itself before it is sent. */
const TOLERANCE = 6;

export interface SharedWalk {
  title: string;
  shape: string;
  /** Flat lat/lon. */
  line: number[];
  /** What it was shared as, where the link says. */
  mode?: 'walk' | 'run';
}

/** Douglas–Peucker: the fewest of the line's points that keep it within `tol` metres. */
export function simplify(coords: number[], tol = TOLERANCE): number[] {
  const n = coords.length / 2;
  if (n < 3) return coords.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = projectOnSegment(coords[2 * i], coords[2 * i + 1], coords[2 * a], coords[2 * a + 1], coords[2 * b], coords[2 * b + 1]).dist;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(coords[2 * i], coords[2 * i + 1]);
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The line as text safe in a web address: each step from the last point, in 1e-5 degrees, six bits to a character. */
export function packLine(coords: number[]): string {
  let out = '';
  let lat = 0;
  let lon = 0;
  const put = (v: number) => {
    // Zigzag, then five bits at a time with a "more follows" bit: small steps take one or two characters.
    let u = v < 0 ? -2 * v - 1 : 2 * v;
    do {
      const five = u % 32;
      u = Math.floor(u / 32);
      out += B64[five + (u > 0 ? 32 : 0)];
    } while (u > 0);
  };
  for (let i = 0; i < coords.length; i += 2) {
    const la = Math.round(coords[i] * 1e5);
    const lo = Math.round(coords[i + 1] * 1e5);
    put(la - lat);
    put(lo - lon);
    lat = la;
    lon = lo;
  }
  return out;
}

export function unpackLine(text: string): number[] | null {
  const out: number[] = [];
  let acc = 0;
  let mult = 1;
  let lat = 0;
  let lon = 0;
  let which = 0;
  for (const ch of text) {
    const six = B64.indexOf(ch);
    if (six < 0) return null;
    acc += (six % 32) * mult;
    if (six >= 32) {
      mult *= 32;
      continue;
    }
    const v = acc % 2 ? -(acc + 1) / 2 : acc / 2;
    acc = 0;
    mult = 1;
    if (which === 0) lat += v;
    else {
      lon += v;
      out.push(lat / 1e5, lon / 1e5);
    }
    which = 1 - which;
  }
  if (which !== 0 || mult !== 1 || out.length < 4) return null;
  for (let i = 0; i < out.length; i += 2) if (Math.abs(out[i]) > 90 || Math.abs(out[i + 1]) > 180) return null;
  return out;
}

/** The address that opens this walk in the app. */
export function shareLink(r: RouteResult, base: string): string {
  // (The line goes under `walk` whatever it is, so that links made before there were runs still open.)
  const q = new URLSearchParams({ walk: packLine(simplify(r.coords)), n: r.title.slice(0, 80), s: r.shape });
  if (r.mode === 'run') q.set('m', 'run');
  return `${base.replace(/#.*$/, '')}#${q.toString()}`;
}

/** The walk an address carries, if it carries one. */
export function readShareLink(hash: string): SharedWalk | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const packed = q.get('walk');
  if (!packed) return null;
  const line = unpackLine(packed);
  const run = q.get('m') === 'run';
  return line ? { line, title: (q.get('n') ?? '').slice(0, 80) || (run ? 'Shared run' : 'Shared walk'), shape: q.get('s') ?? 'custom', mode: run ? 'run' : 'walk' } : null;
}

/** The line and name in a GPX file: its track if it has one, otherwise its route. */
export function readGpx(xml: string): SharedWalk | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  let pts = Array.from(doc.getElementsByTagName('trkpt'));
  if (pts.length < 2) pts = Array.from(doc.getElementsByTagName('rtept'));
  const line: number[] = [];
  for (const p of pts) {
    const lat = Number(p.getAttribute('lat'));
    const lon = Number(p.getAttribute('lon'));
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) line.push(lat, lon);
  }
  if (line.length < 4) return null;
  const named = doc.querySelector('trk > name') ?? doc.querySelector('rte > name') ?? doc.querySelector('metadata > name');
  const closed = fastDist(line[0], line[1], line[line.length - 2], line[line.length - 1]) < 150;
  return { line: simplify(line), title: (named?.textContent ?? '').trim().slice(0, 80), shape: closed ? 'loop' : 'custom' };
}
