/**
 * Where a walk turns.
 *
 * A path that bends is not a turn: nothing has to be decided. A turn is a
 * junction, somewhere another way leads off, where the walk does not simply
 * carry straight on. These are found from the path network while the walk is
 * being put together, so that the app can say "in 60 metres, turn left onto
 * the bridleway" to someone whose phone is in their pocket.
 *
 * Each junction is recorded so that it can be read in either direction (a
 * circular walk may be reversed after it has been made).
 */
import { bearing, fastDist } from './geo';
import type { Graph, GraphWay } from './graph';
import type { Walk } from './route';

export interface Turn {
  /** Metres along the walk. */
  at: number;
  /** Degrees turned through: negative to the left, positive to the right. */
  angle: number;
  /** What is walked after the junction, and before it: "the bridleway", "Mill Lane". */
  onto: string;
  from: string;
  /**
   * Set where the walk goes nearly straight on but another way does too: which
   * side of that other way the walk keeps to (-1 left, 1 right). `keepBack` is
   * the same for someone walking the other way.
   */
  keep?: -1 | 1;
  keepBack?: -1 | 1;
  /** The walk turns round here and goes back the way it came. */
  back?: boolean;
}

/** Less than this is carrying straight on. */
export const TURN = 30;
/** Another way within this of straight ahead makes a fork of it. */
const FORK = 35;
/** How far along a path to look to see which way it heads. */
const LOOK = 25;

/** What a walker would call the way they are on. */
export function wayName(w: GraphWay): string {
  const t = w.tags;
  const hw = t.highway ?? '';
  const d = t.designation ?? '';
  if (hw === 'steps') return 'the steps';
  if (/bridleway/.test(d) || hw === 'bridleway') return 'the bridleway';
  if (/byway/.test(d)) return 'the byway';
  if (hw === 'path' || hw === 'footway' || hw === 'pedestrian') return /footpath/.test(d) ? 'the footpath' : 'the path';
  if (hw === 'cycleway') return 'the cycle path';
  if (hw === 'track') return 'the track';
  if (t.name) return t.name;
  if (hw === 'service') return 'the access road';
  return w.kind === 'lane' ? 'the lane' : 'the road';
}

/** The heading of a line over its first few metres, in degrees. */
function heading(shape: number[]): number {
  let i = 2;
  let gone = 0;
  while (i + 2 < shape.length && gone < LOOK) {
    gone += fastDist(shape[i - 2], shape[i - 1], shape[i], shape[i + 1]);
    if (gone < LOOK) i += 2;
  }
  return bearing(shape[0], shape[1], shape[i], shape[i + 1]);
}

/** a - b, as a turn: -180..180, negative to the left. */
function turnBetween(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

export function turnsOf(g: Graph, walk: Walk): Turn[] {
  const out: Turn[] = [];
  let at = 0;
  for (let i = 1; i < walk.vertices.length - 1; i++) {
    const v = walk.vertices[i];
    const eIn = walk.edges[i - 1];
    const eOut = walk.edges[i];
    at += g.edges[eIn].len;
    const from = wayName(g.ways[g.edges[eIn].way]);
    const onto = wayName(g.ways[g.edges[eOut].way]);

    // The way back, and the way on, as headings away from the junction.
    const behind = heading(g.edgeCoords(eIn, v));
    const ahead = heading(g.edgeCoords(eOut, v));
    const angle = turnBetween(ahead, (behind + 180) % 360);
    // Out by the stretch of path it came in by (which may be stored as more than one piece).
    const whole = (e: number) => g.edges[e].parent ?? e;
    if (eIn === eOut || (whole(eIn) === whole(eOut) && Math.abs(turnBetween(ahead, behind)) < 10)) {
      out.push({ at, angle: 180, onto, from, back: true });
      continue;
    }

    // The other ways out of here. (An edge and the pieces it has been cut into cover the same
    // ground, so anything heading the same way as the way in or the way on is not another way.)
    const others: number[] = [];
    for (const e of g.adj[v]) {
      if (e === eIn || e === eOut) continue;
      const h = heading(g.edgeCoords(e, v));
      if (Math.abs(turnBetween(h, behind)) < 10 || Math.abs(turnBetween(h, ahead)) < 10) continue;
      if (!others.some((o) => Math.abs(turnBetween(h, o)) < 10)) others.push(h);
    }
    if (!others.length) continue;

    const turn: Turn = { at, angle: Math.round(angle), onto, from };
    // Going on: is another way nearer straight ahead than this one, or nearly as near?
    const straight = (behind + 180) % 360;
    const rival = others.map((h) => turnBetween(h, straight)).filter((d) => Math.abs(d) < FORK);
    if (rival.length && Math.abs(angle) < TURN) turn.keep = angle < rival.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) ? -1 : 1;
    // Coming back: the same question, looking the other way.
    const straightBack = (ahead + 180) % 360;
    const angleBack = turnBetween(behind, straightBack);
    const rivalBack = others.map((h) => turnBetween(h, straightBack)).filter((d) => Math.abs(d) < FORK);
    if (rivalBack.length && Math.abs(angleBack) < TURN) turn.keepBack = angleBack < rivalBack.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) ? -1 : 1;

    if (Math.abs(angle) >= TURN || turn.keep || turn.keepBack) out.push(turn);
  }
  return out;
}

/** The same junctions for the walk done the other way. */
export function reverseTurns(turns: Turn[], length: number): Turn[] {
  return turns
    .map((t): Turn => {
      const r: Turn = { at: length - t.at, angle: t.back ? 180 : -t.angle, onto: t.from, from: t.onto };
      if (t.keepBack) r.keep = t.keepBack;
      if (t.keep) r.keepBack = t.keep;
      if (t.back) r.back = true;
      return r;
    })
    .reverse();
}

/** "Turn left onto the bridleway": what to do at a junction, or null if it is only to carry on. */
export function turnPhrase(t: Turn): string | null {
  if (t.back) return 'Turn round and go back the way you came';
  const a = Math.abs(t.angle);
  const side = t.angle < 0 ? 'left' : 'right';
  let what: string;
  if (a >= 120) what = `Turn sharp ${side}`;
  else if (a >= 55) what = `Turn ${side}`;
  else if (a >= TURN) what = `Bear ${side}`;
  else if (t.keep) what = `Keep ${t.keep < 0 ? 'left' : 'right'}`;
  else return null;
  return t.onto !== t.from ? `${what} onto ${t.onto}` : what;
}
