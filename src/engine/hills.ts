/**
 * The hills people set out to climb because of the list they are on, or because nothing in the
 * county stands higher. The lists (Munros, Corbetts, Wainwrights, Grahams, Donalds, Hewitts,
 * Nuttalls and Marilyns) are in hills.json, made by scripts/build-hills.ts from The Database of
 * British and Irish Hills (hills-database.co.uk, CC BY 4.0). The highest ground of each country,
 * each English county and each Irish one is listed here, as Wikipedia gives it.
 */
import rows from './hills.json';

/** The highest ground of each country and county: [where, the hill, latitude, longitude]. */
const TOPS: [string, string, number, number][] = [
  ['Scotland', 'Ben Nevis', 56.797, -5.004],
  ['England', 'Scafell Pike', 54.455, -3.212],
  ['Wales', 'Snowdon', 53.068, -4.076],
  ['Northern Ireland', 'Slieve Donard', 54.18, -5.921],
  ['Republic of Ireland', 'Carrauntoohil', 51.999, -9.743],
  ['Cumbria', 'Scafell Pike', 54.455, -3.212],
  ['Northumberland', 'The Cheviot', 55.479, -2.145],
  ['Durham', 'Mickle Fell', 54.616, -2.303],
  ['North Yorkshire', 'Whernside', 54.228, -2.403],
  ['Herefordshire', 'Black Mountain', 52.009, -3.086],
  ['Derbyshire', 'Kinder Scout', 53.385, -1.873],
  ['Lancashire', 'Green Hill', 54.233, -2.459],
  ['Devon', 'High Willhays', 50.686, -4.011],
  ['West Yorkshire', 'Black Hill', 53.538, -1.883],
  ['Cheshire', 'Shining Tor', 53.261, -2.01],
  ['South Yorkshire', 'High Stones', 53.446, -1.718],
  ['Greater Manchester', 'Black Chew Head', 53.514, -1.916],
  ['Shropshire', 'Brown Clee Hill', 52.475, -2.6],
  ['Staffordshire', 'Cheeks Point (Cheeks Hill)', 53.227, -1.962],
  ['Somerset', 'Dunkery Beacon', 51.162, -3.587],
  ['Worcestershire', 'Worcestershire Beacon', 52.105, -2.339],
  ['Cornwall', 'Brown Willy', 50.591, -4.603],
  ['Gloucestershire', 'Cleeve Hill', 51.919, -2.006],
  ['Berkshire', 'Walbury Hill', 51.353, -1.465],
  ['Surrey', 'Leith Hill', 51.176, -0.371],
  ['Wiltshire', 'Milk Hill', 51.378, -1.851],
  ['Hampshire', 'Pilot Hill', 51.339, -1.429],
  ['West Sussex', 'Black Down', 51.059, -0.689],
  ['Dorset', 'Lewesdon Hill', 50.807, -2.8],
  ['Leicestershire', 'Bardon Hill', 52.714, -1.321],
  ['West Midlands', 'Turners Hill', 52.497, -2.049],
  ['Buckinghamshire', 'Haddington Hill', 51.773, -0.711],
  ['Oxfordshire', 'Whitehorse Hill', 51.575, -1.568],
  ['Warwickshire', 'Ebrington Hill', 52.082, -1.728],
  ['Tyne and Wear', 'Currock Hill', 54.928, -1.834],
  ["Kent", "Betsom's Hill", 51.288, 0.057],
  ['East Sussex', 'Ditchling Beacon', 50.902, -0.108],
  ['East Riding of Yorkshire', 'Bishop Wilton Wold', 54.003, -0.748],
  ['Greater London', 'Westerham Heights (NE shoulder)', 51.289, 0.059],
  ['Hertfordshire', 'Pavis Wood (NE shoulder)', 51.774, -0.676],
  ['Bedfordshire', 'Dunstable Downs', 51.865, -0.537],
  ['Isle of Wight', 'St Boniface Down', 50.604, -1.197],
  ['Northamptonshire', 'Arbury Hill (Big Hill)', 52.224, -1.21],
  ['Nottinghamshire', 'Newtonwood Lane', 53.141, -1.319],
  ['Rutland', 'Cold Overton Park', 52.668, -0.778],
  ['Merseyside', 'Billinge Hill', 53.508, -2.717],
  ['Lincolnshire', 'Normanby le Wold Top', 53.453, -0.313],
  ['Bristol', 'Dundry Hill (east of)', 51.399, -2.586],
  ['Essex', 'Chrishall Common', 52.006, 0.102],
  ['Cambridgeshire', 'Great Chishill', 52.028, 0.079],
  ['Suffolk', 'Great Wood Hill', 52.172, 0.611],
  ['Norfolk', 'Beacon Hill', 52.926, 1.247],
  ['Kerry', 'Carrauntoohil', 51.999, -9.743],
  ['Wicklow', 'Lugnaquilla', 52.967, -6.465],
  ['Limerick', 'Galtymore', 52.366, -8.179],
  ['Tipperary', 'Galtymore', 52.366, -8.179],
  ['Down', 'Slieve Donard', 54.18, -5.921],
  ['Mayo', 'Mweelrea', 53.637, -9.83],
  ['Carlow', 'Mount Leinster', 52.618, -6.78],
  ['Wexford', 'Mount Leinster', 52.618, -6.78],
  ['Waterford', 'Knockmealdown', 52.228, -7.916],
  ['Dublin', 'Kippure', 53.178, -6.332],
  ['Donegal', 'Errigal', 55.034, -8.113],
  ['Galway', 'Benbaun', 53.521, -9.832],
  ['Cork', 'Knockboy', 51.803, -9.443],
  ['Londonderry', 'Sawel', 54.82, -7.039],
  ['Tyrone', 'Sawel', 54.82, -7.039],
  ['Cavan', 'Cuilcagh', 54.201, -7.811],
  ['Fermanagh', 'Cuilcagh', 54.201, -7.811],
  ['Sligo', 'Truskmore', 54.374, -8.372],
  ['Leitrim', 'Truskmore SE Cairn', 54.372, -8.365],
  ['Louth', 'Slieve Foye', 54.043, -6.216],
  ['Armagh', 'Slieve Gullion', 54.122, -6.433],
  ['Antrim', 'Trostan', 55.046, -6.155],
  ['Clare', 'Moylussa', 52.834, -8.522],
  ['Laois', 'Arderin', 53.041, -7.654],
  ['Offaly', 'Arderin', 53.041, -7.654],
  ['Kilkenny', 'Brandon Hill', 52.51, -6.974],
  ['Roscommon', 'Seltannasaggart', 54.123, -8.143],
  ['Kildare', 'Cupidstown Hill', 53.226, -6.492],
  ['Monaghan', 'Slieve Beagh', 54.319, -7.253],
  ['Longford', 'Carn Clonhugh', 53.808, -7.714],
  ['Meath', 'Slieve na Calliagh', 53.744, -7.112],
  ['Westmeath', 'Mullaghmeen', 53.761, -7.287],
];

