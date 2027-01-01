/**
 * The story of a walk: what is known about the country it crosses, the river
 * or the old road it follows and the places it is for. Not every name on the
 * map, which the list of places has, but the few things that make this walk
 * this walk, each with the part of its history that a walker would tell
 * another on the way up.
 *
 * What is written comes from Wikipedia, which has an article on most of what
 * a walk in these islands is known for; the rest is worked out here: which
 * things are worth telling about, which part of a long article to tell, and
 * what the article's own filing says about it (a Munro, a scheduled monument,
 * a national trail).
 */
import { fastDist } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { fameOf, type Highlight } from '../engine/suggest';
import { listOf } from '../engine/hills';
import { isRefreshment } from '../engine/types';
import { getJson, photoOf, readAbout, squash, trim, type Photo } from './about';

/** Something on a walk that has a story. */
export interface Subject {
  id: string;
  name: string;
  what: 'place' | 'land' | 'water' | 'trail' | 'area';
  /** Metres along the walk: where the place is passed, or the middle of the stretch on the land or by the water. */
  at: number;
  /** Metres of the walk spent on it or beside it, for land, water and trails. */
  length?: number;
  lat: number;
  lon: number;
  poi?: Highlight;
  /** The article about it, where that is known without looking. */
  article?: string;
}

export interface Story {
  /** What the article is called. */
  title: string;
  /** What the place is, in the article's opening words. */
  lead: string;
  /** The part of its past most worth telling, and the heading the article puts it under. */
  more?: { heading: string; text: string };
  /** What it is listed as: "Munro", "Grade I listed", "National Trail". */
  badges: string[];
  url: string;
  image?: Photo;
}

/** The point `d` metres along a walk. */
function pointAlong(r: RouteResult, d: number): { lat: number; lon: number } {
  const c = r.coords;
  const n = c.length / 2;
  if (n < 2) return r.start;
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + fastDist(c[2 * i - 2], c[2 * i - 1], c[2 * i], c[2 * i + 1]);
  // (The line drawn can be a little shorter or longer than the walk's own figure.)
  const want = (Math.max(0, Math.min(r.length, d)) / (r.length || 1)) * along[n - 1];
  let i = 1;
  while (i < n - 1 && along[i] < want) i++;
  const t = along[i] > along[i - 1] ? (want - along[i - 1]) / (along[i] - along[i - 1]) : 0;
  return { lat: c[2 * i - 2] + (c[2 * i] - c[2 * i - 2]) * t, lon: c[2 * i - 1] + (c[2 * i + 1] - c[2 * i - 1]) * t };
}

/** A waymarked route's name as an article would have it: "North Downs Way", not "North Downs Way (Section 3)". */
const trailTitle = (name: string) =>
  name
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/,.*$/, '')
    .replace(/^the /i, '')
    .trim();

/**
 * What on a walk is worth telling the story of, in the order it is met: the
 * places it is for, the country it crosses, the water and the old way it
 * follows. Six at most.
 */
