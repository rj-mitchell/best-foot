/**
 * Photographs from along a walk: what the country it crosses looks like, as
 * people who have been there photographed it. They come from Wikimedia
 * Commons, which holds several million photographs of these islands with
 * where each was taken (most of them given by the Geograph project, whose
 * contributors set out to photograph every square kilometre), all free to
 * show with the photographer's name.
 *
 * The walk is sampled at a handful of points; at each, Commons is asked what
 * was taken close by, and the most promising picture is kept. "Promising" is
 * judged from what can be known without looking: a view and not a road sign,
 * sharp enough to be worth showing, wider than it is tall.
 */
import { fastDist } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { getJson, plain } from './about';

export interface Picture {
  /** A small copy, for the strip. */
  src: string;
  w: number;
  h: number;
  /** Its page on Commons: the full picture, who took it and its licence. */
  page: string;
  /** What it shows, from its title. */
  title: string;
  /** Who took it, and the licence: "Ann Other, CC BY-SA 2.0". */
  credit: string;
  /** Roughly how far along the walk it was taken (metres), and where. */
  at: number;
  lat: number;
  lon: number;
}

/** How far from the walk (metres) a photograph may have been taken. */
const NEAR = 350;

/** The points along a walk to look for photographs at: more on a longer walk, none at its very ends. */
export function samplePoints(r: RouteResult): { lat: number; lon: number; at: number }[] {
  const c = r.coords;
  const n = c.length / 2;
  if (n < 2) return [];
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + fastDist(c[2 * i - 2], c[2 * i - 1], c[2 * i], c[2 * i + 1]);
  const total = along[n - 1];
  if (total < 800) return [];
  const count = Math.max(4, Math.min(8, Math.round(total / 1500)));
  const out: { lat: number; lon: number; at: number }[] = [];
  let i = 1;
  for (let k = 0; k < count; k++) {
    const want = ((k + 0.5) / count) * total;
    while (i < n - 1 && along[i] < want) i++;
    const p = { lat: c[2 * i], lon: c[2 * i + 1], at: (along[i] / total) * r.length };
    // (A there-and-back walk passes each place twice: once is enough.)
    if (!out.some((o) => fastDist(o.lat, o.lon, p.lat, p.lon) < NEAR * 1.5)) out.push(p);
  }
  return out;
}

/** Things that are photographed a great deal and that nobody goes for a walk to see. */
const DULL =
  /\b(signs?|signpost|fingerpost|waymark\w*|plaque|notice|noticeboard|information board|car ?park|parking|bus (stop|shelter)|junction|roundabout|lay-?by|road(side|works)?|a\d{1,4}|b\d{3,4}|m\d{1,2}|street|housing|houses|bungalows?|flats|(housing|industrial|trading) estate|hotel|guest house|inn|pub|shop|supermarket|garage|petrol|toilets?|bench|(field|farm|kissing) gate|gateway|gatepost|stile|fence|pylons?|mast|sub-?station|post ?box|letter ?box|phone ?box|telephone|bin|manhole|map|diagram|interior|inside|window|doorway|graves?|headstone|cattle grid|milestone|mile ?post|bench ?mark|cut ?mark|rivet|flush bracket|driveway|entrance|farm ?yard|barn|sheds?|caravans?|camp ?site|school|surgery|offices?|depot|sewage works|warehouse|railings|lamp ?post|drainage|pipe|culvert)\b/i;
/** How a great many photographs of nothing much are titled: "Footpath to Low Farm", "Field near Crosby". */
const PLAIN = /^(the |a |public )?(foot)?(path|track|lane|bridleway|fields?|farmland|(sheep )?pasture|farm track|minor road|hedge|grazing|sheep|cattle|dry stone wall)\b/i;
/** A title that is somebody's remark and not a description: "THE END! (My last photo of the trip)". */
const CHATTY = /[!?]|\bmy\b|\b[A-Z]{4,}\b|\(.{25,}\)/;
/** Words for things worth looking at. */
const SCENE =
  'view|panorama|summit|lake|tarn|loch|lough|llyn|reservoir|river|beck|burn|falls?|force|waterfall|valley|dale|glen|fell|hill|moor|mountain|crag|edge|ridge|pike|tor|scar|gorge|cave|peak|beach|bay|cove|cliffs?|coast|shore|sea|arch|stack|island|harbour|pier|lighthouse|wood|woodland|forest|trees|heath|common|downs|meadow|castle|abbey|priory|church|cathedral|ruins?|bridge|viaduct|mill|tower|monument|stones?|circle|cairn|sunset|sunrise|dawn|dusk|autumn|winter|snow|mist|bluebells|heather';
/** In a title, how a view is spoken of counts as well: "Derwentwater from Castlerigg". */
const VIEW = new RegExp(`\\b(${SCENE}|looking|from|across|over|top|water|down)\\b`, 'i');
const SEEN = new RegExp(`\\b(${SCENE})\\b`, 'i');

