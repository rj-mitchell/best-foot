/**
 * Reads the common forms of OpenStreetMap's `opening_hours` syntax, enough to
 * say whether a pub or café will be open when a walker gets there:
 *
 *   24/7
 *   Mo-Fr 11:00-23:00; Sa,Su 10:00-22:30
 *   Mo-Su 12:00-15:00,18:00-23:00; Tu off
 *   Apr-Oct 10:00-17:00; Nov-Mar Sa,Su 10:00-16:00
 *   Fr,Sa 11:00-01:00
 *
 * Anything fancier (sunrise, school holidays, "second Tuesday", free-text
 * notes) is reported as unreadable rather than guessed at.
 */

const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Span {
  /** Minutes after midnight. `to` runs past 1440 when closing after midnight. */
  from: number;
  to: number;
}

export interface HoursRule {
  /** Which months apply (index 0 = January); null = all. */
  months: boolean[] | null;
  /** Which weekdays apply (index 0 = Monday); null = all. */
  days: boolean[] | null;
  spans: Span[];
  off: boolean;
}

function range(list: string[], from: string, to: string | undefined): number[] | null {
  const a = list.indexOf(from);
  const b = to === undefined ? a : list.indexOf(to);
  if (a < 0 || b < 0) return null;
  const out = [a];
  for (let i = a; i !== b; ) {
    i = (i + 1) % list.length;
    out.push(i);
  }
  return out;
}

/** Consume a comma list of names or name ranges from `list` at the start of `s`. */
function takeSelector(s: string, list: string[], extra: string[] = []): { set: boolean[] | null; rest: string; only: boolean } | null {
  const word = `(?:${[...list, ...extra].join('|')})`;
  const m = new RegExp(`^(${word}(?:\\s*-\\s*${word})?(?:\\s*,\\s*${word}(?:\\s*-\\s*${word})?)*)(?![a-z])\\s*:?\\s*`).exec(s);
  if (!m) return { set: null, rest: s, only: false };
  const set = new Array<boolean>(list.length).fill(false);
  let any = false;
  for (const part of m[1].split(',')) {
    const [from, to] = part.split('-').map((x) => x.trim());
    if (extra.includes(from)) continue;
    const idx = range(list, from, to);
    if (!idx) return null;
    for (const i of idx) set[i] = true;
    any = true;
  }
  // Only "extra" names (public holidays): the rule applies to days we can't know about.
  return { set: any ? set : null, rest: s.slice(m[0].length), only: !any };
}

function parseRule(text: string): HoursRule | 'skip' | null {
  let s = text.trim();
  if (!s) return 'skip';
  const months = takeSelector(s, MONTHS);
  if (!months) return null;
  s = months.rest;
  const days = takeSelector(s, DAYS, ['ph']);
  if (!days) return null;
  if (days.only) return 'skip';
  s = days.rest.trim();
  if (s === 'off' || s === 'closed') return { months: months.set, days: days.set, spans: [], off: true };
  if (s === '' || s === 'open') {
    if (!months.set && !days.set) return null;
    return { months: months.set, days: days.set, spans: [{ from: 0, to: 1440 }], off: false };
  }
  const spans: Span[] = [];
  for (const part of s.split(',')) {
    const m = /^(\d{1,2})[:.](\d{2})\s*(?:-\s*(\d{1,2})[:.](\d{2}))?\s*(\+)?$/.exec(part.trim());
    if (!m) return null;
    const from = Number(m[1]) * 60 + Number(m[2]);
    // "18:00+" means open-ended: assume until midnight.
    let to = m[3] === undefined ? 1440 : Number(m[3]) * 60 + Number(m[4]);
    if (m[3] === undefined && !m[5]) return null;
    if (from > 1440 || to > 1440 + 720) return null;
    if (to <= from) to += 1440;
    spans.push({ from, to });
  }
  return { months: months.set, days: days.set, spans, off: false };
}

