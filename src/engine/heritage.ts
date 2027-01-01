/**
 * Pubs with a past, and pubs with a prize.
 *
 * - CAMRA's Pub Heritage Group lists the pubs whose interiors are historic
 *   (its National Inventory): three stars for an interior of outstanding
 *   historic importance, two for very special historic interest, one for
 *   special historic interest. (The stars are for the room, not the beer.)
 *   heritage.json is made by scripts/build-heritage.mjs from CAMRA's public
 *   list: each pub's stars, name, CAMRA's number for it and where its
 *   postcode is.
 * - Many more pubs are listed buildings. The map says so of few, but it ties
 *   about a quarter of its pubs to their Wikidata entries, and Wikidata has
 *   the grade of some ten thousand: listed-pubs.json, made by
 *   scripts/build-listed-pubs.mjs, with the year the older ones were built.
 *   For England, scripts/build-listed-pubs-england.ts adds the pubs that
 *   Historic England's own list has a building of the same name beside,
 *   kept by the pub's number on the map.
 * - pub-winners.json is CAMRA's National Pub of the Year, year by year, as
 *   Wikipedia lists the winners.
 *
 * A pub on the map is taken to be a listed or a winning one if it has the
 * same name and is the nearest such to where the list puts it. What is found
 * is kept with the place's other details: `camra_stars`, `camra_id`,
 * `camra_poty` (the years), and `listed_status` and `start_date` where the
 * map had not got them.
 */
import { fastDist } from './geo';
import rows from './heritage.json';
import listed from './listed-pubs.json';
import winners from './pub-winners.json';
import { isRefreshment, type Poi } from './types';

type Spot = [lat: number, lon: number, ...rest: unknown[]];
type Row = [lat: number, lon: number, stars: number, id: number, name: string];
type Winner = [lat: number, lon: number, years: string, name: string];

/**
 * A postcode is a street in a town and a scatter of farms in the country, not a door: how far from
 * its middle a pub may be. In a town, where there may be another of the name round the corner, not far.
 */
const REACH_M = 1200;
const REACH_TOWN_M = 250;
const CELL = 0.03;
const cellOf = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / (CELL * 1.6))}`;

/** A list of spots, to be asked which of them are near a place. */
function finder<R extends Spot>(all: R[]): (lat: number, lon: number) => R[] {
  let grid: Map<string, R[]> | null = null;
  return (lat, lon) => {
    if (!grid) {
      grid = new Map();
      for (const r of all) {
        const k = cellOf(r[0], r[1]);
        const have = grid.get(k);
        if (have) have.push(r);
        else grid.set(k, [r]);
      }
    }
    const out: R[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push(...(grid.get(cellOf(lat + dy * CELL, lon + dx * CELL * 1.6)) ?? []));
    return out;
  };
}
const starredNear = finder(rows as Row[]);
const winnersNear = finder(winners as Winner[]);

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

/** Whether two names are one pub's: the same once "the", "inn" and the like are set aside, or one the other with a word more. */
export const same = (a: string, b: string): boolean => {
  const x = pubName(a);
  const y = pubName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // "Philharmonic Dining Rooms" is "The Philharmonic"; but "Ship" is not "Shipwrights Arms".
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 5 && (long.startsWith(`${short} `) || long.endsWith(` ${short}`));
};

/** Which place each listed pub is: one place for each, the nearest of its name. */
function placed<R extends Spot>(stops: Poi[], near: (lat: number, lon: number) => R[], nameOf: (r: R) => string): Map<Poi, R> {
  const best = new Map<R, { p: Poi; off: number }>();
  // A spot with several places to eat and drink close round it is in a town.
  const town = new Map<R, boolean>();
  const inTown = (row: R): boolean => {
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
      if (off > REACH_M || !sameName(p.name!, nameOf(row)) || (off > REACH_TOWN_M && inTown(row))) continue;
      const have = best.get(row);
      if (!have || off < have.off) best.set(row, { p, off });
    }
  }
  const out = new Map<Poi, R>();
  for (const [row, { p }] of best) {
    // A place that answers to two listed pubs takes the nearer.
    const have = out.get(p);
    if (!have || fastDist(p.lat, p.lon, row[0], row[1]) < fastDist(p.lat, p.lon, have[0], have[1])) out.set(p, row);
  }
  return out;
}

/**
 * Wikidata's number for a pub, to its listing and to the year it was built; and the map's own number
 * for a pub in England, to its listing by Historic England. Unpacked when first wanted.
 */
let byNumber: { grade: Map<number, string>; since: Map<number, number>; onMap: Map<string, string> } | null = null;
function wikidata() {
  if (!byNumber) {
    const grade = new Map<number, string>();
    for (const [g, steps] of Object.entries(listed.grades as Record<string, number[]>)) {
      let id = 0;
      for (const step of steps) grade.set((id += step), g);
    }
    const since = new Map<number, number>();
    let id = 0;
    listed.since.ids.forEach((step, i) => since.set((id += step), listed.since.years[i]));
    const onMap = new Map<string, string>();
    for (const [g, kinds] of Object.entries((listed as { osm?: Record<string, Record<string, number[]>> }).osm ?? {})) {
      for (const [kind, steps] of Object.entries(kinds)) {
        let n = 0;
        for (const step of steps) onMap.set(`${kind}${(n += step)}`, g);
      }
    }
    byNumber = { grade, since, onMap };
  }
  return byNumber;
}

/** The places, with what is known of the pubs among them added: stars, prizes, listing and age. */
export function withHeritage(pois: Poi[]): Poi[] {
  const stops = pois.filter((p) => p.name && isRefreshment(p.kind));
  if (!stops.length) return pois;
  const starred = placed(stops, starredNear, (r) => r[4]);
  const won = placed(stops, winnersNear, (r) => r[3]);
  const { grade, since, onMap } = wikidata();
  let any = false;
  const out = pois.map((p) => {
    if (!p.name || !isRefreshment(p.kind)) return p;
    const add: Record<string, string> = {};
    const row = starred.get(p);
    if (row) Object.assign(add, { camra_stars: String(row[2]), camra_id: String(row[3]) });
    const prize = won.get(p);
    if (prize) add.camra_poty = prize[2];
    const q = /^Q(\d+)$/.exec(p.info?.wikidata ?? '');
    if (q) {
      const g = grade.get(Number(q[1]));
      if (g && !p.info?.listed_status) add.listed_status = g;
      const year = since.get(Number(q[1]));
      if (year && !p.info?.start_date) add.start_date = String(year);
    }
    const g = onMap.get(p.id);
    if (g && !p.info?.listed_status && !add.listed_status) add.listed_status = g;
    if (!Object.keys(add).length) return p;
    any = true;
    return { ...p, info: { ...p.info, ...add } };
  });
  return any ? out : pois;
}
