/**
 * Public transport lookups through Transitous (https://transitous.org), a free,
 * community-run journey planner that includes UK bus and rail timetables.
 */
import { fastDist, type LatLon } from './geo';
import type { FetchLike } from './osm';

export const TRANSITOUS = 'https://api.transitous.org/api';

/**
 * How far it is fair to walk between a ride and where the walk starts or ends,
 * in seconds: 25 minutes, getting on for two kilometres. A bus or train need
 * not stop at the very start for a one-way walk to be worth offering: the
 * station across the village will do.
 */
export const WALK_TO_RIDE = 1500;

const QUARTER = 15 * 60000;

export interface Stop extends LatLon {
  id: string;
  name: string;
  modes: string[];
}

export interface ReachableStop extends Stop {
  /** Minutes of travel between this stop and the origin. */
  minutes: number;
  /** Number of vehicles used. */
  rides: number;
}

interface ApiPlace {
  name: string;
  stopId?: string;
  lat: number;
  lon: number;
  modes?: string[];
  departure?: string;
  arrival?: string;
}

interface ApiLeg {
  mode: string;
  from: ApiPlace;
  to: ApiPlace;
  startTime: string;
  endTime: string;
  duration: number;
  routeShortName?: string;
  routeLongName?: string;
  displayName?: string;
  headsign?: string;
  agencyName?: string;
}

interface ApiItinerary {
  startTime: string;
  endTime: string;
  duration: number;
  transfers: number;
  legs: ApiLeg[];
}

