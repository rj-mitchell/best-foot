/** Display formatting for distances, times and timetables. */
import type { Grade } from '../engine/elevation';

export type Units = 'km' | 'mi';

export function fmtDist(m: number, units: Units, digits?: number): string {
  if (units === 'mi') {
    const mi = m / 1609.344;
    return `${mi.toFixed(digits ?? (mi < 10 ? 1 : 0))} mi`;
  }
  const km = m / 1000;
  return `${km.toFixed(digits ?? (km < 10 ? 1 : 0))} km`;
}

export function fmtShort(m: number, units: Units): string {
  if (units === 'mi') {
    const yd = m / 0.9144;
    return yd < 400 ? `${Math.round(yd / 10) * 10} yd` : fmtDist(m, units);
  }
  return m < 950 ? `${Math.round(m / 10) * 10} m` : fmtDist(m, units);
}

export function fmtClimb(m: number, units: Units): string {
  return units === 'mi' ? `${Math.round((m * 3.28084) / 10) * 10} ft` : `${Math.round(m / 5) * 5} m`;
}

/** How high a summit stands: to the metre or the foot, since that is how those who climb them know them. */
export function fmtHeight(m: number, units: Units): string {
  return units === 'mi' ? `${Math.round(m * 3.28084).toLocaleString('en-GB')} ft` : `${Math.round(m)} m`;
}

/** How long, to the nearest five minutes; or to the minute with `exact`, as a runner wants it. */
export function fmtDuration(minutes: number, exact = false): string {
  const total = exact ? Math.max(1, Math.round(minutes)) : Math.max(5, Math.round(minutes / 5) * 5);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false });

/** Clock time in UK time, e.g. "14:05". */
export function fmtClock(iso: string | Date): string {
  return hm.format(typeof iso === 'string' ? new Date(iso) : iso);
}

/** When, as a walker would say it: "Now", "Today 14:05", "Tomorrow 09:00", "Sat 2 Jan 09:00" (device time). */
export function fmtWhen(iso: string | Date, now = new Date()): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Math.abs(d.getTime() - now.getTime()) < 10 * 60000) return 'Now';
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  return `${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(d)} ${time}`;
}

export function fmtDay(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/** "every 30 min", "every 30–60 min", "about hourly". */
export function fmtHeadway(h: { lo: number; hi: number }): string {
  const one = (m: number) => (m === 60 ? 'hour' : m === 120 ? '2 hours' : `${m} min`);
  if (h.lo === h.hi || h.hi - h.lo <= 5) return `every ${one(h.hi)}`;
  if (h.hi >= 180) return `every ${one(h.lo)} or less often`;
  return `every ${h.lo}–${h.hi} min`;
}

/** Value for a datetime-local input, in the device's local time. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A pace as runners say it: "5:30 /km", "8:51 /mi". */
export function fmtPace(secPerKm: number, units: Units): string {
  const sec = Math.round(units === 'mi' ? secPerKm * 1.609344 : secPerKm);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} /${units === 'mi' ? 'mi' : 'km'}`;
}

/** The same four grades, as they read for a run (see gradeOf). */
/** "walks", "runs" or "walks and runs": what a list holds, from what each thing in it is. */
export function kinds(modes: (string | undefined)[]): string {
  const runs = modes.filter((m) => m === 'run').length;
  return runs === 0 ? 'walks' : runs === modes.length ? 'runs' : 'walks and runs';
}

export const GRADE_LABEL_RUN: Record<Grade, string> = {
  easy: 'Flat',
  moderate: 'Undulating',
  challenging: 'Hilly',
  strenuous: 'Mountainous',
};

export const GRADE_LABEL: Record<Grade, string> = {
  easy: 'Easy',
  moderate: 'Moderate',
  challenging: 'Challenging',
  strenuous: 'Strenuous',
};
