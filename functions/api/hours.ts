/**
 * A place's opening hours, as its own website gives them: a Cloudflare Pages
 * Function at /api/hours.
 *
 * Many pubs and cafés have no hours on OpenStreetMap but publish them on
 * their own page in the form search engines read (schema.org, as JSON-LD).
 * Given the address the map holds for a place, this fetches that one page,
 * takes the hours from it if they are there, and hands them back in the
 * map's own notation. The page is asked for once a week at most, whatever it
 * said; a site whose robots.txt asks robots to keep out is left alone; and
 * nothing of the page but its hours is passed on.
 */

const KEEP = 7 * 24 * 3600;
const MOST = 1_500_000;
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY: Record<string, string> = { monday: 'Mo', tuesday: 'Tu', wednesday: 'We', thursday: 'Th', friday: 'Fr', saturday: 'Sa', sunday: 'Su' };
/** Sites that are about a place but not the place's own, whose listings are theirs to publish. */
const NOT_ITS_OWN = /(^|\.)(whatpub\.com|facebook\.com|instagram\.com|tripadvisor\.[a-z.]+|google\.[a-z.]+|yelp\.[a-z.]+|x\.com|twitter\.com|untappd\.com)$/;

/** The page to read, or null if it is not one to ask: a plain web address of the place's own. */
export function pageOf(q: URLSearchParams): URL | null {
  const raw = q.get('u') ?? '';
  if (!raw || raw.length > 200) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || (u.port && u.port !== '443' && u.port !== '80')) return null;
  const host = u.hostname.toLowerCase();
  // A name, not a number, and not a machine on somebody's own network.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || /\.(local|internal|lan|home|localhost)$/.test(host)) return null;
  if (NOT_ITS_OWN.test(host)) return null;
  u.hash = '';
  return u;
}

const clock = (t: unknown): string | null => {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(t ?? '').trim());
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
};

/** Hours from one schema.org thing, in OpenStreetMap's notation ("Mo 12:00-23:00; Tu ..."), or null. */
function hoursOf(thing: Record<string, unknown>): string | null {
  const by = new Map<string, string[]>();
  const add = (day: string, from: string, to: string) => {
    const spans = by.get(day) ?? [];
    if (!spans.includes(`${from}-${to}`)) spans.push(`${from}-${to}`);
    by.set(day, spans);
  };
  const spec = thing.openingHoursSpecification;
  for (const s of Array.isArray(spec) ? spec : spec ? [spec] : []) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    // Hours for a stated season or holiday are not the ordinary week's.
    if (o.validFrom || o.validThrough) continue;
    const from = clock(o.opens);
    const to = clock(o.closes);
    // The same time twice can mean shut all day or open all day: it is left out.
    if (!from || !to || from === to) continue;
    for (const d of Array.isArray(o.dayOfWeek) ? o.dayOfWeek : [o.dayOfWeek]) {
      const day = DAY[String(d ?? '').replace(/^https?:\/\/schema\.org\//i, '').toLowerCase()];
      if (day) add(day, from, to);
    }
  }
  if (!by.size) {
    const plain = thing.openingHours;
    for (const line of Array.isArray(plain) ? plain : typeof plain === 'string' ? plain.split(/[;\n]/) : []) {
      const m = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(String(line).trim());
      const from = m && clock(m[2]);
      const to = m && clock(m[3]);
      if (!m || !from || !to || from === to) continue;
      for (const part of m[1].split(',')) {
        const [a, b] = part.split('-').map((x) => DAYS.indexOf(x.trim()));
        if (b === undefined) add(DAYS[a], from, to);
        else for (let i = a; ; i = (i + 1) % 7) {
          add(DAYS[i], from, to);
          if (i === b) break;
        }
      }
    }
  }
  if (!by.size) return null;
  // Days in a row with the same hours are written as one run: "Mo-Th 12:00-22:30".
  const runs: { from: string; to: string; spans: string }[] = [];
  DAYS.forEach((d, i) => {
    const spans = by.get(d)?.sort().join(',');
    if (!spans) return;
    const last = runs[runs.length - 1];
    if (last && last.spans === spans && DAYS[i - 1] === last.to) last.to = d;
    else runs.push({ from: d, to: d, spans });
  });
  const out = runs.map((r) => `${r.from === r.to ? r.from : `${r.from}-${r.to}`} ${r.spans}`).join('; ');
  return out.length <= 160 ? out : null;
}

/** The hours a page states about itself, or null. The fullest statement on the page is taken. */
export function hoursFromPage(html: string): string | null {
  let best: string | null = null;
  const look = (x: unknown, depth: number) => {
    if (!x || typeof x !== 'object' || depth > 6) return;
    if (Array.isArray(x)) return x.forEach((y) => look(y, depth + 1));
    const o = x as Record<string, unknown>;
    if (o.openingHoursSpecification || o.openingHours) {
      const h = hoursOf(o);
      if (h && (!best || h.length > best.length)) best = h;
    }
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'about', 'department', 'containedInPlace']) look(o[k], depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      look(JSON.parse(m[1].trim()), 0);
    } catch {
      /* not JSON: the next */
    }
  }
  return best;
}