/** What the map calls a top, where the list calls it something else. */
const ALSO: Record<string, string> = { yrwyddfa: 'snowdon', snowdonyrwyddfa: 'snowdon', yrwyddfasnowdon: 'snowdon', carrauntuohil: 'carrauntoohil', corrantuathail: 'carrauntoohil', cheviot: 'thecheviot', blackdown: 'blackdown', lugnaquillia: 'lugnaquilla' };

/** A name with its accents and spaces taken out: "Sgùrr Mòr" and "Sgurr Mor" are one hill. */
export const hillKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\([^)]*\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

interface Spot {
  id?: string;
  kind?: string;
  name?: string;
  lat: number;
  lon: number;
  ele?: number;
}

/** Which list a summit is on, by the best-known that has it ("Munro", "Wainwright", "Marilyn"), or null. */
export function listOf(p: Spot): string | null {
  return labelOf(hillFor(p)?.lists ?? 0)?.name ?? null;
}

const IN: Record<string, string> = {
  Scotland: 'the highest mountain in Britain',
  England: 'the highest mountain in England',
  Wales: 'the highest mountain in Wales',
  'Northern Ireland': 'the highest mountain in Northern Ireland',
  'Republic of Ireland': 'the highest mountain in Ireland',
  'West Midlands': 'the highest point in the West Midlands',
  'East Riding of Yorkshire': 'the highest point in the East Riding of Yorkshire',
  'Isle of Wight': 'the highest point on the Isle of Wight',
  Durham: 'the highest point in County Durham',
};
const IRISH = /^(Kerry|Wicklow|Limerick|Tipperary|Down|Mayo|Carlow|Wexford|Waterford|Dublin|Donegal|Galway|Cork|Londonderry|Tyrone|Cavan|Fermanagh|Sligo|Leitrim|Louth|Armagh|Antrim|Clare|Laois|Offaly|Kilkenny|Roscommon|Kildare|Monaghan|Longford|Meath|Westmeath)$/;

