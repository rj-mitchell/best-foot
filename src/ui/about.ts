/**
 * What can be said about a place on a walk: what it is and a few facts, from
 * the map's own tags, and — where there is one — the opening of its
 * Wikipedia article.
 */
import type { Poi } from '../engine/types';
import type { Units } from './format';

const SUB_LABEL: Record<string, string> = {
  castle: 'Castle',
  ruins: 'Ruins',
  fort: 'Fort',
  abbey: 'Abbey',
  monastery: 'Monastery',
  palace: 'Palace',
  archaeological_site: 'Archaeological site',
  stone_circle: 'Stone circle',
  megalith: 'Megalith',
  standing_stone: 'Standing stone',
  tumulus: 'Burial mound',
  hillfort: 'Hill fort',
  fortification: 'Ancient earthwork',
  settlement: 'Ancient settlement',
  monument: 'Monument',
  memorial: 'Memorial',
  battlefield: 'Battlefield',
  manor: 'Manor house',
  tower: 'Tower',
  city_gate: 'Town gate',
  wayside_cross: 'Wayside cross',
  wayside_shrine: 'Wayside shrine',
  cross: 'Old cross',
  high_cross: 'High cross',
  tomb: 'Tomb',
  mine: 'Old mine',
  mine_shaft: 'Old mine shaft',
  adit: 'Old mine entrance',
  lime_kiln: 'Lime kiln',
  kiln: 'Kiln',
  bridge: 'Historic bridge',
  aqueduct: 'Aqueduct',
  folly: 'Folly',
  stone: 'Stone',
  well: 'Well',
  stocks: 'Village stocks',
  pillory: 'Pillory',
  pound: 'Village pound',
  locomotive: 'Preserved locomotive',
  ship: 'Historic ship',
  wreck: 'Wreck',
  aircraft: 'Historic aircraft',
  cannon: 'Cannon',
  industrial: 'Industrial relic',
  windmill: 'Windmill',
  watermill: 'Watermill',
  lighthouse: 'Lighthouse',
  obelisk: 'Obelisk',
  cairn: 'Cairn',
  survey_point: 'Trig point',
  cave_entrance: 'Cave',
  arch: 'Rock arch',
  spring: 'Spring',
  cape: 'Headland',
  cliff: 'Crag',
  museum: 'Museum',
  garden: 'Garden',
  artwork: 'Artwork',
  sculpture: 'Sculpture',
  statue: 'Statue',
  chapel: 'Chapel',
  cathedral: 'Cathedral',
  lake: 'Lake',
  reservoir: 'Reservoir',
  pond: 'Pond',
  river: 'River',
  canal: 'Canal',
};

const KIND_LABEL: Partial<Record<Poi['kind'], string>> = {
  peak: 'Summit',
  viewpoint: 'Viewpoint',
  waterfall: 'Waterfall',
  church: 'Church',
  beach: 'Beach',
  wood: 'Woodland',
  water: 'Lake',
  historic: 'Historic site',
};

const words = (s: string) => s.replace(/_/g, ' ').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const listOf = (a: string[]) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const yes = (v: string | undefined) => v !== undefined && v !== 'no';

/** What sort of thing a place is: "Stone circle", "Ruined chapel", "Trig point". */
export function typeOf(p: Poi): string | null {
  const sub = p.sub;
  if (sub) {
    if (p.kind === 'historic' && sub === 'memorial' && p.info?.memorial === 'war_memorial') return 'War memorial';
    if (sub.startsWith('ruined_')) return `Ruined ${words(sub.slice(7))}`;
    if (SUB_LABEL[sub]) return SUB_LABEL[sub];
    if (p.kind !== 'water') return cap(words(sub));
  }
  return KIND_LABEL[p.kind] ?? null;
}

/** An OpenStreetMap date ("1823", "~1850", "C13", "1820s") in plain words. */
function dateWords(v: string): string | null {
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^(~)?(\d{3,4})(-\d\d(-\d\d)?)?$/))) return `${m[1] ? 'about ' : ''}${m[2]}`;
  if ((m = v.match(/^(~)?(\d{3,4})s$/))) return `${m[1] ? 'about ' : ''}the ${m[2]}s`;
  if ((m = v.match(/^(~)?C(\d{1,2})$/i))) {
    const n = Number(m[2]);
    const end = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
    return `the ${n}${end} century`;
  }
  if ((m = v.match(/^before (\d{3,4})$/i))) return `before ${m[1]}`;
  return null;
}

