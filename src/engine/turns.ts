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
  /**
   * The junction itself, for saying more than "turn left" (absent on walks saved by older
   * versions): compass headings, away from the junction, of the way walked in by, the way walked
   * out by, and every other way that leaves it.
   */
  hIn?: number;
  hOut?: number;
  arms?: number[];
  /** A road crossed here, on the way from one side of it to the other: "Mill Lane", "the A591". */
  across?: string;
}

/** Something met on the way that confirms it is the right way: a stile, a footbridge, a road to cross. */
export interface Mark {
  /** Metres along the walk. */
  at: number;
  text: string;
  /** What it is to someone walking the other way, where that differs. */
  back?: string;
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
  // A numbered road with no name of its own is known by its number.
  if (t.ref && /^[ABM]\d+/.test(t.ref)) return `the ${t.ref.split(';')[0].trim()}`;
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

/** Whether cars use it: the kind of way a walker crosses, as against the kind they walk along. */
function isRoad(w: GraphWay): boolean {
  return !/^(path|footway|bridleway|steps|track|cycleway|pedestrian|service)$/.test(w.tags.highway ?? '');
}

export function turnsOf(g: Graph, walk: Walk): Turn[] {
  return describeWalk(g, walk).turns;
}

/** Where a walk turns, and what it meets on the way that a walker could tick off. */
export function describeWalk(g: Graph, walk: Walk): { turns: Turn[]; marks: Mark[] } {
  const out: Turn[] = [];
  const marks: Mark[] = [];
  let at = 0;
  // What lies along each stretch: stiles and kissing gates, footbridges, fords and tunnels.
  let along = 0;
  let lastSpan = '';
  for (let i = 0; i < walk.edges.length; i++) {
    const e = g.edges[walk.edges[i]];
    const w = g.ways[e.way];
    const shape = g.edgeCoords(walk.edges[i], walk.vertices[i]);
    for (const [list, text] of [[w.stiles, 'Go over a stile'], [w.gates, 'Go through a kissing gate']] as const) {
      for (const k of list ?? []) {
        const d = distanceAlong(shape, w.coords[2 * k], w.coords[2 * k + 1]);
        if (d !== null) marks.push({ at: along + d, text });
      }
    }
    const t = w.tags;
    const onFoot = !isRoad(w);
    const span =
      t.ford && t.ford !== 'no'
        ? 'Cross the ford'
        : t.bridge && t.bridge !== 'no'
          ? onFoot ? 'Cross the footbridge' : 'Cross the bridge'
          : t.tunnel && t.tunnel !== 'no' && onFoot
            ? 'Go through the underpass'
            : '';
    // One bridge is often drawn as several pieces end to end.
    if (span && span !== lastSpan) marks.push({ at: along + Math.min(e.len / 2, 15), text: span });
    lastSpan = span;
    along += e.len;
  }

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
    // Where a path runs out onto a road and the walk simply carries on along it (or the other
    // way about), there is nothing to decide, but a walker reading a list wants to be told.
    const joins = from !== onto && (isRoad(g.ways[g.edges[eIn].way]) || isRoad(g.ways[g.edges[eOut].way]));
    const carryOn = () => marks.push({ at, text: `Carry straight on along ${onto}`, back: `Carry straight on along ${from}` });
    if (!others.length) {
      if (joins && Math.abs(angle) < TURN) carryOn();
      continue;
    }

    // A road met and left again at once is a road crossed: it goes off to both sides, and the walk
    // neither came along it nor goes along it.
    let across: string | undefined;
    const straightOn = (behind + 180) % 360;
    const sides = new Map<string, Set<number>>();
    for (const e of g.adj[v]) {
      const w = g.ways[g.edges[e].way];
      if (e === eIn || e === eOut || !isRoad(w)) continue;
      const d = turnBetween(heading(g.edgeCoords(e, v)), straightOn);
      if (Math.abs(d) < 35 || Math.abs(d) > 145) continue;
      const name = wayName(w);
      if (!sides.has(name)) sides.set(name, new Set());
      sides.get(name)!.add(Math.sign(d));
    }
    for (const [name, s] of sides) if (s.size === 2 && name !== from && name !== onto) across = name;

    const turn: Turn = {
      at,
      angle: Math.round(angle),
      onto,
      from,
      hIn: Math.round(behind),
      hOut: Math.round(ahead),
      arms: others.map((h) => Math.round(h)),
      ...(across ? { across } : {}),
    };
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
    // Straight over a road is nothing to decide, but it is something to see.
    else if (across) marks.push({ at, text: `Cross ${across}` });
    else if (joins) carryOn();
  }
  marks.sort((a, b) => a.at - b.at);
  // A gate where two stretches meet is on both of them, and is still one gate.
  const once = marks.filter((m, i) => !marks.slice(Math.max(0, i - 4), i).some((p) => p.text === m.text && m.at - p.at < 8));
  return { turns: out, marks: once.map((m) => ({ ...m, at: Math.round(m.at) })) };
}

