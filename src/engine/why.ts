/**
 * "Why this walk?": a short paragraph, in plain words, on what a suggested
 * walk is for and how it differs from the others offered with it. Written
 * from the same measurements the walks were chosen by, so it says why the
 * walk is on the list and not merely what is on the map near it.
 *
 * No distances or heights are given, so it reads the same in miles or
 * kilometres.
 */
import { likedBy, type Like, type RouteResult } from './planner';
import { fameOf, goalOf, interestOf, type Highlight } from './suggest';
import { isRefreshment } from './types';

/** Somewhere people set out to reach, as against something passed on the way. */
const FAMOUS = 0.75;

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** A share of the walk, as it would be said. Null when too little to be worth saying. */
export function shareWord(f: number): string | null {
  return f >= 0.85 ? 'nearly all' : f >= 0.62 ? 'most' : f >= 0.42 ? 'about half' : f >= 0.29 ? 'a third' : f >= 0.19 ? 'a quarter' : null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const theRiver = (n: string) => (/^river\b/i.test(n) ? `the ${n}` : n);
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** How a walk is said to reach a place: "goes over the top of" Latrigg, "goes to" Aira Force. */
function verbFor(h: Highlight): string {
  switch (h.kind) {
    case 'peak':
      return 'goes over the top of';
    case 'viewpoint':
      return 'goes up to the viewpoint at';
    case 'historic':
    case 'church':
    case 'attraction':
      return 'takes in';
    default:
      return 'goes to';
  }
}

const LIKE_NAME: Record<Like, string> = { water: 'water', summit: 'a summit', woods: 'woodland', history: 'history' };

export interface WhyContext {
  /** The places the walk was judged by, before the list was tidied for showing. */
  highlights: Highlight[];
  /** How the walk was made (see Candidate.how). */
  how?: string;
  /** What the walker asked for. */
  likes?: Like[];
}

/**
 * Why `r` was suggested, given the other walks offered with it (`set`, which
 * includes `r`).
 */
export function whyWalk(r: RouteResult, ctx: WhyContext, set: RouteResult[]): string {
  const L = r.length || 1;
  const oneWay = r.shape === 'linear';
  const sc = r.scenic ?? { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 };
  const out: string[] = [];

  // What was asked for, and whether this has it.
  const likes = ctx.likes ?? [];
  if (likes.length) {
    const measure = { stats: { length: L, scenic: sc }, highlights: ctx.highlights };
    const has = likes.filter((k) => likedBy(k, measure) >= 0.6).map((k) => LIKE_NAME[k]);
    const lacks = likes.filter((k) => likedBy(k, measure) < 0.35).map((k) => LIKE_NAME[k]);
    if (has.length) out.push(`It has what you asked for: ${list(has)}.`);
    if (lacks.length) out.push(`It is short on the ${list(lacks.map((l) => l.replace(/^a /, '')))} you asked for${has.length ? '' : ', but nothing of this length from here has more'}.`);
  }

  // The point of it.
  const goal = goalOf(ctx.highlights, L, oneWay);
  const said = new Set<string>();
  let followsWater = false;
  const lake = ctx.how?.startsWith('round a lake') ? r.waters?.[0] : undefined;
  if (lake) {
    out.push(`It is a full circuit of ${lake.name}.`);
    followsWater = true;
  } else if (goal?.name && fameOf(goal) >= FAMOUS) {
    said.add(goal.id);
    // A second place as well known, if it is not next door to the first.
    const second = ctx.highlights
      .filter((h) => h.name && h.id !== goal.id && fameOf(h) >= FAMOUS && Math.abs(h.at - goal.at) > 0.12 * L && h.at > 0.06 * L && (oneWay || h.at < 0.94 * L))
      .sort((a, b) => fameOf(b) - fameOf(a))[0];
    if (second) said.add(second.id);
    const verb = verbFor(goal);
    // "takes in the castle and the abbey"; "goes over the top of Walla Crag and up to the viewpoint at Friar's Crag".
    const more = !second ? '' : verbFor(second) === verb ? ` and ${second.name}` : ` and ${verbFor(second).replace(/^goes /, '')} ${second.name}`;
    out.push(`It ${verb} ${goal.name}${more}.`);
  } else if (r.waters?.[0] && r.waters[0].length >= 0.25 * L) {
    out.push(`It follows ${theRiver(r.waters[0].name)} for ${shareWord(r.waters[0].length / L) ?? 'a good stretch'} of the way.`);
    followsWater = true;
  } else if (sc.coast >= 0.3 * L) {
    out.push('It is a walk along the coast.');
    followsWater = true;
  }
  if (oneWay && r.endStop) out.push(`It is one way, finishing at ${r.endStop.name} for the ride back.`);

  // Scenery, by how much of the walk has it.
  const off = (r.byKind.path + r.byKind.track) / L;
  const open = Math.max(sc.open, Math.min(((sc.high ?? 0) * off), L - sc.wood));
  const kinds: [number, string][] = [
    [followsWater ? 0 : (sc.water + sc.coast) / L, 'beside water'],
    [sc.wood / L, 'in woodland'],
    [open / L, 'in open country'],
  ];
  const scenery = kinds.map(([f, where]) => [shareWord(f), where, f] as const).filter(([w]) => w) as [string, string, number][];
  scenery.sort((a, b) => b[2] - a[2]);
  if (scenery.length) {
    const names = !followsWater && scenery.some(([, where]) => where === 'beside water') ? (r.waters ?? []).slice(0, 2).map((w) => theRiver(w.name)) : [];
    const say = ([w, where]: [string, string, number], first: boolean) => `${first ? `${cap(w)} of it is` : w} ${where}${where === 'beside water' && names.length ? ` (${list(names)})` : ''}`;
    out.push(`${list(scenery.slice(0, 3).map((s, i) => say(s, i === 0)))}.`);
  }

  // Underfoot.
  if (off >= 0.9) out.push('Almost all of it is off-road.');
  else if (off >= 0.72) out.push('It is mostly off-road.');
  else if (off >= 0.5) out.push('Rather more than half is on paths and tracks, the rest on lanes and streets.');
  else out.push('Paths are scarce here, so a good deal of it is on lanes and streets.');
  const trail = r.trails[0] && r.trails[0].length >= 0.29 * L ? r.trails[0] : null;
  if (trail) out.push(`${cap(shareWord(trail.length / L) ?? 'part')} of it follows ${/^the /i.test(trail.name) ? trail.name : `the ${trail.name}`}.`);
  if (r.byKind.road >= 0.06 * L) out.push('There is a stretch along a busier road.');
  if (!oneWay && r.repeated >= 0.2 * L) out.push('Part of it is there and back along the same path.');

  // What else it passes.
  const sofar = out.join(' ');
  const also = r.highlights
    .filter((h) => h.name && !said.has(h.id) && !isRefreshment(h.kind) && h.kind !== 'shop' && interestOf(h) >= 0.5 && h.id !== r.refreshment?.id && !sofar.includes(h.name))
    .sort((a, b) => interestOf(b) - interestOf(a))
    // A place mapped twice (the gorge and its waterfall, both "Gordale Scar") is named once.
    .filter((h, i, all) => all.findIndex((o) => o.name === h.name) === i)
    .slice(0, 3)
    .sort((a, b) => a.at - b.at)
    .map((h) => h.name!);
  if (also.length) out.push(`${said.size || lake ? 'It also passes' : 'It passes'} ${list(also)}.`);

  // Somewhere to stop.
  const stop = r.refreshment;
  if (stop?.name) {
    const f = stop.at / L;
    const where = f < 0.45 ? 'before halfway' : f < 0.6 ? 'about halfway' : f < 0.74 ? 'about two-thirds of the way round' : 'towards the end';
    out.push(`${stop.name} comes ${oneWay ? where.replace(' round', '') : where} for a break.`);
  } else if (oneWay && r.atFinish?.length) {
    out.push('There is somewhere to eat or drink at the finish.');
  }

  // How it stands among the walks offered with it.
  const others = set.filter((o) => o.id !== r.id);
  if (others.length >= 2) {
    const steep = (o: RouteResult) => o.ascent / Math.max(1, o.length);
    const wet = (o: RouteResult) => ((o.scenic?.water ?? 0) + (o.scenic?.coast ?? 0)) / Math.max(1, o.length);
    const offRoad = (o: RouteResult) => (o.byKind.path + o.byKind.track) / Math.max(1, o.length);
    const most = (f: (o: RouteResult) => number, by: number) => f(r) >= Math.max(...others.map(f)) + by;
    const least = (f: (o: RouteResult) => number, by: number) => f(r) <= Math.min(...others.map(f)) - by;
    const marks: string[] = [];
    if (r.easier || (least(steep, 0.008) && steep(r) <= 0.75 * Math.min(...others.map(steep)))) marks.push('is the gentlest');
    else if (most(steep, 0.008) && steep(r) >= 1.25 * Math.max(...others.map(steep))) marks.push('is the hilliest');
    if (most(wet, 0.1) && wet(r) >= 0.25) marks.push('has the most time by water');
    if (most(offRoad, 0.08)) marks.push('is the most off-road');
    const two = marks.slice(0, 2);
    // "is the hilliest and the most off-road", not "is the hilliest and is the most off-road".
    if (two.length === 2 && two[0].startsWith('is ') && two[1].startsWith('is ')) two[1] = two[1].slice(3);
    if (two.length) out.push(`Of the ${NUMBER[set.length] ?? set.length} walks found here, it ${list(two)}.`);
  }

  return out.join(' ');
}