/**
 * What a summit is the highest point of, in words ("the highest point in Surrey"), if it is: the
 * country before the county, and two counties together where it stands on their border.
 */
export function topOf(p: Spot): string | null {
  if (!p.name || (p.kind && p.kind !== 'peak' && p.kind !== 'viewpoint')) return null;
  const k = hillKey(p.name);
  const mine = TOPS.filter(([, name, lat, lon]) => {
    if (Math.abs(lat - p.lat) > 0.014 || Math.abs(lon - p.lon) > 0.024) return false;
    const want = hillKey(name);
    const got = ALSO[k] ?? k;
    return got === want || (want.length >= 6 && got.includes(want)) || (got.length >= 6 && want.includes(got));
  });
  if (!mine.length) return null;
  const nation = mine.find(([area]) => /^(Scotland|England|Wales|Northern Ireland|Republic of Ireland)$/.test(area));
  if (nation) return IN[nation[0]];
  const areas = mine.map(([area]) => area);
  if (areas.length === 1 && IN[areas[0]]) return IN[areas[0]];
  const county = (a: string) => (IRISH.test(a) ? `County ${a}` : a === 'Durham' ? 'County Durham' : a);
  return `the highest point in ${areas.slice(0, 2).map(county).join(' and ')}`;
}

/* ------------------------------------------------------------------------------------------------
 * The lists in full: every summit on them, with where it stands.
 *
 * From The Database of British and Irish Hills (hills-database.co.uk), which is published under
 * the Creative Commons Attribution 4.0 licence, by scripts/build-hills.ts. Until that has been
 * run the file is empty, and only what is written out above is known.
 * ---------------------------------------------------------------------------------------------- */

/** [number in the database, name, lat, lon, metres, lists (the bits of HILL_LISTS added up)] */
export type HillRow = [number, string, number, number, number, number];

export interface Hill {
  /** Its number in the Database of British and Irish Hills: the same from one edition to the next. */
  id: number;
  name: string;
  lat: number;
  lon: number;
  /** Height in metres. */
  m: number;
  /** Which lists it is on (see HILL_LISTS). */
  lists: number;
}

export interface HillList {
  /** The column it has in the database. */
  code: string;
  bit: number;
  name: string;
  plural: string;
  /** What puts a hill on it, to follow "a Graham: ". */
  gloss: string;
  /** 1 for the lists people set out to finish, 3 for the one that takes in every hill that stands alone. */
  tier: 1 | 2 | 3;
}

/** The lists carried, the most prized first: a hill on two is called by the earlier. */
export const HILL_LISTS: HillList[] = [
  { code: 'M', bit: 1, name: 'Munro', plural: 'Munros', gloss: 'a Scottish mountain over 3,000 ft', tier: 1 },
  { code: 'C', bit: 2, name: 'Corbett', plural: 'Corbetts', gloss: 'a Scottish mountain of 2,500 to 3,000 ft with a drop of 500 ft all round', tier: 1 },
  { code: 'W', bit: 4, name: 'Wainwright', plural: 'Wainwrights', gloss: 'one of the 214 Lake District fells that Alfred Wainwright described', tier: 1 },
  { code: 'G', bit: 8, name: 'Graham', plural: 'Grahams', gloss: 'a Scottish hill of 2,000 to 2,500 ft with a drop of 150 m all round', tier: 2 },
  { code: 'D', bit: 16, name: 'Donald', plural: 'Donalds', gloss: 'a hill over 2,000 ft in the Scottish Lowlands', tier: 2 },
  { code: 'Hew', bit: 32, name: 'Hewitt', plural: 'Hewitts', gloss: 'a hill over 2,000 ft in England, Wales or Ireland with a drop of 30 m all round', tier: 2 },
  { code: 'N', bit: 64, name: 'Nuttall', plural: 'Nuttalls', gloss: 'a top over 2,000 ft in England or Wales with a drop of 15 m all round', tier: 2 },
  { code: 'Ma', bit: 128, name: 'Marilyn', plural: 'Marilyns', gloss: 'a hill of any height that stands 150 m clear of the ground all round it', tier: 3 },
];

