/**
 * What to tell someone who is walking a route: the next turn, when they have
 * strayed from the line, when they are back, when they have arrived.
 *
 * `Guide` is fed each position fix and answers with what should be said
 * aloud, if anything. It holds no clock and makes no sound itself, so that it
 * can be tested; FollowBar does the speaking and the buzzing.
 */
import type { RouteResult } from '../engine/planner';
import type { Hazard } from '../engine/route';
import type { Turn } from '../engine/turns';
import { bearing, fastDist } from '../engine/geo';
import { compass, fullPhrase, turnPhrase } from '../engine/turns';
import type { Progress } from './follow';
import { fmtShort, type Units } from './format';

/** How far from the line counts as off it, given how good the fix is. */
export const OFF = 40;
/** A turn is announced once from about this far, and again on reaching it. */
const AHEAD = 90;
const HERE = 25;
/** Two turns this close together are given as one instruction. */
const THEN = 45;
/**
 * The same for a runner, who covers the walker's 90 metres in half a minute and the last 25 in
 * the time it takes to say the turn: both warnings come from further back.
 */
const RUN = { ahead: 170, here: 50, then: 80 };
/** While off the route, say so again this often (seconds). */
const NAG = 90;

export interface Next {
  turn: Turn;
  /** Metres to it. */
  dist: number;
  /** "Turn left onto the bridleway". */
  phrase: string;
  /** "then bear right", when another turn follows at once. */
  then?: string;
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The next junction that needs something doing, from `along` metres into the walk. */
export function nextTurn(turns: Turn[] | undefined, along: number, run = false): Next | null {
  if (!turns) return null;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    // A turn just passed is still "the next" for a few metres: position fixes lag.
    if (t.at < along - 8) continue;
    const phrase = turnPhrase(t);
    if (!phrase) continue;
    let then: string | undefined;
    for (let j = i + 1; j < turns.length && turns[j].at - t.at <= (run ? RUN.then : THEN); j++) {
      const p = turnPhrase(turns[j]);
      if (p) {
        then = `then ${lower(p)}`;
        break;
      }
    }
    return { turn: t, dist: Math.max(0, t.at - along), phrase, then };
  }
  return null;
}

export interface Step {
  /** Metres along the walk. */
  at: number;
  text: string;
  /** Something passed, not something to do. */
  passing?: boolean;
}

/** Which way a route sets off, as a compass point: the heading over its first forty metres or so. */
export function setOffHeading(coords: number[] | undefined): string | null {
  if (!coords) return null;
  let gone = 0;
  for (let i = 2; i + 1 < coords.length; i += 2) {
    gone += fastDist(coords[i - 2], coords[i - 1], coords[i], coords[i + 1]);
    if (gone >= 40) return compass(bearing(coords[0], coords[1], coords[i], coords[i + 1]));
  }
  return null;
}

/**
 * The walk as a list of written directions. Each turn is said in full (the kind of junction, any
 * road crossed, what is left and joined, and the compass heading after it), with between them the
 * things that tell a walker they are still right: a stile, a footbridge, a road crossed, a named
 * place passed.
 */