async function getJson<T>(fetchFn: FetchLike, path: string, params: Record<string, string | number | boolean>): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetchFn(`${TRANSITOUS}${path}?${q}`, { signal: ctl.signal });
    if (!res.ok) throw new Error(`Transitous ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const ll = (p: LatLon) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

/**
 * Stops from which you can ride back to `origin` (arriving around `time`),
 * or — with `outbound` — stops you can ride out to from it.
 */
export async function reachableStops(
  origin: LatLon,
  time: Date,
  opts: { maxMinutes?: number; outbound?: boolean; fetchFn?: FetchLike } = {},
): Promise<ReachableStop[]> {
  const res = await getJson<{ all: { place: ApiPlace; duration: number; k: number }[] }>(
    opts.fetchFn ?? fetch,
    '/v6/one-to-all',
    {
      one: ll(origin),
      // To the quarter hour: near enough, and the same question asked again a minute later is the same question.
      time: new Date(Math.round(time.getTime() / QUARTER) * QUARTER).toISOString(),
      arriveBy: !opts.outbound,
      maxTravelTime: opts.maxMinutes ?? 75,
      maxTransfers: 1,
      maxMatchingDistance: 400,
      // The walk between the origin and the stop used there: the service allows 15 minutes unless told.
      ...(opts.outbound ? { maxPreTransitTime: WALK_TO_RIDE } : { maxPostTransitTime: WALK_TO_RIDE }),
    },
  );
  return (res.all ?? [])
    .filter((r) => r.place.stopId && r.k >= 1)
    .map((r) => ({
      id: r.place.stopId!,
      name: r.place.name,
      lat: r.place.lat,
      lon: r.place.lon,
      modes: r.place.modes ?? [],
      minutes: r.duration,
      rides: r.k,
    }));
}

export interface Ride {
  mode: string;
  /** Service number, line name or (for trains) the operator, e.g. "555", "Victoria" or "Northern". */
  line: string;
  /** How to name this ride to a passenger, e.g. "Bus 555", "Train (Northern)" or "Victoria line". */
  label: string;
  headsign?: string;
  operator?: string;
  from: string;
  to: string;
  fromPos: LatLon;
  toPos: LatLon;
  depart: string;
  arrive: string;
}

export interface Journey {
  /** ISO times for the whole journey, walking included. */
  depart: string;
  arrive: string;
  /** ISO time the first vehicle leaves. */
  firstRide: string;
  minutes: number;
  rides: Ride[];
  /** Minutes on foot before the first ride and after the last. */
  walkBefore: number;
  walkAfter: number;
}

export interface ServiceSummary {
  /** e.g. "Bus 555" or "Bus X4 then Bus 78". */
  label: string;
  boardAt: string;
  boardPos: LatLon;
  alightAt: string;
  alightPos: LatLon;
  /** Departures on the chosen day, in time order. */
  journeys: Journey[];
  /** Usual gap between departures in minutes, as a low–high range, if there are enough to tell. */
  headway?: { lo: number; hi: number };
  typicalMinutes: number;
  changes: number;
}

export interface TransitInfo {
  /** Distinct services linking the two places, best first. */
  services: ServiceSummary[];
  /** The day the timetable was read for (YYYY-MM-DD, UK time). */
  day: string;
  /** True if the day has so many journeys that the late ones could not all be read. */
  partial?: boolean;
}

const MODE_NAME: Record<string, string> = {
  BUS: 'Bus',
  COACH: 'Coach',
  RAIL: 'Train',
  REGIONAL_RAIL: 'Train',
  REGIONAL_FAST_RAIL: 'Train',
  LONG_DISTANCE: 'Train',
  HIGHSPEED_RAIL: 'Train',
  NIGHT_RAIL: 'Train',
  SUBURBAN: 'Train',
  METRO: 'Metro',
  SUBWAY: 'Underground',
  TRAM: 'Tram',
  FERRY: 'Ferry',
  FUNICULAR: 'Funicular',
  AERIAL_LIFT: 'Cable car',
};

export function modeName(mode: string): string {
  return MODE_NAME[mode] ?? 'Service';
}

/**
 * How much less pleasant than a train each kind of ride is to sit on, as minutes added to its
 * journey: a bus that takes as long as the train, door to door, is the worse way home by this much.
 */
export function discomfort(mode: string): number {
  const kind = modeName(mode);
  if (kind === 'Train' || kind === 'Funicular' || kind === 'Cable car') return 0;
  if (kind === 'Ferry') return 2;
  if (kind === 'Tram' || kind === 'Metro' || kind === 'Underground') return 3;
  if (kind === 'Coach') return 6;
  return 10;
}

/**
 * What a service costs to use, in minutes: the journey door to door, and on top of it the things
 * that make one way home worse than another of the same length. Walking to and from it counts half
 * as much again (so a ride that stops by the start beats one a walk away, other things equal);
 * each change, the wait a thin timetable means, and a bus rather than a train all count too. So a
 * train from a station ten minutes off is preferred to a bus from the door, and one twenty-five
 * minutes off is not.
 */
export function serviceCost(s: ServiceSummary): number {
  const js = s.journeys;
  const onFoot = median(js.map((j) => j.walkBefore + j.walkAfter));
  const gap = s.headway ? (s.headway.lo + s.headway.hi) / 2 : Infinity;
  const waiting = js.length < 2 ? 40 : js.length < 4 ? 20 : Math.min(15, gap / 4);
  const seat = Math.max(0, ...js[0].rides.map((r) => discomfort(r.mode)));
  return s.typicalMinutes + 0.5 * onFoot + 12 * s.changes + waiting + seat;
}

const isRide = (l: ApiLeg) => l.mode !== 'WALK' && l.mode !== 'BIKE' && l.mode !== 'CAR';

/**
 * A passenger-facing name for a ride. UK rail feeds put a per-train code where
 * buses have a service number, so trains are named by operator instead.
 */
export function nameRide(l: Pick<ApiLeg, 'mode' | 'routeShortName' | 'routeLongName' | 'displayName' | 'agencyName'>): {
  line: string;
  label: string;
} {
  const kind = modeName(l.mode);
  const short = (l.routeShortName ?? '').trim();
  if (kind === 'Train') {
    const operator = (l.routeLongName || l.agencyName || '').trim();
    // Named lines (London Overground's "Suffragette", say) read better than the operator.
    if (short && !l.routeLongName && /^[A-Za-z][A-Za-z '&-]{4,}$/.test(short) && short !== l.agencyName) {
      const line = short.replace(/ line$/i, '');
      return { line, label: `${line} line` };
    }
    return { line: operator, label: operator ? `Train (${operator})` : 'Train' };
  }
  const line = short || (l.displayName ?? '').trim() || (l.routeLongName ?? '').trim();
  if (!line) return { line: l.agencyName ?? '', label: kind };
  if ((kind === 'Underground' || kind === 'Metro') && /^[A-Za-z]/.test(line)) {
    const name = line.replace(/ line$/i, '');
    return { line: name, label: `${name} line` };
  }
  return { line, label: `${kind} ${line}` };
}

function toJourney(it: ApiItinerary): Journey | null {
  const rides = it.legs.filter(isRide);
  if (!rides.length) return null;
  const first = it.legs.indexOf(rides[0]);
  const last = it.legs.indexOf(rides[rides.length - 1]);
  const sum = (legs: ApiLeg[]) => Math.round(legs.reduce((s, l) => s + l.duration, 0) / 60);
  return {
    depart: it.startTime,
    arrive: it.endTime,
    firstRide: rides[0].startTime,
    minutes: Math.round(it.duration / 60),
    walkBefore: sum(it.legs.slice(0, first)),
    walkAfter: sum(it.legs.slice(last + 1)),
    rides: rides.map((l) => ({
      mode: l.mode,
      ...nameRide(l),
      headsign: l.headsign,
      operator: l.agencyName,
      from: l.from.name,
      to: l.to.name,
      fromPos: { lat: l.from.lat, lon: l.from.lon },
      toPos: { lat: l.to.lat, lon: l.to.lon },
      depart: l.startTime,
      arrive: l.endTime,
    })),
  };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The middle half of the gaps between departures, rounded to friendly numbers.
 * Nothing if the service is too sparse or irregular for "every X minutes" to mean much.
 */
function headwayRange(gaps: number[]): { lo: number; hi: number } | undefined {
  const s = [...gaps].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  const nice = (m: number) => (m < 20 ? Math.round(m) : m < 90 ? Math.round(m / 5) * 5 : Math.round(m / 15) * 15);
  const lo = nice(at(0.25));
  const hi = nice(at(0.75));
  return lo >= 180 || hi > 3 * lo ? undefined : { lo, hi };
}

/** One name for the rides taken at the same point of a group of journeys. */
function legLabel(rides: Ride[]): string {
  const count = new Map<string, number>();
  for (const r of rides) count.set(r.label, (count.get(r.label) ?? 0) + 1);
  const labels = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
  if (labels.length === 1) return labels[0];
  const kind = modeName(rides[0].mode);
  if (kind === 'Train') return 'Train';
  const either = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(', ')} or others` : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
  if (labels.every((l) => l.startsWith(kind + ' '))) return `${kind} ${either(labels.map((l) => l.slice(kind.length + 1)))}`;
  return either(labels);
}

