/**
 * The forecast, fetched once and handed to everyone who asks for the same
 * square: a Cloudflare Pages Function at /api/weather.
 *
 * MET Norway asks that a site with real traffic does not let every visitor's
 * browser call its service, but keeps answers and reuses them until they
 * expire. This does that. It also means the weather service sees this site
 * asking about a place, not the person who is there.
 *
 * It answers one kind of question only (a forecast for a place, to two
 * decimals of a degree), so it is of no use as a way through to anything else.
 */

/** The service asks who is calling: the site this runs on, which is where a contact is to be found. */
export function agentFor(origin: string): string {
  return `bestfoot-weather/1 ${origin}`;
}

/** The place asked about, to two decimals of a degree, or null if it is not one this app covers. */
export function placeOf(q: URLSearchParams): { lat: string; lon: string } | null {
  const lat = Number(q.get('lat'));
  const lon = Number(q.get('lon'));
  if (!q.get('lat') || !q.get('lon') || !isFinite(lat) || !isFinite(lon)) return null;
  // Britain and Ireland, with room to spare: nobody needs this for anywhere else.
  if (lat < 49 || lat > 61.5 || lon < -11.5 || lon > 2.5) return null;
  return { lat: lat.toFixed(2), lon: lon.toFixed(2) };
}

/** The forecast address for what was asked, or null if it is not a place this app covers. */
export function upstreamFor(q: URLSearchParams): string | null {
  const at = placeOf(q);
  if (!at) return null;
  const alt = q.get('alt');
  const height = alt == null || alt === '' ? null : Number(alt);
  if (height != null && (!isFinite(height) || height < 0 || height > 1400)) return null;
  // Square kilometres and fifty-metre steps of height: the same question from the same hillside is one question.
  const where = `lat=${at.lat}&lon=${at.lon}${height == null ? '' : `&altitude=${Math.round(height / 50) * 50}`}`;
  return `https://api.met.no/weatherapi/locationforecast/2.0/complete?${where}`;
}

/** How long an answer may be kept, in seconds: until the service says it goes stale, within reason. */
export function keepFor(expires: string | null, now: number): number {
  const until = expires ? Date.parse(expires) : NaN;
  const secs = isFinite(until) ? Math.round((until - now) / 1000) : 600;
  return Math.max(300, Math.min(3600, secs));
}

interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

/** Answer a request: from the store if it holds a fresh answer, or else from the service, keeping what it says. */
export async function answer(
  url: URL,
  store: Store | null,
  fetchFn: (url: string, init: { headers: Record<string, string> }) => Promise<Response>,
  later: (p: Promise<unknown>) => void = () => {},
  now = Date.now(),
  /** Another question for another service (functions/api/gusts.ts): its address, and what a real answer has in it. */
  other?: { to: (q: URLSearchParams) => string | null; has: string },
): Promise<Response> {
  const upstream = (other?.to ?? upstreamFor)(url.searchParams);
  if (!upstream) return new Response('{"error":"lat and lon, within Britain and Ireland"}', { status: 400, headers: { 'Content-Type': 'application/json' } });
  const kept = await store?.match(upstream).catch(() => undefined);
  if (kept) return kept;
  let res: Response;
  try {
    res = await fetchFn(upstream, { headers: { 'User-Agent': agentFor(url.origin), Accept: 'application/json' } });
  } catch {
    return new Response('{"error":"the forecast could not be reached"}', { status: 502, headers: { 'Content-Type': 'application/json' } });
  }
  if (!res.ok) return new Response('{"error":"no forecast"}', { status: res.status === 429 ? 503 : 502, headers: { 'Content-Type': 'application/json' } });
  const body = await res.text();
  // A refusal dressed as an answer is not kept, or passed on as one.
  if (other && !body.includes(other.has)) return new Response('{"error":"no forecast"}', { status: 502, headers: { 'Content-Type': 'application/json' } });
  const out = () =>
    new Response(body, {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${keepFor(res.headers.get('Expires'), now)}`,
      },
    });
  if (store) later(store.put(upstream, out()).catch(() => {}));
  return out();
}

interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

export const onRequestGet = (ctx: PagesContext): Promise<Response> => {
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const store: Store | null = edge
    ? { match: (key) => edge.match(key), put: (key, res) => edge.put(key, res) }
    : null;
  return answer(new URL(ctx.request.url), store, (u, init) => fetch(u, init), (p) => ctx.waitUntil(p));
};
