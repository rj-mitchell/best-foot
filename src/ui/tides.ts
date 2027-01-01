/**
 * High and low water for a walk by the sea.
 *
 * The tide at a place is the sum of a few dozen steady rhythms (the moon's
 * twice-daily pull, the sun's, and their slower beats), each with a size and
 * a timing peculiar to that place. Tide gauges have measured those for the
 * harbours round Britain and Ireland, and from them the times of high and low
 * water can be worked out for any day, on the phone, with no service asked.
 *
 * It is the tide at the gauge, not at the walk: along the coast it turns
 * earlier or later, and wind and pressure move it too. So it is said where
 * the gauge is and how far off, and never that a crossing is safe.
 *
 * The constants are TICON-4's, through the Neaps tide database (see
 * scripts/build-tides.mjs); the sums are done by Neaps' tide predictor. Both
 * are fetched only when a walk by the sea is opened.
 */
import type { LatLon } from '../engine/geo';

export interface Gauge {
  name: string;
  lat: number;
  lon: number;
  /** Mean sea level, ordinary high water and high water at springs, in metres above the lowest tide predicted. */
  msl: number;
  mhw: number;
  mhws: number;
  /** For each constituent: amplitude in millimetres, phase in tenths of a degree. */
  amp: number[];
  phase: number[];
}

export interface GaugeFile {
  source: string;
  names: string[];
  stations: Gauge[];
}

/** One turn of the tide: high or low water, when, and how high above the lowest tide predicted there. */
export interface Turn {
  t: number;
  high: boolean;
  level: number;
  /** A high water well above the ordinary: a spring tide, which also goes out further. */
  big?: boolean;
}

export interface Tides {
  gauge: string;
  km: number;
  turns: Turn[];
}

/** No gauge further off than this speaks for a stretch of coast. */
export const GAUGE_REACH_KM = 50;

const kmBetween = (a: LatLon, b: LatLon): number => {
  const r = Math.PI / 180;
  return Math.hypot((b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), (b.lat - a.lat) * r) * 6371;
};

/** The gauge nearest a place, if one is near enough to speak for it. */
export function nearestGauge(gauges: Gauge[], at: LatLon, reachKm = GAUGE_REACH_KM): { gauge: Gauge; km: number } | null {
  let best: { gauge: Gauge; km: number } | null = null;
  for (const gauge of gauges) {
    const km = kmBetween(at, gauge);
    if (km <= reachKm && (!best || km < best.km)) best = { gauge, km };
  }
  return best;
}

type Predictor = (constituents: { name: string; amplitude: number; phase: number }[], options: { offset: number }) => {
  getExtremesPrediction(span: { start: Date; end: Date }): { time: Date; level: number; high: boolean; low: boolean }[];
};

/** The turns of the tide at a gauge between two times. */
export function turnsAt(gauge: Gauge, names: string[], from: number, to: number, predictor: Predictor): Turn[] {
  const constituents = names.map((name, i) => ({ name, amplitude: gauge.amp[i] / 1000, phase: gauge.phase[i] / 10 })).filter((c) => c.amplitude > 0);
  const big = gauge.mhw + 0.5 * (gauge.mhws - gauge.mhw);
  return predictor(constituents, { offset: gauge.msl })
    .getExtremesPrediction({ start: new Date(from), end: new Date(to) })
    .map((e) => ({ t: e.time.getTime(), high: e.high, level: e.level, ...(e.high && e.level >= big ? { big: true } : {}) }));
}

let loaded: Promise<{ file: GaugeFile; predictor: Predictor }> | null = null;
const load = () =>
  (loaded ??= Promise.all([import('./tides.json'), import('@neaps/tide-predictor')]).then(([file, lib]) => ({
    file: (file.default ?? file) as GaugeFile,
    predictor: lib.createTidePredictor as unknown as Predictor,
  }))).catch((e) => {
    loaded = null;
    throw e;
  });

/**
 * The tide for an outing by the sea: from the turn before setting out to the turn after getting back,
 * at the nearest gauge. Null where no gauge is near enough.
 */
export async function tidesFor(at: LatLon, startMs: number, minutes: number): Promise<Tides | null> {
  const { file, predictor } = await load();
  const near = nearestGauge(file.stations, at);
  if (!near) return null;
  const endMs = startMs + minutes * 60000;
  const all = turnsAt(near.gauge, file.names, startMs - 8 * 3600000, endMs + 8 * 3600000, predictor);
  const first = Math.max(0, all.findIndex((x) => x.t > startMs) - 1);
  const after = all.findIndex((x) => x.t >= endMs);
  return { gauge: near.gauge.name, km: near.km, turns: all.slice(first, after < 0 ? all.length : after + 1) };
}

/** Whether a walk goes by the sea enough for the tide to matter to it. */
export function bySea(r: { tidal?: number; scenic?: { coast: number } }): boolean {
  return !!r.tidal || (r.scenic?.coast ?? 0) >= 400;
}

/** What the tide is doing while the walk is out, in a sentence. */
export function tideLine(turns: Turn[], startMs: number, endMs: number, clock: (ms: number) => string): string {
  const during = turns.filter((x) => x.t >= startMs && x.t <= endMs);
  const before = [...turns].reverse().find((x) => x.t < startMs);
  if (!during.length) {
    if (!before) return '';
    return before.high ? 'The tide is going out the whole time you are out.' : 'The tide is coming in the whole time you are out.';
  }
  const said = during.slice(0, 3).map((x) => `${x.high ? 'high' : 'low'} water about ${clock(x.t)}`);
  const list = said.length === 1 ? said[0] : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
  return `While you are out: ${list}.`;
}

/**
 * How a stretch the sea covers stands with the tide when the walk would reach it: within three hours
 * of high water it is likely under, or soon will be. It never says a crossing is clear.
 */
export function crossingNote(turns: Turn[], reachMs: number, leaveMs: number, clock: (ms: number) => string): { grave: boolean; text: string } | null {
  const highs = turns.filter((x) => x.high);
  if (!highs.length) return null;
  const mid = (reachMs + leaveMs) / 2;
  const high = highs.reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a));
  const gap = Math.min(Math.abs(high.t - reachMs), Math.abs(high.t - leaveMs), high.t > reachMs && high.t < leaveMs ? 0 : Infinity);
  const when = `You would reach the ground the sea covers about ${clock(reachMs)}`;
  if (gap <= 3 * 3600000) {
    return { grave: true, text: `${when}, and high water is about ${clock(high.t)}${high.big ? ', a big tide' : ''}: by this reckoning it will be under water or soon to be. Go at another time.` };
  }
  const rising = high.t > mid;
  return {
    grave: false,
    text: `${when}; high water is about ${clock(high.t)}, so by this reckoning the tide is ${rising ? 'low but coming back in' : 'on its way out'} then. That is a guide to when to look, not a safe time: go by the tide table for the place itself and any crossing times posted there.`,
  };
}
