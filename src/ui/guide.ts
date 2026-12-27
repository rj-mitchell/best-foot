/**
 * What to tell someone who is walking a route: the next turn, when they have
 * strayed from the line, when they are back, when they have arrived.
 *
 * `Guide` is fed each position fix and answers with what should be said
 * aloud, if anything. It holds no clock and makes no sound itself, so that it
 * can be tested; FollowBar does the speaking and the buzzing.
 */
import type { RouteResult } from '../engine/planner';
import type { Turn } from '../engine/turns';
import { turnPhrase } from '../engine/turns';
import type { Progress } from './follow';
import type { Units } from './format';

/** How far from the line counts as off it, given how good the fix is. */
export const OFF = 40;
/** A turn is announced once from about this far, and again on reaching it. */
const AHEAD = 90;
const HERE = 25;
/** Two turns this close together are given as one instruction. */
const THEN = 45;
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
export function nextTurn(turns: Turn[] | undefined, along: number): Next | null {
  if (!turns) return null;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    // A turn just passed is still "the next" for a few metres: position fixes lag.
    if (t.at < along - 8) continue;
    const phrase = turnPhrase(t);
    if (!phrase) continue;
    let then: string | undefined;
    for (let j = i + 1; j < turns.length && turns[j].at - t.at <= THEN; j++) {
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

/** The walk as a list of written directions: each turn, with the named places passed between them. */
export function writtenDirections(r: RouteResult): Step[] {
  if (!r.turns) return [];
  const steps: Step[] = [];
  for (const t of r.turns) {
    const text = turnPhrase(t);
    if (text) steps.push({ at: t.at, text });
  }
  for (const h of r.highlights) {
    // Places at the very start and finish are where the walk is, not something passed on it.
    if (h.name && h.at > 60 && h.at < r.length - 60) steps.push({ at: h.at, text: `Pass ${h.name}`, passing: true });
  }
  steps.sort((a, b) => a.at - b.at);
  const first = r.turns[0]?.from;
  const closed = Math.hypot(r.start.lat - r.end.lat, r.start.lon - r.end.lon) < 0.0015;
  return [{ at: 0, text: first ? `Set off along ${first}` : 'Set off' }, ...steps, { at: r.length, text: closed ? 'Arrive back where you started' : 'Arrive at the end of the walk' }];
}

/** A distance as it is said aloud: "60 metres", "70 yards". */
export function spoken(m: number, units: Units): string {
  if (units === 'mi') {
    const yd = Math.max(10, Math.round((m * 1.0936) / 10) * 10);
    return `${yd} yards`;
  }
  return `${Math.max(10, Math.round(m / 10) * 10)} metres`;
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

  constructor(
    private readonly turns: Turn[] | undefined,
    private readonly length: number,
    private readonly units: Units,
  ) {}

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
      return { text: 'You have arrived. Well walked.' };
    }

    const next = nextTurn(this.turns, pr.along);
    if (!next) return null;
    const id = next.turn.at;
    if (next.dist <= HERE) {
      if (this.hereFor === id) return null;
      this.hereFor = id;
      this.aheadFor = id;
      return { text: next.then ? `${next.phrase}, ${next.then}.` : `${next.phrase}.` };
    }
    if (next.dist <= AHEAD && this.aheadFor !== id) {
      this.aheadFor = id;
      return { text: `In ${spoken(next.dist, this.units)}, ${lower(next.phrase)}${next.then ? `, ${next.then}` : ''}.` };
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