export function writtenDirections(r: RouteResult): Step[] {
  if (!r.turns) return [];
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const steps: Step[] = [];
  const said = r.turns.filter((t) => turnPhrase(t));
  for (let i = 0; i < said.length; i++) {
    // Two turns a few strides apart are one instruction: the heading that matters is the last.
    let text = '';
    const first = said[i];
    while (i + 1 < said.length && said[i + 1].at - said[i].at < 15 && !said[i].back && !said[i + 1].back) text += `${text ? lower(fullPhrase(said[i], false)!) : fullPhrase(said[i], false)}, then immediately `, i++;
    steps.push({ at: first.at, text: text ? text + lower(fullPhrase(said[i])!) : fullPhrase(said[i])! });
  }
  const turnAt = steps.map((s) => s.at);
  for (const m of r.marks ?? []) {
    if (m.at < 15 || m.at > r.length - 15) continue;
    // A stile at the junction itself belongs to the turn made there.
    const i = turnAt.findIndex((at) => Math.abs(at - m.at) <= 12);
    // (And being told to carry on is no use a few strides from being told to turn.)
    if (/^Carry/.test(m.text) && (m.at < 60 || turnAt.some((at) => Math.abs(at - m.at) < 40))) continue;
    if (i >= 0 && /stile|gate/.test(m.text)) {
      steps[i] = { ...steps[i], text: m.at <= turnAt[i] ? `${m.text}, then ${lower(steps[i].text)}` : `${steps[i].text}, then ${lower(m.text)}` };
    } else steps.push({ at: m.at, text: m.text, passing: true });
  }
  for (const h of r.highlights) {
    // Places at the very start and finish are where the walk is, not something passed on it.
    if (h.name && h.at > 60 && h.at < r.length - 60) steps.push({ at: h.at, text: `Pass ${h.name}`, passing: true });
  }
  steps.sort((a, b) => a.at - b.at);
  const first = r.turns[0]?.from;
  const way = setOffHeading(r.coords);
  const closed = Math.hypot(r.start.lat - r.end.lat, r.start.lon - r.end.lon) < 0.0015;
  const what = r.mode === 'run' ? 'run' : 'walk';
  const last = closed ? 'Arrive back where you started' : r.endStop?.name ? `Arrive at ${r.endStop.name}, the end of the ${what}` : `Arrive at the end of the ${what}`;
  return [{ at: 0, text: `Set off${way ? ` ${way}` : ''}${first ? ` along ${first}` : ''}` }, ...steps, { at: r.length, text: last }];
}

/** A time as it is said aloud: "5 minutes 40", "1 hour 2 minutes". */
export function spokenTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mins = `${m} minute${m === 1 ? '' : 's'}`;
  if (h) return `${h} hour${h === 1 ? '' : 's'} ${mins}`;
  return sec ? `${mins} ${sec}` : mins;
}

/** A distance as it is said aloud: "60 metres", "70 yards". */
export function spoken(m: number, units: Units): string {
  if (units === 'mi') {
    const yd = Math.max(10, Math.round((m * 1.0936) / 10) * 10);
    return `${yd} yards`;
  }
  return `${Math.max(10, Math.round(m / 10) * 10)} metres`;
}

/**
 * A stretch to be warned of that someone `along` the route is coming up to or is on: what to show
 * them, for as long as it applies. (What is said aloud, once, is the Guide's business.)
 */
export function hazardNear(hazards: Hazard[] | undefined, along: number, units: Units): string | null {
  const h = hazards?.find((x) => along >= x.from - 200 && along <= x.to);
  if (!h) return null;
  const where = along < h.from ? `in ${fmtShort(Math.max(10, h.from - along), units)}` : `for ${fmtShort(Math.max(10, h.to - along), units)} more`;
  return h.kind === 'tidal' ? `🌊 Covered at high tide ${where}: only with the tide out` : `🚩 Firing range ${where}: only if it is open`;
}

export interface Said {
  text: string;
  /** Worth a buzz as well: leaving the route. */
  alert?: boolean;
}

export class Guide {
  private aheadFor = -1;
  private hereFor = -1;
  private offCount = 0;
  private offSaidAt = -Infinity;
  private wasOff = false;
  private arrived = false;
  /** For a run: when and where the first fix on the route was, and the last whole kilometre or mile passed. */
  private began: { at: number; along: number } | null = null;
  private split: { n: number; at: number; whole: boolean } | null = null;
  private pending: { text: string; at: number } | null = null;
  /** Stretches to be warned of that have been spoken of already. */
  private warned = new Set<number>();

  constructor(
    private readonly turns: Turn[] | undefined,
    private readonly length: number,
    private readonly units: Units,
    /** Running, not walking: turns are called from further back, and each kilometre or mile is called with its time. */
    private readonly run = false,
    /** Where the tide covers the way or a firing range is crossed: said once each, on the way up to it. */
    private readonly hazards: Hazard[] = [],
  ) {}