/** Parse an `opening_hours` value; null if it uses syntax this reader doesn't understand. */
export function parseHours(text: string): HoursRule[] | null {
  const s = text.trim().toLowerCase().replace(/[–—]/g, '-');
  if (!s) return null;
  if (s === '24/7') return [{ months: null, days: null, spans: [{ from: 0, to: 1440 }], off: false }];
  if (/["\[|]|week|sunrise|sunset|dawn|dusk|easter|\bsh\b|\d{4}/.test(s)) return null;
  const rules: HoursRule[] = [];
  for (const chunk of s.split(';')) {
    // "Mo-Fr 09:00-17:00, Sa 10:00-14:00": a comma after a time and before a day starts a new rule.
    for (const part of chunk.split(/(?<=\d|off|closed)\s*,\s*(?=[a-z])/)) {
      const r = parseRule(part);
      if (r === null) return null;
      if (r !== 'skip') rules.push(r);
    }
  }
  return rules.length ? rules : null;
}

const same = (a: boolean[] | null, b: boolean[] | null) => (a === b ? true : !a || !b ? false : a.every((x, i) => x === b[i]));

function spansOn(rules: HoursRule[], month: number, dow: number): Span[] {
  const matching = rules.filter((r) => (!r.months || r.months[month]) && (!r.days || r.days[dow]));
  const last = matching[matching.length - 1];
  if (!last || last.off) return [];
  // "12:00-14:30; 18:00-23:00" is meant as both, so rules for the very same days add up.
  return matching.filter((r) => !r.off && same(r.days, last.days) && same(r.months, last.months)).flatMap((r) => r.spans);
}

const ukParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Weekday (0 = Monday), month (0 = January) and minutes after midnight, in UK time. */
export function ukLocal(at: Date): { dow: number; month: number; minutes: number } {
  const parts = ukParts.formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return {
    dow: DAY_NAMES.indexOf(get('weekday')),
    month: Number(get('month')) - 1,
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  };
}

export interface OpenInfo {
  open: boolean;
  /** When open: closing time, e.g. "23:00"; absent if open round the clock. */
  until?: string;
  /** When closed: next opening, e.g. "17:00" (same day) or "Tue 12:00"; absent if not within a week. */
  opens?: string;
}

const clock = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Whether a place with these hours is open at `when`; null if the hours are missing or unreadable. */
export function openAt(hours: string | undefined, when: Date): OpenInfo | null {
  if (!hours) return null;
  const rules = parseHours(hours);
  if (!rules) return null;
  const now = ukLocal(when);
  const day = (offset: number) => (offset === 0 ? now : ukLocal(new Date(when.getTime() + offset * 86400000)));
  const today = spansOn(rules, now.month, now.dow);
  const y = day(-1);
  // Still open from last night?
  for (const sp of spansOn(rules, y.month, y.dow)) {
    if (sp.to > 1440 && now.minutes < sp.to - 1440) return { open: true, until: clock(sp.to) };
  }
  for (const sp of today) {
    if (now.minutes >= sp.from && now.minutes < sp.to) {
      const allDay = sp.from === 0 && sp.to === 1440;
      return allDay ? { open: true } : { open: true, until: clock(sp.to) };
    }
  }
  const later = today.filter((sp) => sp.from > now.minutes).sort((a, b) => a.from - b.from)[0];
  if (later) return { open: false, opens: clock(later.from) };
  for (let d = 1; d <= 7; d++) {
    const t = day(d);
    const first = spansOn(rules, t.month, t.dow).sort((a, b) => a.from - b.from)[0];
    if (first) return { open: false, opens: `${DAY_NAMES[t.dow]} ${clock(first.from)}` };
  }
  return { open: false };
}

/** "12:00" as a walker would say it: "noon", "midnight", "5.30pm". */
const spoken = (min: number): string => {
  const m = ((min % 1440) + 1440) % 1440;
  if (m === 0) return 'midnight';
  if (m === 720) return 'noon';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `.${String(mm).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
};

/**
 * The week's hours in words, for the month of `when`: runs of days that keep the same hours are
 * put together ("Mon to Thu: noon to 11pm"). Null if the hours are missing or unreadable.
 * `seasonal` says they change with the time of year, so these are this month's.
 */
export function weekOf(hours: string | undefined, when: Date): { lines: { days: string; times: string }[]; seasonal: boolean } | null {
  if (!hours) return null;
  const rules = parseHours(hours);
  if (!rules) return null;
  const { month } = ukLocal(when);
  const times = DAY_NAMES.map((_, dow) => {
    const spans = spansOn(rules, month, dow).sort((a, b) => a.from - b.from);
    if (!spans.length) return 'closed';
    return spans.map((sp) => (sp.from === 0 && sp.to === 1440 ? 'all day' : `${spoken(sp.from)} to ${spoken(sp.to)}`)).join(', ');
  });
  const lines: { days: string; times: string }[] = [];
  for (let d = 0; d < 7; ) {
    let e = d;
    while (e < 6 && times[e + 1] === times[d]) e++;
    lines.push({ days: d === 0 && e === 6 ? 'Every day' : e === d ? DAY_NAMES[d] : e === d + 1 ? `${DAY_NAMES[d]}, ${DAY_NAMES[e]}` : `${DAY_NAMES[d]} to ${DAY_NAMES[e]}`, times: times[d] });
    d = e + 1;
  }
  return { lines, seasonal: rules.some((r) => r.months) };
}