/** Short facts about a landmark, from the map: height, age, period, who looks after it. */
export function factsOf(p: Poi, units: Units): string[] {
  const i = p.info ?? {};
  const out: string[] = [];
  const h = parseFloat(i.height ?? '');
  if (isFinite(h) && h > 0 && h < 1000 && /^[\d.]+\s*m?$/.test(i.height!.trim()))
    out.push(units === 'mi' ? `${Math.round(h * 3.281)} ft high` : `${Math.round(h * 10) / 10} m high`);
  const period = i['historic:civilization'] ?? i['historic:period'];
  if (period) out.push(cap(words(period)));
  const date = i.start_date && dateWords(i.start_date);
  if (date) out.push(`dates from ${date}`);
  if (i.listed_status) out.push(`${i.listed_status.replace(/^grade/i, 'Grade')} listed`);
  else if (i.heritage) out.push('protected heritage site');
  if (p.kind === 'church' && i.denomination) out.push(cap(words(i.denomination)));
  if (i.artist_name) out.push(`by ${i.artist_name}`);
  const stop = p.kind === 'pub' || p.kind === 'cafe' || p.kind === 'restaurant' || p.kind === 'shop';
  if (!stop) {
    if (i.operator) out.push(`looked after by ${i.operator.replace(/^the /i, 'the ')}`);
    if (i.fee === 'yes') out.push('entry fee');
    else if (i.fee === 'no' && (p.kind === 'attraction' || p.kind === 'historic')) out.push('free entry');
  }
  return out;
}

const CUISINE: Record<string, string> = {
  pub: 'pub food',
  pub_food: 'pub food',
  british: 'British food',
  english: 'English food',
  scottish: 'Scottish food',
  welsh: 'Welsh food',
  irish: 'Irish food',
  regional: 'local dishes',
  coffee_shop: 'coffee',
  sandwich: 'sandwiches',
  cake: 'cakes',
  burger: 'burgers',
  steak_house: 'steaks',
  fish: 'fish',
  bbq: 'barbecue',
  breakfast: 'breakfasts',
  tea: 'tea',
  dessert: 'desserts',
  pie: 'pies',
  ice_cream: 'ice cream',
  international: 'a mixed menu',
};
const NATIONS = /^(italian|indian|chinese|thai|french|spanish|greek|turkish|mexican|japanese|vietnamese|nepalese|lebanese|american|mediterranean|asian|bangladeshi|pakistani|korean|portuguese|german|polish|persian|moroccan|caribbean|african|european|cornish)$/;

/** What the map says in place of an answer: "yes", "various", "unknown". None of it is the name of a dish or a brewery. */
const NO_NAME = /^(yes|no|none|unknown|other|others|etc\.?|n\/a|various|multiple|several|many|mixed|varies|changing|local|independent|free[ _]?house)$/i;
const SEVERAL = /^(various|multiple|several|many|mixed|varies|changing|others?)$/i;

/** "beers from Jennings and Robinsons", "beers from Jennings and others", "beers from several breweries": or nothing, where no brewery is named. */
function beersOf(tag: string | undefined): string | null {
  if (!tag || tag.length >= 60) return null;
  const said = tag.split(/[;,]/).map((b) => words(b)).filter(Boolean);
  const names = said.filter((b) => !NO_NAME.test(b)).slice(0, 3);
  const more = said.some((b) => SEVERAL.test(b));
  if (!names.length) return more ? 'beers from several breweries' : null;
  return `beers from ${listOf(more ? [...names, 'others'] : names)}`;
}

/**
 * What a pub, café, restaurant or shop offers, as far as the map records it:
 * "Serves pub food and pizza", "real ale", "vegetarian options".
 */