/** Every bit of HILL_LISTS: all the lists at once. */
export const ALL_LISTS = HILL_LISTS.reduce((a, l) => a | l.bit, 0);

/** The best-known list among those given (as bits added up), or null for none. */
export function labelOf(lists: number): HillList | null {
  return HILL_LISTS.find((l) => lists & l.bit) ?? null;
}

/** Every summit on the lists. Empty until the lists have been built in (see above). */
export let HILLS: Hill[] = [];
let byId = new Map<number, Hill>();
/** The summits by the square of country each stands in: squares a fiftieth of a degree each way. */
let byCell = new Map<number, Hill[]>();
const CELL = 50;
const cellOf = (lat: number, lon: number) => Math.floor(lat * CELL) * 100_000 + Math.floor((lon + 180) * CELL);

/** What each place asked about turned out to be (see hillFor). */
let found = new WeakMap<object, Hill | null>();

/** Take these as the lists. (The app does this once, below; tests do it with a few hills of their own.) */
export function useHills(rows: HillRow[]): void {
  HILLS = rows.map(([id, name, lat, lon, m, lists]) => ({ id, name, lat, lon, m, lists }));
  byId = new Map(HILLS.map((h) => [h.id, h]));
  byCell = new Map();
  for (const h of HILLS) {
    const k = cellOf(h.lat, h.lon);
    const list = byCell.get(k);
    if (list) list.push(h);
    else byCell.set(k, [h]);
  }
  found = new WeakMap();
}
useHills(rows as unknown as HillRow[]);

export const hillById = (id: number): Hill | undefined => byId.get(id);

/**
 * What the walker is collecting, for a search that asks for a summit new to them: the lists they
 * follow, and the summits they have done already. Set when a search begins (see Planner.suggest).
 */
export const collecting = { lists: ALL_LISTS, done: new Set<number>() };

/** Whether a place on the map is a listed summit the walker follows the list of and has not done. */
export function isNewTop(p: Spot): boolean {
  const hill = hillFor(p);
  return !!hill && (hill.lists & collecting.lists) !== 0 && !collecting.done.has(hill.id);
}

const RAD = Math.PI / 180;
/** Metres between two points close together. */
function gap(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const x = (bLon - aLon) * Math.cos(((aLat + bLat) / 2) * RAD);
  const y = bLat - aLat;
  return Math.sqrt(x * x + y * y) * 111_195;
}

/** The listed summits in a box of country: [south, west, north, east]. */
export function hillsIn(box: [number, number, number, number]): Hill[] {
  const out: Hill[] = [];
  if (!HILLS.length) return out;
  const [south, west, north, east] = box;
  const cells = (Math.floor(north * CELL) - Math.floor(south * CELL) + 1) * (Math.floor((east + 180) * CELL) - Math.floor((west + 180) * CELL) + 1);
  const inBox = (h: Hill) => h.lat >= south && h.lat <= north && h.lon >= west && h.lon <= east;
  // A box the size of a county is quicker gone through hill by hill than square by square.
  if (cells > HILLS.length) return HILLS.filter(inBox);
  for (let a = Math.floor(south * CELL); a <= Math.floor(north * CELL); a++)
    for (let b = Math.floor((west + 180) * CELL); b <= Math.floor((east + 180) * CELL); b++)
      for (const h of byCell.get(a * 100_000 + b) ?? []) if (inBox(h)) out.push(h);
  return out;
}