/** Whether a site's robots.txt asks robots in general, or this one, to keep off a path. */
export function keptOut(robots: string, path: string): boolean {
  let mine = false;
  let fresh = true;
  const rules: { allow: boolean; at: string }[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^(user-agent|allow|disallow)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      // Several names in a row head one group.
      if (!fresh) mine = false;
      if (m[2] === '*' || /^bestfoot/i.test(m[2])) mine = true;
      fresh = true;
      continue;
    }
    fresh = false;
    if (mine && m[2]) rules.push({ allow: key === 'allow', at: m[2].replace(/\*.*$/, '').replace(/\$$/, '') });
  }
  // The longest rule that fits the path decides.
  const fits = rules.filter((r) => path.startsWith(r.at)).sort((a, b) => b.at.length - a.at.length)[0];
  return !!fits && !fits.allow;
}

interface Store {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

const json = (body: unknown, status = 200, keep = 0): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...(keep ? { 'Cache-Control': `public, max-age=${keep}` } : {}) } });

export async function answer(
  url: URL,
  store: Store | null,
  fetchFn: (url: string, init: { headers: Record<string, string>; redirect?: 'follow' }) => Promise<Response>,
  later: (p: Promise<unknown>) => void = () => {},
): Promise<Response> {
  const page = pageOf(url.searchParams);
  if (!page) return json({ error: 'u: the web address of a place' }, 400);
  const key = `https://hours.invalid/?u=${encodeURIComponent(page.href)}`;
  const kept = await store?.match(key).catch(() => undefined);
  if (kept) return kept;
  // It says who is asking, and where to find out why.
  const headers = { 'User-Agent': `bestfoot-hours/1 (+${url.origin})`, Accept: 'text/html,*/*;q=0.5' };
  const done = (hours: string | null, why?: string) => {
    const res = json({ hours, ...(why ? { why } : {}) }, 200, KEEP);
    if (store) later(store.put(key, res.clone()).catch(() => {}));
    return res;
  };
  try {
    const robots = await fetchFn(`${page.origin}/robots.txt`, { headers });
    if (robots.ok && keptOut((await robots.text()).slice(0, 200_000), page.pathname)) return done(null, 'asked not to');
  } catch {
    /* no robots.txt to be had: carry on */
  }
  let res: Response;
  try {
    res = await fetchFn(page.href, { headers, redirect: 'follow' });
  } catch {
    return json({ hours: null, why: 'not reached' }, 200, 3600);
  }
  if (!res.ok || !/html/i.test(res.headers.get('Content-Type') ?? 'text/html')) return done(null, 'no page');
  const html = (await res.text()).slice(0, MOST);
  return done(hoursFromPage(html));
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