  /** A stretch to be warned of that is now close ahead (or just begun) and has not been spoken of. */
  private hazardAhead(along: number): string | null {
    const lead = this.run ? 250 : 150;
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (this.warned.has(i) || along < h.from - lead || along > Math.min(h.to, h.from + 60)) continue;
      this.warned.add(i);
      const far = spoken(h.to - h.from, this.units);
      return h.kind === 'tidal'
        ? `Take care. The next ${far} is covered at high tide. Go on only if the tide is out and falling, and you have time to cross.`
        : `Take care. The next ${far} crosses a military firing range. Go on only if it is open: turn back at red flags or red lamps, and keep to the path.`;
    }
    return null;
  }

  /**
   * Note each whole kilometre or mile as it is passed, and word what there is to say of it:
   * "3 kilometres. 17 minutes 20. Last kilometre, 5 minutes 40." Kept until there is a moment to say it.
   */
  private noteSplit(pr: Progress, now: number): void {
    const unit = this.units === 'mi' ? 1609.344 : 1000;
    const n = Math.floor(pr.along / unit);
    if (!this.began) {
      this.began = { at: now, along: pr.along };
      this.split = { n, at: now, whole: pr.along - n * unit < 60 };
      return;
    }
    const last = this.split!;
    if (n <= last.n) return;
    this.split = { n, at: now, whole: true };
    const name = this.units === 'mi' ? 'mile' : 'kilometre';
    const parts = [`${n} ${name}${n === 1 ? '' : 's'}`];
    // The time so far means something only if the run was followed from its start…
    const fromStart = this.began.along < 150;
    if (fromStart) parts.push(spokenTime(now - this.began.at));
    // …and the time for the last one only if the whole of it was seen (and is not the same figure again).
    if (n === last.n + 1 && last.whole && !(fromStart && n === 1)) parts.push(`Last ${name}, ${spokenTime(now - last.at)}`);
    this.pending = { text: `${parts.join('. ')}.`, at: now };
  }

  /**
   * One position fix: `pr` is where it falls on the route, `accuracy` how good
   * the fix claims to be (metres), `now` the time in seconds.
   */
  update(pr: Progress, accuracy: number, now: number): Said | null {
    // A poor fix proves nothing about being off the path.
    const off = pr.off > OFF && pr.off > accuracy * 1.5;
    if (off) {
      this.offCount++;
      // One stray fix is not leaving the route; two in a row is.
      if (this.offCount >= 2 && now - this.offSaidAt >= NAG) {
        this.offSaidAt = now;
        const first = !this.wasOff;
        this.wasOff = true;
        return { text: first ? `You have left the route. It is ${spoken(pr.off, this.units)} away.` : `Still off the route, by ${spoken(pr.off, this.units)}.`, alert: true };
      }
      return null;
    }
    if (pr.off <= OFF) {
      this.offCount = 0;
      if (this.wasOff) {
        this.wasOff = false;
        this.offSaidAt = -Infinity;
        return { text: 'Back on the route.' };
      }
    }
    if (pr.off > OFF) return null;

    if (!this.arrived && this.length - pr.along < 30) {
      this.arrived = true;
      if (this.run && this.began && this.began.along < 150) return { text: `You have arrived, in ${spokenTime(now - this.began.at)}. Well run.` };
      return { text: this.run ? 'You have arrived. Well run.' : 'You have arrived. Well walked.' };
    }

    if (this.run) this.noteSplit(pr, now);
    // A warning matters more than a turn: it is said first, and the turn at the next fix.
    const danger = this.hazardAhead(pr.along);
    if (danger) return { text: danger, alert: true };
    const ahead = this.run ? RUN.ahead : AHEAD;
    const here = this.run ? RUN.here : HERE;
    const next = nextTurn(this.turns, pr.along, this.run);
    const id = next?.turn.at ?? -1;
    if (next && next.dist <= here) {
      if (this.hereFor !== id) {
        this.hereFor = id;
        this.aheadFor = id;
        return { text: next.then ? `${next.phrase}, ${next.then}.` : `${next.phrase}.` };
      }
    } else if (next && next.dist <= ahead && this.aheadFor !== id) {
      this.aheadFor = id;
      return { text: `In ${spoken(next.dist, this.units)}, ${lower(next.phrase)}${next.then ? `, ${next.then}` : ''}.` };
    }
    // A split is said when there is no turn to say, never over the top of one about to be needed, and not once it is stale.
    if (this.pending && !(next && next.dist <= here + 40 && this.hereFor !== id)) {
      const { text, at } = this.pending;
      this.pending = null;
      if (now - at < 45) return { text };
    }
    return null;
  }
}

/** Say something aloud, if the device can. Returns false if it cannot. */
export function speak(text: string): boolean {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    u.rate = 1;
    // A new instruction replaces one still being read out.
    synth.cancel();
    synth.speak(u);
    return true;
  } catch {
    return false;
  }
}

export function buzz(pattern: number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not every device can */
  }
}