export function subjectsOf(r: RouteResult, most = 6): Subject[] {
  const L = r.length || 1;
  const out: Subject[] = [];
  const taken = new Set<string>();
  const add = (s: Subject) => {
    const k = squash(s.name);
    if (!k || taken.has(k) || out.length >= most) return;
    taken.add(k);
    out.push(s);
  };
  const place = (h: Highlight): Subject => ({ id: `p:${h.id}`, name: h.name!, what: 'place', at: h.at, lat: h.lat, lon: h.lon, poi: h });
  const named = (what: 'land' | 'water' | 'trail', name: string, at: number, length: number): Subject => {
    const p = pointAlong(r, at);
    return { id: `${what}:${squash(name)}:${p.lat.toFixed(1)},${p.lon.toFixed(1)}`, name, what, at, length, ...p };
  };

  // Sights that somebody has written about: the better known first.
  // (One with an article of its own, or well known and at least in the catalogue. Not the hotel that happens to be listed.)
  const sights: Highlight[] = [];
  for (const { h } of r.highlights
    .filter((h) => h.name && !isRefreshment(h.kind) && !/^(shop|parking|toilets|tap|picnic|station)$/.test(h.kind) && !/\b(hotel|inn|guest house|b&b)\b/i.test(h.name))
    .filter((h) => h.kind !== 'place' || h.place === 'locality')
    .map((h) => ({ h, w: fameOf(h) }))
    .filter((x) => (x.h.info?.wikipedia ? x.w >= 0.45 : x.h.info?.wikidata ? x.w >= 0.75 : false))
    .sort((a, b) => b.w - a.w)) {
    // Two things in one spot, or two names for one article (a fell and its other top), are one story.
    if (sights.some((s) => fastDist(s.lat, s.lon, h.lat, h.lon) < 200 || (!!h.info?.wikipedia && s.info?.wikipedia === h.info.wikipedia))) continue;
    sights.push(h);
  }
  for (const h of sights.slice(0, 2)) add(place(h));
  for (const l of (r.lands ?? []).filter((l) => l.length >= Math.max(800, 0.12 * L)).slice(0, 2)) add(named('land', l.name, l.at ?? L / 2, l.length));
  const water = r.waters?.[0];
  if (water && water.length >= Math.max(1000, 0.15 * L) && !/basin|sewage|drain\b/i.test(water.name)) add(named('water', water.name, water.at ?? L / 2, water.length));
  const trail = r.trails[0];
  if (trail && trail.length >= 0.29 * L && trailTitle(trail.name).length >= 4) add(named('trail', trailTitle(trail.name), L / 2, trail.length));
  for (const h of sights.slice(2, 4)) add(place(h));
  // A village walked through has its own history, if there is room to tell it.
  const village = r.highlights.find((h) => h.kind === 'place' && /^(village|town)$/.test(h.place ?? '') && h.name && (h.info?.wikipedia || h.info?.wikidata) && h.at > 0.1 * L && h.at < 0.9 * L);
  if (village) add(place(village));
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The things on a walk in the order their picture would best stand for the whole of it: what the
 * walk is named for, and the open country, water or sight it is for, before a village it happens
 * to pass through (whose article is as likely to show its church hall as anything).
 */
export function leadOrder(r: RouteResult): Subject[] {
  const title = r.title.toLowerCase();
  const L = r.length || 1;
  const worth = (s: Subject): number => {
    const settlement = s.poi?.kind === 'place' && s.poi.place !== 'locality';
    const kind = s.what === 'land' ? 3 : s.what === 'water' ? 2 : s.what === 'trail' ? 0 : settlement ? -1 : 2 + (s.poi ? fameOf(s.poi) : 0);
    return (title.includes(s.name.toLowerCase()) ? 4 : 0) + kind + Math.min(1, (s.length ?? 0) / L);
  };
  return subjectsOf(r)
    .map((s) => ({ s, w: worth(s) }))
    .sort((a, b) => b.w - a.w)
    .map((x) => x.s);
}

/* ---------- reading an article ---------- */

export interface Section {
  level: number;
  heading: string;
  text: string;
}

/** An article's plain text, cut at its headings ("== History =="). The opening comes back under an empty heading. */
export function sectionsOf(extract: string): Section[] {
  const out: Section[] = [{ level: 1, heading: '', text: '' }];
  for (const line of extract.split('\n')) {
    const m = line.match(/^(={2,})\s*(.+?)\s*\1\s*$/);
    if (m) out.push({ level: m[1].length, heading: m[2], text: '' });
    else out[out.length - 1].text += `${line}\n`;
  }
  return out;
}

/** What plain-text extracts leave behind where a pronunciation or a footnote was. */
const tidy = (s: string) =>
  s
    .replace(/\(\s*[,;:]?\s*(listen)?\s*\)/gi, '')
    .replace(/\[[^\]]{0,12}\]/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();

/** Sections to tell from, best first: its past, then its legends, then what was written or painted there, then its name. */
const TELL: [RegExp, string | null][] = [
  [/^(history|foundation|origins?|founding|early history|background|the story)\b|\bhistory$/i, null],
  [/legend|folklore|myth|tradition/i, null],
  [/literature|in (art|fiction|poetry|popular culture)|culture|cultural|arts?$|writers|wordsworth|associations/i, null],
  [/^(mining|quarrying|industry|industrial history)\b/i, null],
  [/^(etymology|toponymy|name|names|the name|naming)\b|etymology$/i, 'The name'],
];
/** Headings that say "history" and mean something else. */
const NOT_ITS_PAST = /natural history|geolog|glaci|climate|transport|demograph|governance|politic|sport|education|notable/i;

/** The part of an article most worth telling a walker, cut to a paragraph or two. Null if it has nothing of the kind. */
export function tellingOf(sections: Section[]): { heading: string; text: string } | null {
  for (const [re, label] of TELL) {
    for (let i = 1; i < sections.length; i++) {
      const s = sections[i];
      if (s.level !== 2 || !re.test(s.heading) || NOT_ITS_PAST.test(s.heading)) continue;
      // What is under it, through any headings of its own ("History", then "Tourism").
      let body = s.text;
      for (let k = i + 1; k < sections.length && sections[k].level > s.level; k++) body += `\n${sections[k].text}`;
      const paras = body
        .split(/\n+/)
        .map(tidy)
        .filter((p) => p.length >= 60);
      let text = '';
      for (const p of paras) {
        text += (text ? ' ' : '') + p;
        if (text.length >= 340) break;
      }
      if (text.length >= 120) return { heading: label ?? s.heading, text: trim(text, 640) };
    }
  }
  return null;
}

/** What an article's categories say its subject is listed as, the most telling first. Four at most. */
export function badgesOf(categories: string[]): string[] {
  const has = (re: RegExp) => categories.some((c) => re.test(c));
  const grade = categories.map((c) => c.match(/^Grade (I|II\*|II) listed/)?.[1]).filter(Boolean) as string[];
  const first = (re: RegExp) => categories.map((c) => c.match(re)?.[1]).filter(Boolean)[0];
  const year = first(/^(\d{3,4}) establishments in /);
  const decade = first(/^(\d{3,4})s establishments in /);
  const built = first(/ completed in (\d{3,4})$/);
  const age = year ? `Founded ${year}` : decade ? `Founded in the ${decade}s` : built ? `Built ${built}` : undefined;
  const out: (string | false | undefined)[] = [
    has(/^World Heritage Sites in /) && 'World Heritage Site',
    has(/^National Trails of |^National Trails$/) ? 'National Trail' : has(/^Scotland's Great Trails/) ? 'One of Scotland’s Great Trails' : has(/^Long-distance (footpaths|trails|walks)/) && 'Long-distance path',
    has(/^Munros$/) && 'Munro',
    has(/^Corbetts$/) && 'Corbett',
    has(/^Grahams$/) && 'Graham',
    has(/^Highest points of .*count(y|ies)/) && 'County top',
    has(/^Scheduled monuments in /) && 'Scheduled monument',
    grade.length ? `Grade ${grade.includes('I') ? 'I' : grade.includes('II*') ? 'II*' : 'II'} listed` : undefined,
    has(/^National Trust properties/) && 'National Trust',
    has(/^English Heritage sites/) && 'English Heritage',
    has(/^Historic Environment Scotland properties|^Historic Scotland properties/) && 'Historic Environment Scotland',
    has(/^Cadw\b/) && 'Cadw',
    has(/^Registered historic battlefields|^Battlefields in /) && 'Battlefield',
    has(/^Hill forts in |^Iron Age sites/) && 'Iron Age site',
    has(/^Roman (sites|forts|villas|roads|fortifications|towns)/) && 'Roman site',
    has(/^Stone circles|^Megalithic monuments|^Stone Age sites|^Bronze Age sites/) && 'Prehistoric site',
    has(/^National nature reserves/) ? 'National Nature Reserve' : has(/nature reserves in /i) && 'Nature reserve',
    has(/^Sites of Special Scientific Interest/) && 'Site of Special Scientific Interest',
    has(/^Country parks in /) && 'Country park',
    has(/^Marilyns of /) && 'Marilyn',
    age,
  ];
  return (out.filter(Boolean) as string[]).slice(0, 4);
}

interface Page {
  title: string;
  extract: string;
  categories: string[];
  description: string;
  lat?: number;
  lon?: number;
  thumbnail?: { source?: string; width?: number; height?: number };
  original?: { width?: number };
}

const API =
  'https://en.wikipedia.org/w/api.php?action=query&prop=extracts%7Ccategories%7Ccoordinates%7Cdescription%7Cpageimages%7Cpageprops&ppprop=disambiguation' +
  '&explaintext=1&exsectionformat=wiki&cllimit=100&clshow=!hidden&piprop=thumbnail%7Coriginal%7Cname&pithumbsize=500&redirects=1&format=json&origin=*&titles=';

/** Reads a reply from Wikipedia for one title. Null for no such article, or a page that only lists others of the name. */
export function pageOf(json: any): Page | null {
  const p = Object.values(json?.query?.pages ?? {})[0] as any;
  if (!p || p.missing !== undefined || p.invalid !== undefined || p.pageprops?.disambiguation !== undefined || !p.extract) return null;
  const at = p.coordinates?.[0];
  return {
    title: String(p.title),
    extract: String(p.extract),
    categories: ((p.categories ?? []) as { title: string }[]).map((c) => c.title.replace(/^Category:/, '')),
    description: String(p.description ?? ''),
    ...(at && isFinite(at.lat) && isFinite(at.lon) ? { lat: Number(at.lat), lon: Number(at.lon) } : {}),
    thumbnail: p.thumbnail,
    original: p.original,
  };
}

const HERE = /\b(England|English|Scotland|Scottish|Wales|Welsh|Ireland|Irish|Britain|British|United Kingdom|UK|Isle of Man|Manx|Cumbria|Yorkshire|Cornwall|Devon|Surrey|Kent|Sussex|Highlands?)\b/;

/**
 * Is an article found by name alone about the thing on this walk, and not a namesake? One with
 * a position must be near; one without must be the right sort of thing, in these islands, and
 * called what the thing is called.
 */
export function fits(p: Page, s: Subject): boolean {
  const far = p.lat === undefined ? null : fastDist(p.lat, p.lon!, s.lat, s.lon);
  const about = `${p.description} ${p.extract.slice(0, 400)}`;
  const sameName = squash(p.title.replace(/\s*\(.*\)$/, '').replace(/,.*$/, '')) === squash(s.name);
  if (s.what === 'trail') return /footpath|trail|path|walk|way\b|route/i.test(about) && HERE.test(about) && (far === null || far <= 200_000);
  if (s.what === 'water') return far !== null ? far <= 90_000 : sameName && HERE.test(about) && /river|canal|lake|loch|lough|reservoir|tarn|stream|beck|burn|brook|estuary|water/i.test(about);
  return far !== null ? far <= 15_000 : sameName && HERE.test(about);
}

async function fetchPage(title: string): Promise<Page | null> {
  return pageOf(await getJson(API + encodeURIComponent(title)));
}

/** The article the map itself points to for a place, if it is an English one. */
async function linkedTitle(s: Subject): Promise<string | null> {
  const i = s.poi?.info ?? {};
  const link = i.wikipedia?.match(/^en:(.+)$/);
  if (link) return link[1];
  if (i.wikidata && /^Q\d+$/.test(i.wikidata)) {
    const j = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${i.wikidata}&props=sitelinks&sitefilter=enwiki&format=json&origin=*`);
    return j?.entities?.[i.wikidata]?.sitelinks?.enwiki?.title ?? null;
  }
  return null;
}

/** An article of the same name close by, for land and places the map gives no link for. */
async function nearbyTitle(s: Subject): Promise<string | null> {
  const want = squash(s.name);
  if (want.length < 4) return null;
  const j = await getJson(
    `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${s.lat.toFixed(5)}%7C${s.lon.toFixed(5)}&gsradius=10000&gslimit=50&format=json&origin=*`,
  );
  for (const hit of (j?.query?.geosearch ?? []) as { title: string }[]) if (squash(hit.title.replace(/\s*\(.*\)$/, '').replace(/,.*$/, '')) === want) return hit.title;
  return null;
}

/** An article, made into what is shown. */
export async function storyOf(p: Page): Promise<Story> {
  const sections = sectionsOf(p.extract);
  const opening = sections[0].text
    .split(/\n+/)
    .map(tidy)
    .filter((t) => t.length >= 40);
  const more = tellingOf(sections);
  // Where there is nothing of its past to tell, more of the opening is.
  const lead = trim(opening.slice(0, more ? 1 : 2).join(' ') || tidy(p.extract), more ? 380 : 620);
  const badges = badgesOf(p.categories);
  const image = await photoOf(p.thumbnail, p.original);
  return {
    title: p.title,
    lead,
    ...(more ? { more } : {}),
    badges,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
    ...(image ? { image } : {}),
  };
}

/* ---------- keeping what has been read ---------- */

const STORE = 'trails.story.v2';
/** An earlier store, whose stories carried labels no longer given. */
const OLD_STORE = 'trails.story.v1';
const KEEP = 150;
type Stored = Record<string, { s: Story | null; t: number }>;
let store: Stored | null = null;
const inflight = new Map<string, Promise<Story | null>>();

function load(): Stored {
  if (store) return store;
  try {
    localStorage.removeItem(OLD_STORE);
    store = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Stored;
  } catch {
    store = {};
  }
  return store!;
}

function remember(id: string, s: Story | null): void {
  const all = load();
  all[id] = { s, t: Date.now() };
  const ids = Object.keys(all);
  if (ids.length > KEEP) for (const old of ids.sort((x, y) => all[x].t - all[y].t).slice(0, ids.length - KEEP)) delete all[old];
  try {
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* Full or unavailable: it just won't be there offline. */
  }
}

/** What has already been read, if anything (works without a connection). Undefined if it has not been looked up. */
export function knownStory(s: Subject): Story | null | undefined {
  const hit = load()[s.id];
  // "Nothing found" is worth asking again after a month; a story keeps.
  if (!hit || (!hit.s && Date.now() - hit.t > 30 * 86400e3)) return undefined;
  return hit.s;
}

/** The story of one thing on a walk. Null if there is none to tell; throws if it could not be looked up (offline, say). */
export function readStory(s: Subject): Promise<Story | null> {
  const known = knownStory(s);
  if (known !== undefined) return Promise.resolve(known);
  let job = inflight.get(s.id);
  if (!job) {
    job = (async () => {
      let page: Page | null = null;
      const linked = s.article ?? (s.poi ? await linkedTitle(s) : null);
      if (linked) page = await fetchPage(linked);
      if (!page && !linked) {
        // By name: the article called what this is called, if it is this; failing that, one of the name close by.
        const byName = await fetchPage(s.name);
        if (byName && fits(byName, s)) page = byName;
        if (!page && s.what !== 'trail') {
          const near = await nearbyTitle(s);
          if (near) page = await fetchPage(near);
        }
      }
      let found: Story | null = page ? await storyOf(page) : null;
      // An article in Welsh, Irish or Gaelic, or a line from the catalogue, is better than nothing.
      if (!found && s.poi) {
        const a = await readAbout(s.poi);
        if (a) found = { title: s.name, lead: a.text, badges: [], url: a.url, ...(a.image ? { image: a.image } : {}) };
      }
      // A Munro is a Munro whether or not its article is filed as one.
      const list = s.poi ? listOf(s.poi) : null;
      if (found && list && !found.badges.includes(list)) found = { ...found, badges: [list, ...found.badges].slice(0, 4) };
      remember(s.id, found);
      return found;
    })().finally(() => inflight.delete(s.id));
    inflight.set(s.id, job);
  }
  return job;
}

/** Lookups wait here one behind another: a walk's stories are asked for in turn, not all at once. */
let line: Promise<unknown> = Promise.resolve();

export function readStoryInTurn(s: Subject): Promise<Story | null> {
  const known = knownStory(s);
  if (known !== undefined) return Promise.resolve(known);
  const job = line.then(() => readStory(s));
  line = job.catch(() => undefined);
  return job;
}

/** Fetch and keep a walk's stories, so they are there without a connection. Stops at the first refusal. Never throws. */
export async function keepStories(r: RouteResult): Promise<void> {
  for (const s of subjectsOf(r)) {
    if (knownStory(s) !== undefined) continue;
    try {
      await readStoryInTurn(s);
    } catch {
      return;
    }
  }
}

/**
 * What is shown of what was found: each article once, however many names on the walk led to it
 * (the fell, and the moor it stands on), the place itself in preference.
 */
export function onceEach<T extends { s: Subject; story: Story }>(told: T[]): T[] {
  const out: T[] = [];
  for (const t of told) {
    const i = out.findIndex((o) => o.story.url === t.story.url);
    if (i < 0) out.push(t);
    else if (t.s.what === 'place' && out[i].s.what !== 'place') out[i] = t;
  }
  return out;
}

/** The stories of a walk that are already to hand, in the order they are met: for printing. */
export function storiesToHand(r: RouteResult): { subject: Subject; story: Story }[] {
  return onceEach(
    subjectsOf(r)
      .map((s) => ({ s, story: knownStory(s) }))
      .filter((x): x is { s: Subject; story: Story } => !!x.story),
  ).map(({ s, story }) => ({ subject: s, story }));
}