/** A title as it is on Commons, made into a caption: no "File:", no ".jpg", no catalogue number. */
export function captionOf(title: string): string {
  const t = title
    .replace(/^File:/, '')
    .replace(/\.(jpe?g|png|tiff?|webp)$/i, '')
    .replace(/\s*-\s*geograph\.org\.uk\s*-\s*\d+.*$/i, '')
    .replace(/\s*-\s*panoramio.*$/i, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s*\^\s*/g, ' & ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '')
    .trim();
  return t.length > 70 ? `${t.slice(0, 68).replace(/\s+\S*$/, '')}…` : t;
}

/**
 * The best of the photographs Commons has from one spot, or null if none is worth showing.
 * `taken` are the Commons pages of pictures already chosen for this walk.
 */
export function pickPicture(json: any, taken: Set<string> = new Set()): Omit<Picture, 'at' | 'lat' | 'lon'> | null {
  let best: { score: number; pic: Omit<Picture, 'at' | 'lat' | 'lon'> } | null = null;
  for (const p of Object.values(json?.query?.pages ?? {}) as any[]) {
    const i = p?.imageinfo?.[0];
    if (!i?.thumburl || !i.descriptionurl || taken.has(i.descriptionurl) || i.mime !== 'image/jpeg') continue;
    if (!/^https:\/\/[a-z.]+\.wikimedia\.org\//.test(i.thumburl) || !/^https:\/\/commons\.wikimedia\.org\//.test(i.descriptionurl)) continue;
    const w = Number(i.width);
    const h = Number(i.height);
    // Wide enough to be sharp on a phone, and wider than tall so that the strip is even.
    if (!(w >= 600 && h >= 400) || w / h < 1.15 || w / h > 3) continue;
    const meta = i.extmetadata ?? {};
    const title = captionOf(String(p.title ?? ''));
    const told = plain(String(meta.ImageDescription?.value ?? '')).slice(0, 200);
    if (!title || DULL.test(title)) continue;
    const licence = plain(String(meta.LicenseShortName?.value ?? ''));
    // Only what is free to show with a credit.
    if (!/^(CC[ -]BY|CC0|Public domain|PD\b)/i.test(licence)) continue;
    const who = plain(String(meta.Artist?.value ?? '')).replace(/\s+/g, ' ').slice(0, 60);
    const assessed = /featured|quality|valued/i.test(String(meta.Assessments?.value ?? ''));
    // A description that only says where it was "taken from" is not a view.
    const score =
      (assessed ? 4 : 0) + (VIEW.test(title) || SEEN.test(told) ? 2 : VIEW.test(told) ? 1 : 0) + (w >= 2000 ? 1.5 : w >= 1000 ? 1 : 0) - (DULL.test(told) ? 1.5 : 0) - (PLAIN.test(title) ? 1.5 : 0) - (CHATTY.test(String(p.title ?? '')) ? 1 : 0);
    if (!best || score > best.score)
      best = { score, pic: { src: i.thumburl, w: Number(i.thumbwidth) || 330, h: Number(i.thumbheight) || 220, page: i.descriptionurl, title, credit: [who, licence].filter(Boolean).join(', ') } };
  }
  return best && best.score >= 2 ? best.pic : null;
}

const askUrl = (lat: number, lon: number) =>
  'https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggsprimary=all&ggsnamespace=6' +
  `&ggscoord=${lat.toFixed(4)}%7C${lon.toFixed(4)}&ggsradius=${NEAR}&ggslimit=24&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata` +
  '&iiextmetadatafilter=Artist%7CLicenseShortName%7CImageDescription%7CAssessments&iiurlwidth=500&format=json&origin=*';

const STORE = 'trails.pictures.v2';
const KEEP = 40;
type Stored = Record<string, { p: Picture[]; t: number }>;
const inflight = new Map<string, Promise<Picture[]>>();

/** One walk and another of the same line are the same walk, whichever way round. */
const keyOf = (r: RouteResult) => `${r.start.lat.toFixed(3)},${r.start.lon.toFixed(3)}:${Math.round(r.length / 50)}:${r.coords.length}`;

function load(): Stored {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Stored;
  } catch {
    return {};
  }
}

/** The photographs already found for a walk, if it has been looked at before. */
export function knownPictures(r: RouteResult): Picture[] | undefined {
  const hit = load()[keyOf(r)];
  return hit && Date.now() - hit.t < 60 * 86400e3 ? hit.p : undefined;
}

/**
 * Photographs from along a walk, in the order they are come to: one from each spot looked at, where
 * there is one worth showing. Asked for a spot at a time. Throws only if nothing could be asked at all.
 */
export function picturesAlong(r: RouteResult): Promise<Picture[]> {
  const known = knownPictures(r);
  if (known) return Promise.resolve(known);
  const k = keyOf(r);
  let job = inflight.get(k);
  if (!job) {
    job = (async () => {
      const out: Picture[] = [];
      const taken = new Set<string>();
      let asked = 0;
      for (const pt of samplePoints(r)) {
        let json: unknown;
        try {
          json = await getJson(askUrl(pt.lat, pt.lon));
          asked++;
        } catch {
          // Refused or no signal: what has been found so far will do, and it is asked again another time.
          if (!asked) throw new Error('no pictures to be had');
          return out;
        }
        const pic = pickPicture(json, taken);
        if (pic) {
          taken.add(pic.page);
          out.push({ ...pic, ...pt });
        }
      }
      const all = load();
      all[k] = { p: out, t: Date.now() };
      const ids = Object.keys(all);
      if (ids.length > KEEP) for (const old of ids.sort((x, y) => all[x].t - all[y].t).slice(0, ids.length - KEEP)) delete all[old];
      try {
        localStorage.setItem(STORE, JSON.stringify(all));
      } catch {
        /* Full or unavailable. */
      }
      return out;
    })().finally(() => inflight.delete(k));
    inflight.set(k, job);
  }
  return job;
}