export function servesOf(p: Poi): string[] {
  const i = p.info ?? {};
  const out: string[] = [];
  if (i.cuisine) {
    const dishes = [...new Set(i.cuisine.split(/[;,]/).map((c) => c.trim().toLowerCase()).filter((c) => c && !NO_NAME.test(c)))]
      .slice(0, 4)
      .map((c) => CUISINE[c] ?? (NATIONS.test(c) ? `${cap(c)} food` : words(c)));
    if (dishes.length) out.push(`Serves ${listOf(dishes)}`);
  }
  if (yes(i.microbrewery)) out.push('brews its own beer');
  if (yes(i.real_ale)) out.push('real ale');
  if (yes(i.real_cider)) out.push('real cider');
  const beers = beersOf(i.brewery);
  if (beers) out.push(beers);
  const veg = i['diet:vegetarian'];
  const vegan = i['diet:vegan'];
  if (veg === 'only' || vegan === 'only') out.push(vegan === 'only' ? 'vegan' : 'vegetarian');
  else if (yes(veg) && yes(vegan)) out.push('vegetarian and vegan options');
  else if (yes(veg)) out.push('vegetarian options');
  else if (yes(vegan)) out.push('vegan options');
  if (yes(i['diet:gluten_free'])) out.push('gluten-free options');
  if (yes(i.breakfast)) out.push('breakfast');
  if (i.takeaway === 'only') out.push('takeaway only');
  else if (yes(i.takeaway)) out.push('takeaway');
  if (i.wheelchair === 'yes') out.push('step-free access');
  return out;
}

/** Words that say only what kind of thing a place is: nothing its symbol and label have not said already. */
const PLAIN = new Set(
  (
    'a an and the former small large old historic public country national local english british scottish welsh irish ' +
    'pub house inn bar hotel restaurant cafe café tearoom tea room rooms shop church chapel parish civil anglican ' +
    'village hamlet town city suburb settlement human area place locality building buildings structure architectural ' +
    'listed grade i ii iii farm farmhouse barn cottage hall bridge footbridge road street hill mountain peak summit fell ' +
    'moor valley dale lake tarn reservoir pond river stream beck waterfall wood woodland forest park garden monument ' +
    'memorial war castle ruin ruins mill station railway cave rock crag cliff island beach bay headland viewpoint ' +
    'nature reserve heritage site cultural tourist attraction museum'
  ).split(' '),
);

/**
 * Does a description say nothing new? A single short line that only names the
 * kind of place and where it is ("pub in Leeds", "village in North Yorkshire,
 * England") repeats the symbol and the map beside it. Anything with a date or
 * a figure in it, or a word of its own, is worth showing.
 */
export function saysNothing(text: string): boolean {
  const t = text.trim().replace(/\.$/, '');
  if (t.length > 90 || /[.!?;]\s/.test(t) || /\d/.test(t)) return false;
  // What comes after "in", "near", "at" or "on" is where it is, which the map shows.
  const what = t.split(/\s+(?:in|near|at|on)\s+/i)[0];
  const words = what.toLowerCase().match(/[a-zé]+/g) ?? [];
  return words.every((w) => PLAIN.has(w));
}

/** Is there likely to be more to read about this place than its one-line facts? */
export function hasMore(p: Poi): boolean {
  if (!p.name) return false;
  const i = p.info;
  if (i && (i.wikipedia || i.wikidata || i.description || i.inscription)) return true;
  switch (p.kind) {
    case 'peak':
    case 'waterfall':
    case 'water':
    case 'beach':
    case 'historic':
    case 'church':
    case 'attraction':
    case 'feature':
    case 'wood':
    case 'viewpoint':
      return true;
    case 'place':
      return p.place === 'village' || p.place === 'town' || p.place === 'city' || p.place === 'hamlet';
    default:
      return false;
  }
}

export interface Article {
  /** The opening of the article, plain text. */
  text: string;
  /** Where to read the rest. */
  url: string;
  source: 'Wikipedia' | 'Wikidata';
  /** A photograph of the place, from Wikimedia Commons. */
  image?: Photo;
}

export interface Photo {
  src: string;
  w: number;
  h: number;
  /** Its page on Wikimedia Commons, which says who took it and on what terms it may be used. */
  page: string;
  /** "Jane Smith, CC BY-SA 4.0", when that could be read. */
  credit?: string;
}

