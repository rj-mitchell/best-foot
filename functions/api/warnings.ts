/**
 * The Met Office's weather warnings for a place: a Cloudflare Pages Function
 * at /api/warnings.
 *
 * They are read from MeteoAlarm, the European weather services' shared feed,
 * which carries each United Kingdom warning with the outline of the area it
 * covers. The whole feed is fetched (so nothing about where anyone is leaves
 * this site), kept for four minutes at most, since a warning must not be shown
 * long after it has changed, and the warnings whose outlines take in the place
 * are picked out here. Ireland's come without outlines and are not read.
 */
import { agentFor, placeOf } from './weather';

const FEED = 'https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-united-kingdom';
const KEEP = 240;

export interface Warning {
  /** As issued: "Yellow ice warning". */
  event: string;
  /** The regions it names, as issued. */
  area: string;
  /** When it was issued, when it starts and when it ends (ISO times). */
  sent: string;
  onset: string;
  expires: string;
  severity: string;
  certainty: string;
  /** Its page at meteoalarm.org. */
  link: string;
}

const unescape = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (entry: string, name: string): string => unescape(new RegExp(`<${name}>([^<]*)</${name}>`).exec(entry)?.[1]?.trim() ?? '');

/** The feed's warnings, each with the outlines it covers as flat lists of latitude, longitude. */
export function readFeed(xml: string): { w: Warning; id: string; outlines: number[][] }[] {
  const out = new Map<string, { w: Warning; id: string; outlines: number[][] }>();
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    if (tag(e, 'cap:status') !== 'Actual' || tag(e, 'cap:message_type') === 'Cancel') continue;
    const id = tag(e, 'cap:identifier') || tag(e, 'id');
    const outlines = [...e.matchAll(/<cap:polygon>([^<]*)<\/cap:polygon>/g)]
      .map((p) => p[1].trim().split(/[\s,]+/).map(Number))
      .filter((p) => p.length >= 6 && p.length % 2 === 0 && p.every(isFinite));
    const event = tag(e, 'cap:event');
    if (!id || !event || !outlines.length) continue;
    const have = out.get(id);
    if (have) {
      have.outlines.push(...outlines);
      continue;
    }
    const link = unescape(/<link[^>]*href="(https:\/\/meteoalarm\.org[^"]*)"[^>]*hreflang/.exec(e)?.[1] ?? 'https://meteoalarm.org');
    out.set(id, {
      id,
      outlines,
      w: { event, area: tag(e, 'cap:areaDesc').replace(/\s*\|\s*/g, ', '), sent: tag(e, 'cap:sent'), onset: tag(e, 'cap:onset'), expires: tag(e, 'cap:expires'), severity: tag(e, 'cap:severity'), certainty: tag(e, 'cap:certainty'), link },
    });
  }
  return [...out.values()];
}

/** Whether a point is inside an outline (a flat list of latitude, longitude). */
export function inside(lat: number, lon: number, outline: number[]): boolean {
  let within = false;
  const n = outline.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = outline[2 * i];
    const xi = outline[2 * i + 1];
    const yj = outline[2 * j];
    const xj = outline[2 * j + 1];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** The warnings in the feed that cover a place and have not run out. */
export function warningsAt(xml: string, lat: number, lon: number, now = Date.now()): Warning[] {
  return readFeed(xml)
    .filter((x) => !(Date.parse(x.w.expires) <= now) && x.outlines.some((o) => inside(lat, lon, o)))
    .map((x) => x.w)
    .sort((a, b) => Date.parse(a.onset) - Date.parse(b.onset));
}

interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

const json = (body: unknown, status = 200, keep = 0): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...(keep ? { 'Cache-Control': `public, max-age=${keep}` } : {}) } });

/** Answer a request: the feed from the store if it is fresh, or else from MeteoAlarm; then the warnings for the place. */
export async function answer(
  url: URL,
  store: Store | null,
  fetchFn: (url: string, init: { headers: Record<string, string> }) => Promise<Response>,
  later: (p: Promise<unknown>) => void = () => {},
  now = Date.now(),
): Promise<Response> {
  const at = placeOf(url.searchParams);
  if (!at) return json({ error: 'lat and lon, within Britain and Ireland' }, 400);
  let xml = await store
    ?.match(FEED)
    .then((r) => r?.text())
    .catch(() => undefined);
  if (!xml) {
    let res: Response;
    try {
      // (The feed refuses a request that asks for Atom by name; it answers one that will take anything.)
      res = await fetchFn(FEED, { headers: { 'User-Agent': agentFor(url.origin), Accept: '*/*' } });
    } catch {
      return json({ error: 'the warnings could not be reached' }, 502);
    }
    if (!res.ok) return json({ error: 'no warnings feed' }, 502);
    xml = await res.text();
    if (!xml.includes('<feed')) return json({ error: 'no warnings feed' }, 502);
    if (store) later(store.put(FEED, new Response(xml, { headers: { 'Content-Type': 'application/atom+xml', 'Cache-Control': `public, max-age=${KEEP}` } })).catch(() => {}));
  }
  return json({ source: 'Met Office, through MeteoAlarm', warnings: warningsAt(xml, Number(at.lat), Number(at.lon), now) }, 200, 60);
}

interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

export const onRequestGet = (ctx: PagesContext): Promise<Response> => {
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const store: Store | null = edge ? { match: (key) => edge.match(key), put: (key, res) => edge.put(key, res) } : null;
  return answer(new URL(ctx.request.url), store, (u, init) => fetch(u, init), (p) => ctx.waitUntil(p));
};
