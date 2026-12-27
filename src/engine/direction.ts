/**
 * Which way round to walk a circuit.
 *
 * A circular walk is the same ground either way, and nearly the same score,
 * but not the same day out. Four things are weighed here, each from the
 * heights and the map already in hand:
 *
 *  - steep ground is better climbed than descended (knees, and footing);
 *  - rough, scrambly ground much more so;
 *  - the place the walk is for is better in the second half than in the
 *    first ten minutes;
 *  - road walking is better got out of the way at the start.
 *
 * The planner adds a fifth: where the pub or café falls.
 */
import type { Graph } from './graph';
import { fameOf, goalOf, type Candidate } from './suggest';

/** Slopes from this gradient up are what the first rule is about: 15 m up in 100 m along. */
const STEEP = 0.15;

export type Reason = 'steep' | 'rough' | 'goal' | 'roads' | 'stop';

/**
 * How much better each consideration makes the walk as it stands than the
 * other way round, in the units of a walk's score: positive to keep it,
 * negative to turn it round. Reversing the walk reverses every sign.
 */
export function directionLean(g: Graph, c: Candidate): Record<Exclude<Reason, 'stop'>, number> {
  const L = c.stats.length || 1;
  const prof = c.profile;
  const clamp = (x: number) => Math.max(-1, Math.min(1, x));

  let steep = 0;
  let rough = 0;
  if (prof && prof.dist.length > 1) {
    let up = 0;
    let down = 0;
    for (let i = 1; i < prof.dist.length; i++) {
      const along = prof.dist[i] - prof.dist[i - 1];
      const rise = prof.ele[i] - prof.ele[i - 1];
      if (along <= 0) continue;
      if (rise / along >= STEEP) up += rise;
      else if (rise / along <= -STEEP) down -= rise;
    }
    // A few steep metres either way decide nothing.
    steep = 0.1 * clamp((up - down) / Math.max(60, up + down)) * Math.min(1, (up + down) / 150);

    // Rough ground, edge by edge: was it going up or coming down?
    const total = prof.dist[prof.dist.length - 1];
    const scale = total / L;
    let k = 0;
    const heightAt = (d: number) => {
      const x = d * scale;
      while (k + 1 < prof.dist.length && prof.dist[k + 1] < x) k++;
      const a = prof.dist[k];
      const b = prof.dist[Math.min(k + 1, prof.dist.length - 1)];
      const t = b > a ? Math.max(0, Math.min(1, (x - a) / (b - a))) : 0;
      return prof.ele[k] + (prof.ele[Math.min(k + 1, prof.ele.length - 1)] - prof.ele[k]) * t;
    };
    let at = 0;
    let climbed = 0;
    let descended = 0;
    for (const ei of c.walk.edges) {
      const e = g.edges[ei];
      if (g.ways[e.way].demanding) {
        const rise = heightAt(at + e.len) - heightAt(at);
        if (rise > 2) climbed += e.len;
        else if (rise < -2) descended += e.len;
      }
      at += e.len;
    }
    rough = 0.15 * clamp((climbed - descended) / Math.max(1, climbed + descended)) * Math.min(1, (climbed + descended) / 300);
  }

  let goal = 0;
  const best = goalOf(c.highlights, L, false);
  if (best) {
    const worth = Math.max(0, Math.min(1, (fameOf(best) - 0.6) / 0.8));
    goal = 0.05 * worth * clamp((best.at / L - 0.5) / 0.3);
  }

  // Where the road walking falls: its centre of gravity along the walk.
  let at = 0;
  let road = 0;
  let moment = 0;
  for (const ei of c.walk.edges) {
    const e = g.edges[ei];
    const kind = g.ways[e.way].kind;
    const w = kind === 'road' ? 1 : kind === 'lane' ? 0.5 : 0;
    if (w) {
      road += w * e.len;
      moment += w * e.len * (at + e.len / 2);
    }
    at += e.len;
  }
  const roads = road > 0 ? 0.05 * clamp((0.5 - moment / road / L) / 0.25) * Math.min(1, road / L / 0.15) : 0;

  return { steep, rough, goal, roads };
}

function flip(pairs: number[]): number[] {
  const out: number[] = new Array(pairs.length);
  for (let i = 0, j = pairs.length - 2; j >= 0; i += 2, j -= 2) {
    out[i] = pairs[j];
    out[i + 1] = pairs[j + 1];
  }
  return out;
}

/** Turn a walk round where it stands: the same ground, the other way. */
export function turnRound(c: Candidate): void {
  const L = c.stats.length;
  c.walk = { vertices: [...c.walk.vertices].reverse(), edges: [...c.walk.edges].reverse() };
  c.coords = flip(c.coords);
  c.highlights = c.highlights.map((h) => ({ ...h, at: L - h.at })).reverse();
  const p = c.profile;
  if (p) {
    const total = p.dist[p.dist.length - 1] ?? 0;
    c.profile = { ...p, pts: flip(p.pts), dist: p.dist.map((d) => total - d).reverse(), ele: [...p.ele].reverse(), ascent: p.descent, descent: p.ascent };
  }
}