/** How far along a line a point lies, if it is on it (within a few metres); null if it is not. */
function distanceAlong(shape: number[], lat: number, lon: number): number | null {
  let gone = 0;
  for (let i = 0; i + 3 < shape.length; i += 2) {
    const seg = fastDist(shape[i], shape[i + 1], shape[i + 2], shape[i + 3]);
    const a = fastDist(shape[i], shape[i + 1], lat, lon);
    const b = fastDist(shape[i + 2], shape[i + 3], lat, lon);
    // On the segment if going by way of the point is no further than going straight.
    if (a + b <= seg + 0.6) return gone + Math.min(seg, a);
    gone += seg;
  }
  return null;
}

/** The marks for the walk done the other way: the same things, met in the other order. */
export function reverseMarks(marks: Mark[], length: number): Mark[] {
  return marks.map((m): Mark => ({ at: Math.max(0, Math.round(length - m.at)), text: m.back ?? m.text, ...(m.back ? { back: m.text } : {}) })).reverse();
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** A heading in degrees as a walker would say it: "north-west". */
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * What kind of junction a turn is made at, from the ways that leave it: a fork (another way goes
 * nearly the same way as the walk), a T-junction (the way ahead ends, and there is a way to each
 * side), a crossroads (ways ahead and to both sides), or a turning off (the way walked carries on,
 * and the walk leaves it).
 */
export function junctionOf(t: Turn): 'fork' | 'tee' | 'cross' | 'off' | null {
  if (t.back || t.hIn === undefined || t.hOut === undefined || !t.arms) return null;
  const straight = (t.hIn + 180) % 360;
  const mine = turnBetween(t.hOut, straight);
  const rel = t.arms.map((h) => turnBetween(h, straight));
  if (Math.abs(mine) < 55) return rel.some((d) => Math.abs(d) < 60 && Math.abs(d - mine) >= 15) ? 'fork' : null;
  const ahead = rel.some((d) => Math.abs(d) < 35);
  const opposite = rel.some((d) => Math.sign(d) !== Math.sign(mine) && Math.abs(d) >= 35 && Math.abs(d) <= 145);
  if (ahead && opposite) return 'cross';
  if (opposite) return 'tee';
  if (ahead) return 'off';
  return null;
}

/**
 * The same turn said in full, for reading rather than hearing: what kind of junction it is, any
 * road crossed in making it, what is left and what is joined, and the compass heading afterwards.
 * "At the T-junction, turn left onto Mill Lane, heading north-east."
 */
export function fullPhrase(t: Turn, heading = true): string | null {
  const short = turnPhrase(t);
  if (!short || t.back) return short;
  const kind = junctionOf(t);
  const a = Math.abs(t.angle);
  const side = t.angle < 0 ? 'left' : 'right';
  let verb = a >= 120 ? `turn sharp ${side}` : a >= 55 ? `turn ${side}` : a >= TURN ? `bear ${side}` : `keep ${t.keep! < 0 ? 'left' : 'right'}`;
  if (kind === 'fork') verb = a >= TURN ? `take the ${side} fork` : `take the ${t.keep ? (t.keep < 0 ? 'left' : 'right') : side} fork`;
  const named = !/^the (path|footpath|bridleway|byway|track|lane|road|access road|cycle path|steps)$/.test(t.onto);
  let onto = '';
  if (t.onto !== t.from) onto = kind === 'off' ? ` off ${t.from}, onto ${t.onto}` : ` onto ${t.onto}`;
  else if (named) onto = ` to stay on ${t.onto}`;
  else if (kind === 'off') onto = ` onto another ${t.onto.replace(/^the /, '')}`;
  const paths = !named && !/lane|road/.test(t.onto) && /^the (path|footpath|bridleway|byway|track|cycle path|steps)$/.test(t.from);
  const lead = kind === 'tee' ? 'At the T-junction, ' : kind === 'cross' ? (paths ? 'Where the paths cross, ' : 'At the crossroads, ') : kind === 'fork' ? 'At the fork, ' : '';
  const cross = t.across ? `cross ${t.across} and ` : '';
  const words = `${lead}${cross}${verb}${onto}`;
  const head = heading && t.hOut !== undefined ? `, heading ${compass(t.hOut)}` : '';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${head}`;
}

/** The same junctions for the walk done the other way. */
export function reverseTurns(turns: Turn[], length: number): Turn[] {
  return turns
    .map((t): Turn => {
      const r: Turn = { at: length - t.at, angle: t.back ? 180 : -t.angle, onto: t.from, from: t.onto };
      if (t.hIn !== undefined && t.hOut !== undefined) {
        r.hIn = t.hOut;
        r.hOut = t.hIn;
        r.arms = t.arms;
      }
      if (t.across) r.across = t.across;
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
