/**
 * Official warnings for where a walk is: the Met Office's weather warnings and
 * the Environment Agency's flood warnings. They are shown as issued, with when
 * they were issued and a link to the source, and not at all if they cannot be
 * had: a walk with none showing has not been declared safe.
 */
import type { LatLon } from '../engine/geo';

export interface WeatherWarning {
  event: string;
  area: string;
  sent: string;
  onset: string;
  expires: string;
  link: string;
}

export interface FloodWarning {
  /** 1 severe flood warning, 2 flood warning, 3 flood alert. */
  level: number;
  /** "Flood alert", as issued. */
  severity: string;
  /** The area it is for, and the river or sea. */
  area: string;
  water: string;
  /** The opening of the Agency's message. */
  message: string;
  changed: string;
  url: string;
}

const FRESH = 4 * 60000;
const kept = new Map<string, { at: number; got: Promise<unknown> }>();
function once<T>(key: string, now: number, ask: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && now - hit.at < FRESH) return hit.got as Promise<T>;
  const got = ask();
  kept.set(key, { at: now, got });
  got.catch(() => kept.delete(key));
  return got;
}

/** The Met Office's warnings that cover a place. Through this site only (functions/api/warnings.ts). Throws if they cannot be had. */
export function weatherWarnings(at: LatLon, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<WeatherWarning[]> {
  const where = `lat=${at.lat.toFixed(2)}&lon=${at.lon.toFixed(2)}`;
  return once(`w:${where}`, now, async () => {
    const res = await fetchFn(`/api/warnings?${where}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = (await res.json())?.warnings;
    if (!Array.isArray(got)) throw new Error('No warnings');
    return got.filter((w: any) => w && typeof w.event === 'string' && typeof w.onset === 'string' && typeof w.expires === 'string') as WeatherWarning[];
  });
}

/** The warnings that bear on a walk setting off at `depart` (ms) and taking `minutes`. */
export function duringWalk(all: WeatherWarning[], depart: number, minutes: number): WeatherWarning[] {
  const finish = depart + minutes * 60000;
  return all.filter((w) => !(Date.parse(w.onset) >= finish) && !(Date.parse(w.expires) <= depart));
}

/** The Environment Agency's reply: the warnings in force, the gravest first. */
export function readFloods(json: any): FloodWarning[] {
  const out: FloodWarning[] = [];
  for (const x of Array.isArray(json?.items) ? json.items : []) {
    const level = Number(x?.severityLevel);
    if (!(level >= 1 && level <= 3) || typeof x.floodAreaID !== 'string') continue;
    // The Agency's message opens with what is expected, and goes on to advice and when it will next be updated.
    const lines = String(x.message ?? '')
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    let message = '';
    for (const l of lines.slice(0, 2)) if ((message + ' ' + l).length <= 330) message = `${message} ${l}`.trim();
    out.push({
      level,
      severity: String(x.severity ?? 'Flood warning'),
      area: String(x.description ?? x.floodArea?.riverOrSea ?? 'this area'),
      water: String(x.floodArea?.riverOrSea ?? ''),
      message,
      changed: String(x.timeMessageChanged ?? x.timeRaised ?? ''),
      url: `https://check-for-flooding.service.gov.uk/target-area/${encodeURIComponent(x.floodAreaID)}`,
    });
  }
  return out.sort((a, b) => a.level - b.level).slice(0, 3);
}

/** Flood warnings in force within `km` of a place (England only). Through this site, or straight from the Agency. Throws if they cannot be had. */
export function floods(at: LatLon, km: number, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<FloodWarning[]> {
  const lat = at.lat.toFixed(2);
  const lon = at.lon.toFixed(2);
  const r = Math.max(1, Math.min(10, Math.round(km)));
  return once(`f:${lat},${lon},${r}`, now, async () => {
    const read = async (url: string) => {
      const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json?.items)) throw new Error('No answer');
      return readFloods(json);
    };
    return read(`/api/floods?lat=${lat}&lon=${lon}&r=${r}`).catch(() => read(`https://environment.data.gov.uk/flood-monitoring/id/floods?lat=${lat}&long=${lon}&dist=${r}&min-severity=3`));
  });
}

/** The middle of a walk and how far it reaches from there, in kilometres: where to ask about, and how widely. */
export function reachOf(coords: number[]): { at: LatLon; km: number } {
  let s = 90, n = -90, w = 180, e = -180;
  for (let i = 0; i + 1 < coords.length; i += 2) {
    s = Math.min(s, coords[i]);
    n = Math.max(n, coords[i]);
    w = Math.min(w, coords[i + 1]);
    e = Math.max(e, coords[i + 1]);
  }
  const lat = (s + n) / 2;
  const km = Math.hypot((n - s) * 111.2, (e - w) * 111.2 * Math.cos((lat * Math.PI) / 180)) / 2;
  return { at: { lat, lon: (w + e) / 2 }, km: km + 0.5 };
}

const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false });
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayName = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' });

/** "16:00 today", "11:00 tomorrow", "09:00 on Sun 3 Jan": a time as issued, in UK time. Empty if it cannot be read. */
export function atTime(iso: string, now = Date.now()): string {
  // The Agency's times come without a zone and are UK time; the rest say theirs.
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (isNaN(t)) return '';
  const zoned = /[zZ]|[+-]\d\d:?\d\d$/.test(iso);
  const clock = zoned ? hm.format(t) : iso.slice(11, 16);
  const day = (ms: number) => Date.parse(`${ymd.format(ms)}T00:00:00Z`);
  const days = Math.round(((zoned ? day(t) : Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) - day(now)) / 86400000);
  return days === 0 ? `${clock} today` : days === 1 ? `${clock} tomorrow` : days === -1 ? `${clock} yesterday` : `${clock} on ${dayName.format(zoned ? t : Date.parse(`${iso.slice(0, 10)}T12:00:00Z`))}`;
}