/** The listed summit nearest a point, if one stands within `within` metres of it. */
export function hillNear(lat: number, lon: number, within = 150): Hill | null {
  const dLat = within / 111_195;
  const dLon = dLat / Math.max(0.2, Math.cos(lat * RAD));
  let best: Hill | null = null;
  let least = within;
  for (const h of hillsIn([lat - dLat, lon - dLon, lat + dLat, lon + dLon])) {
    const d = gap(lat, lon, h.lat, h.lon);
    if (d <= least) {
      least = d;
      best = h;
    }
  }
  return best;
}

/**
 * The listed summit that a place on the map is, if it is one: the summit standing where the map
 * has it, or one of the same name a little way off (the map's cairn and the surveyors' highest
 * point are not always the same stones).
 */
/** The names a hill goes by, squashed: "Snowdon - Yr Wyddfa" is either, and "Dodd (Skiddaw)" is Dodd. */
const namesOf = (name: string): string[] => [name, ...name.split(/\s+[-/]\s+/)].map(hillKey).filter(Boolean);

/** A hill's name as a walker would say it: without the "(Skiddaw)" that tells one Dodd from another. */
export const plainName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '');

export function hillFor(p: Spot): Hill | null {
  if (!HILLS.length || (p.kind && p.kind !== 'peak')) return null;
  const known = found.get(p);
  if (known !== undefined) return known;
  let hill: Hill | null = null;
  if (p.id?.startsWith('hill:')) hill = byId.get(Number(p.id.slice(5))) ?? null;
  hill ??= hillNear(p.lat, p.lon, 150);
  if (!hill && p.name) {
    const k = namesOf(p.name);
    const dLat = 500 / 111_195;
    const dLon = dLat / Math.max(0.2, Math.cos(p.lat * RAD));
    hill = hillsIn([p.lat - dLat, p.lon - dLon, p.lat + dLat, p.lon + dLon]).find((h) => namesOf(h.name).some((n) => k.includes(n)) && gap(p.lat, p.lon, h.lat, h.lon) <= 500) ?? null;
  }
  found.set(p, hill);
  return hill;
}

/** Metres from a point to the nearest part of the line from a to b. */
function offLine(lat: number, lon: number, aLat: number, aLon: number, bLat: number, bLon: number): number {
  const k = Math.cos(lat * RAD);
  const ax = (aLon - lon) * k, ay = aLat - lat, bx = (bLon - lon) * k, by = bLat - lat;
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return Math.sqrt(x * x + y * y) * 111_195;
}

/**
 * The listed summits a line (lat, lon, lat, lon…) goes over: those it passes within `within`
 * metres of, in the order it comes to them. A path round the side of a hill is not over it.
 */
export function hillsAlong(coords: ArrayLike<number>, within = 90): Hill[] {
  const n = coords.length >> 1;
  if (n < 1 || !HILLS.length) return [];
  let south = 90, north = -90, west = 180, east = -180;
  for (let i = 0; i < n; i++) {
    const la = coords[2 * i], lo = coords[2 * i + 1];
    if (la < south) south = la;
    if (la > north) north = la;
    if (lo < west) west = lo;
    if (lo > east) east = lo;
  }
  const dLat = within / 111_195;
  const dLon = dLat / Math.max(0.2, Math.cos(north * RAD));
  const out: { hill: Hill; at: number }[] = [];
  for (const h of hillsIn([south - dLat, west - dLon, north + dLat, east + dLon])) {
    for (let i = 0; i < n; i++) {
      const j = Math.min(n - 1, i + 1);
      if (Math.abs(coords[2 * i] - h.lat) > 0.02 && Math.abs(coords[2 * j] - h.lat) > 0.02) continue;
      if (offLine(h.lat, h.lon, coords[2 * i], coords[2 * i + 1], coords[2 * j], coords[2 * j + 1]) <= within) {
        out.push({ hill: h, at: i });
        break;
      }
    }
  }
  return out.sort((a, b) => a.at - b.at).map((o) => o.hill);
}