const STORE = 'trails.about.v2';
const KEEP = 200;
type Stored = Record<string, { a: Article | null; t: number }>;
let store: Stored | null = null;
const inflight = new Map<string, Promise<Article | null>>();

function load(): Stored {
  if (store) return store;
  try {
    store = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Stored;
    // What was kept before photographs were.
    localStorage.removeItem('trails.about.v1');
  } catch {
    store = {};
  }
  return store!;
}

function remember(id: string, a: Article | null): void {
  const s = load();
  s[id] = { a, t: Date.now() };
  const ids = Object.keys(s);
  if (ids.length > KEEP) for (const old of ids.sort((x, y) => s[x].t - s[y].t).slice(0, ids.length - KEEP)) delete s[old];
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* Full or unavailable: it just won't be there offline. */
  }
}

/** What has already been read about a place, if anything (works without a connection). */
export function knownArticle(p: Poi): Article | null | undefined {
  const hit = load()[p.id];
  // "Nothing found" is worth asking again after a month; an article keeps.
  if (!hit || (!hit.a && Date.now() - hit.t > 30 * 86400e3)) return undefined;
  // One kept from before such lines were left out.
  if (hit.a?.source === 'Wikidata' && saysNothing(hit.a.text)) return null;
  return hit.a;
}

/** When Wikipedia says it is being asked too much, leave it alone until this time. */
let restUntil = 0;

export async function getJson(url: string): Promise<any> {
  if (Date.now() < restUntil) throw new Error('resting');
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (res.status === 429) {
    const wait = Number(res.headers.get('Retry-After'));
    restUntil = Date.now() + Math.min(600, Math.max(30, isFinite(wait) ? wait : 60)) * 1000;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Cut to about `max` characters, at the end of a sentence where there is one. */
export function trim(text: string, max = 700): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.) '));
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Plain words from the scrap of HTML that Commons keeps an author's name in. */
export const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** When asking for credits was last refused: they are let be for a while, without holding up the articles. */
let creditRestUntil = 0;

/** Who took a photograph on Commons and under what licence, if it can be found out. Never throws. */
async function creditOf(file: string): Promise<string | undefined> {
  if (Date.now() < creditRestUntil) return undefined;
  try {
    const res = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist%7CLicenseShortName&format=json&origin=*`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) {
      if (res.status === 429) creditRestUntil = Date.now() + 5 * 60000;
      return undefined;
    }
    const j = await res.json();
    const meta = (Object.values(j?.query?.pages ?? {})[0] as any)?.imageinfo?.[0]?.extmetadata;
    const who = plain(String(meta?.Artist?.value ?? ''));
    const terms = plain(String(meta?.LicenseShortName?.value ?? ''));
    const parts = [who.length > 60 ? `${who.slice(0, 57)}…` : who, terms].filter(Boolean);
    return parts.length ? parts.join(', ') : undefined;
  } catch {
    creditRestUntil = Date.now() + 60000;
    return undefined;
  }
}

/**
 * The picture Wikipedia shows for an article, at a size for a phone. Only
 * pictures held on Wikimedia Commons, which are free to reuse with credit.
 */
export async function photoOf(thumb: { source?: string; width?: number; height?: number } | undefined, full: { width?: number } | undefined): Promise<Photo | undefined> {
  const m = thumb?.source?.match(/^(https:\/\/[a-z.]+\.wikimedia\.org\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\/)(\d+)(px-[^?]+)/);
  if (!m || !thumb?.width || !thumb.height) return undefined;
  // Commons makes pictures in set widths only: 500 is the one for a phone held upright.
  const wide = (full?.width ?? 0) >= 500 ? 500 : Number(m[3]);
  let file: string;
  try {
    file = decodeURIComponent(m[2]);
  } catch {
    return undefined;
  }
  return {
    src: `${m[1]}${wide}${m[4]}`,
    w: wide,
    h: Math.round((thumb.height * wide) / thumb.width),
    page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
    credit: await creditOf(file.replace(/_/g, ' ')),
  };
}

async function summary(lang: string, title: string): Promise<Article | null> {
  const j = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`);
  if (!j || j.type === 'disambiguation' || !j.extract) return null;
  const url = j.content_urls?.mobile?.page ?? j.content_urls?.desktop?.page ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  const image = await photoOf(j.thumbnail, j.originalimage);
  return { text: trim(j.extract), url, source: 'Wikipedia', ...(image ? { image } : {}) };
}

export const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^the /, '')
    .replace(/[^a-z0-9]/g, '');