/**
 * Group a day's journeys into services and work out how often each runs.
 * Direct buses stay separate by number; trains are grouped whatever the operator,
 * and journeys with a change are grouped by where you board, since what matters
 * there is how often *some* connection leaves.
 */
export function summarise(journeys: Journey[]): ServiceSummary[] {
  const groups = new Map<string, Journey[]>();
  for (const j of journeys) {
    const kinds = j.rides.map((r) => modeName(r.mode));
    const what = j.rides.length > 1 ? kinds.join('>') : kinds[0] === 'Train' ? 'Train' : j.rides[0].label;
    const key = `${what}@${j.rides[0].from}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(j);
  }
  const out: ServiceSummary[] = [];
  for (const list of groups.values()) {
    const seen = new Set<string>();
    const js = list
      .filter((j) => (seen.has(j.firstRide) ? false : (seen.add(j.firstRide), true)))
      .sort((a, b) => a.firstRide.localeCompare(b.firstRide));
    const j0 = js[0];
    const gaps: number[] = [];
    for (let i = 1; i < js.length; i++) {
      gaps.push((Date.parse(js[i].firstRide) - Date.parse(js[i - 1].firstRide)) / 60000);
    }
    const lastRide = j0.rides[j0.rides.length - 1];
    out.push({
      label: j0.rides.map((_, i) => legLabel(js.map((j) => j.rides[i]))).join(' then '),
      boardAt: j0.rides[0].from,
      boardPos: j0.rides[0].fromPos,
      alightAt: lastRide.to,
      alightPos: lastRide.toPos,
      journeys: js,
      headway: gaps.length >= 2 ? headwayRange(gaps) : undefined,
      typicalMinutes: Math.round(median(js.map((j) => j.minutes))),
      changes: j0.rides.length - 1,
    });
  }
  // Best first: the quickest and most comfortable way, all told (see serviceCost).
  const cost = new Map(out.map((s) => [s, serviceCost(s)]));
  out.sort((a, b) => cost.get(a)! - cost.get(b)! || b.journeys.length - a.journeys.length);
  return out;
}

/** Midnight-to-midnight window for a calendar day in UK time, as UTC instants. */
export function ukDay(day: string): { start: Date; end: Date } {
  const guess = new Date(`${day}T00:00:00Z`);
  const offsetMin = ukOffsetMinutes(guess);
  const start = new Date(guess.getTime() - offsetMin * 60000);
  return { start, end: new Date(start.getTime() + 24 * 3600 * 1000) };
}

export function ukOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

export function ukDayOf(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(at);
}

/** The next time it is `hour` o'clock in the morning in Britain, after `at`. */
export function nextMorning(at: Date, hour = 9): Date {
  const today = new Date(ukDay(ukDayOf(at)).start.getTime() + hour * 3600000);
  if (today.getTime() > at.getTime()) return today;
  return new Date(ukDay(ukDayOf(new Date(at.getTime() + 24 * 3600000))).start.getTime() + hour * 3600000);
}

/**
 * All public transport journeys from one place to another on a given day
 * (05:00 to the end of service), summarised per service.
 */
export async function dayTimetable(
  origin: LatLon,
  to: LatLon,
  day: string,
  fetchFn: FetchLike = fetch,
): Promise<TransitInfo> {
  const { start } = ukDay(day);
  const t0 = start.getTime() + 5 * 3600 * 1000;
  const end = t0 + 20 * 3600 * 1000;
  const PAGE = 200;
  const itineraries: ApiItinerary[] = [];
  let from = t0;
  let complete = false;
  // Busy city routes have more journeys in a day than one answer holds, so read on from the last one.
  for (let page = 0; page < 4 && !complete; page++) {
    const res = await getJson<{ itineraries: ApiItinerary[] }>(fetchFn, '/v6/plan', {
      fromPlace: ll(origin),
      toPlace: ll(to),
      time: new Date(from).toISOString(),
      searchWindow: Math.round((end - from) / 1000),
      maxTransfers: 1,
      maxPreTransitTime: WALK_TO_RIDE,
      maxPostTransitTime: WALK_TO_RIDE,
      detailedLegs: false,
      numItineraries: 1,
      maxItineraries: PAGE,
      directModes: 'WALK',
      realtimeMode: 'OFF',
    });
    const its = res.itineraries ?? [];
    itineraries.push(...its);
    const latest = Math.max(0, ...its.map((it) => Date.parse(it.startTime)));
    if (its.length < PAGE || latest >= end) complete = true;
    else if (latest <= from) break;
    else from = latest;
  }
  const journeys = itineraries
    .map(toJourney)
    .filter((j): j is Journey => !!j && Date.parse(j.firstRide) >= t0 && Date.parse(j.firstRide) < end);
  return { services: summarise(journeys), day, ...(complete ? {} : { partial: true }) };
}

/** Straight-line walking minutes at a gentle 4.5 km/h with a 30% detour allowance. */
export function crowWalkMinutes(a: LatLon, b: LatLon): number {
  return Math.round(((fastDist(a.lat, a.lon, b.lat, b.lon) * 1.3) / 4500) * 60);
}
