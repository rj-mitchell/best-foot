/**
 * Pubs whose interiors CAMRA's Pub Heritage Group lists as historic: its
 * National Inventory, with three stars for an interior of outstanding
 * historic importance, two for very special historic interest and one for
 * special historic interest. (The stars are for the room, not the beer.)
 *
 * heritage.json is made by scripts/build-heritage.mjs from CAMRA's public
 * list: each pub's stars, name, CAMRA's number for it and where its postcode
 * is. A pub on the map is taken to be the listed one if it has the same name
 * and is the nearest such to that postcode; what is found is kept with the
 * place's other details as `camra_stars` and `camra_id`.
 */
import { fastDist } from './geo';
import rows from './heritage.json';
import { isRefreshment, type Poi } from './types';

type Row = [lat: number, lon: number, stars: number, id: number, name: string];
const LISTED = rows as Row[];

/**
 * A postcode is a street in a town and a scatter of farms in the country, not a door: how far from
 * its middle a pub may be. In a town, where there may be another of the name round the corner, not far.
 */
const REACH_M = 1200;
const REACH_TOWN_M = 250;
const CELL = 0.03;
const cellOf = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / (CELL * 1.6))}`;

let grid: Map<string, Row[]> | null = null;
function near(lat: number, lon: number): Row[] {
  if (!grid) {
    grid = new Map();
    for (const r of LISTED) {
      const k = cellOf(r[0], r[1]);
      const have = grid.get(k);
      if (have) have.push(r);
      else grid.set(k, [r]);
    }
  }
  const out: Row[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push(...(grid.get(cellOf(lat + dy * CELL, lon + dx * CELL * 1.6)) ?? []));
  return out;
}

/** A pub's name as people say it: "The Olde Ship Inn (Seahouses)" and "Old Ship" are one pub. */
export function pubName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|ye|inn|hotel|pub|bar|public house|free house)\b/g, ' ')
    .replace(/\bolde\b/g, 'old')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The list gives some pubs a second name in square brackets: "H. P. Mather [Mathers West End]". Either will do. */
const sameName = (onMap: string, listed: string): boolean => {
  const also = /\[(.+?)\]/.exec(listed)?.[1];
  return same(onMap, listed.replace(/\[.*?\]/g, ' ')) || (!!also && same(onMap, also));
};

const same = (a: string, b: string): boolean => {
  const x = pubName(a);
  const y = pubName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // "Philharmonic Dining Rooms" is "The Philharmonic"; but "Ship" is not "Shipwrights Arms".
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 5 && (long.startsWith(`${short} `) || long.endsWith(` ${short}`));
};

/** The places with the listed pubs among them marked: each listed pub goes to one place, the nearest of its name. */
export function withHeritage(pois: Poi[]): Poi[] {
  const best = new Map<number, { p: Poi; row: Row; off: number }>();
  const stops = pois.filter((p) => p.name && isRefreshment(p.kind));
  // A postcode with several places to eat and drink close round it is in a town.
  const town = new Map<Row, boolean>();
  const inTown = (row: Row): boolean => {
    let is = town.get(row);
    if (is === undefined) {
      let n = 0;
      for (const o of stops) if (fastDist(o.lat, o.lon, row[0], row[1]) < 400 && ++n >= 4) break;
      town.set(row, (is = n >= 4));
    }
    return is;
  };
  for (const p of stops) {
    for (const row of near(p.lat, p.lon)) {
      const off = fastDist(p.lat, p.lon, row[0], row[1]);
      if (off > REACH_M || !sameName(p.name!, row[4]) || (off > REACH_TOWN_M && inTown(row))) continue;
      const have = best.get(row[3]);
      if (!have || off < have.off) best.set(row[3], { p, row, off });
    }
  }
  if (!best.size) return pois;
  const marked = new Map<Poi, Row>();
  for (const { p, row } of best.values()) {
    // A place that answers to two listed pubs takes the nearer.
    const have = marked.get(p);
    if (!have || fastDist(p.lat, p.lon, row[0], row[1]) < fastDist(p.lat, p.lon, have[0], have[1])) marked.set(p, row);
  }
  return pois.map((p) => {
    const row = marked.get(p);
    return row ? { ...p, info: { ...p.info, camra_stars: String(row[2]), camra_id: String(row[3]) } } : p;
  });
}

/** The stars CAMRA gives a pub's historic interior: 1 to 3, or 0 for a pub not on its list. */
export function starsOf(p: Poi): 0 | 1 | 2 | 3 {
  const n = Number(p.info?.camra_stars);
  return n === 1 || n === 2 || n === 3 ? n : 0;
}

/** What the stars mean, in CAMRA's own terms. */
export const STARS_MEAN = ['', 'special historic interest', 'very special historic interest', 'outstanding historic importance'] as const;