/** An article about something of the same name within reach of the place, if Wikipedia has one. */
async function nearby(p: Poi): Promise<Article | null> {
  const span = p.box ? (Math.hypot(p.box[2] - p.box[0], (p.box[3] - p.box[1]) * 0.6) * 111000) / 2 : 0;
  const radius = Math.round(Math.max(1000, Math.min(10000, span + 500)));
  const j = await getJson(
    `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${p.lat.toFixed(5)}%7C${p.lon.toFixed(5)}&gsradius=${radius}&gslimit=50&format=json&origin=*`,
  );
  const want = squash(p.name!);
  if (want.length < 4) return null;
  for (const hit of (j?.query?.geosearch ?? []) as { title: string }[]) {
    // "Latrigg", "Grasmere (lake)", "Hathersage, Derbyshire" all match their plain name.
    const plain = squash(hit.title.replace(/\s*\(.*\)$/, '').replace(/,.*$/, ''));
    if (plain === want) return summary('en', hit.title);
  }
  return null;
}

/**
 * The opening of the Wikipedia article about a place: the one the map links
 * to if it does, otherwise one of the same name close by. Null if there is
 * none; throws if it could not be looked up (offline, say).
 */
export function readAbout(p: Poi): Promise<Article | null> {
  const known = knownArticle(p);
  if (known !== undefined) return Promise.resolve(known);
  let job = inflight.get(p.id);
  if (!job) {
    job = (async () => {
      const i = p.info ?? {};
      let found: Article | null = null;
      const link = i.wikipedia?.match(/^([a-z-]{2,10}):(.+)$/);
      if (link && link[1] === 'en') found = await summary('en', link[2]);
      if (!found && i.wikidata && /^Q\d+$/.test(i.wikidata)) {
        const j = await getJson(
          `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${i.wikidata}&props=sitelinks%7Cdescriptions&sitefilter=enwiki&languages=en&format=json&origin=*`,
        );
        const e = j?.entities?.[i.wikidata];
        const title = e?.sitelinks?.enwiki?.title;
        if (title) found = await summary('en', title);
        const d = e?.descriptions?.en?.value;
        if (!found && d && !saysNothing(d)) found = { text: `${cap(d)}.`, url: `https://www.wikidata.org/wiki/${i.wikidata}`, source: 'Wikidata' };
      }
      // An article in Welsh, Irish or Gaelic is better than none.
      if (!found && link && link[1] !== 'en') found = await summary(link[1], link[2]);
      if (!found && !i.wikipedia && !i.wikidata && p.name) found = await nearby(p);
      remember(p.id, found);
      return found;
    })().finally(() => inflight.delete(p.id));
    inflight.set(p.id, job);
  }
  return job;
}

/** The lookups made ahead of being asked wait here, one behind another. */
let line: Promise<unknown> = Promise.resolve();

/**
 * As readAbout, but one place at a time: for finding out whether there is
 * anything to read about each place on a walk before offering to show it,
 * without asking Wikipedia a dozen things at once.
 */
export function readAboutInTurn(p: Poi): Promise<Article | null> {
  const known = knownArticle(p);
  if (known !== undefined) return Promise.resolve(known);
  const job = line.then(() => readAbout(p));
  line = job.catch(() => undefined);
  return job;
}

/**
 * Fetch and keep what there is to read about the more notable places on a
 * walk, so it is there without a connection. One at a time, and it stops at
 * the first refusal: this is a courtesy download, not worth hammering anyone for.
 * Never throws.
 */
export async function keepAbout(places: Poi[], most = 16): Promise<void> {
  const todo = places.filter((p) => hasMore(p) && knownArticle(p) === undefined).slice(0, most);
  for (const p of todo) {
    try {
      await readAbout(p);
    } catch {
      return;
    }
  }
}
