/**
 * "Why this walk?": a short paragraph, in plain words, on what a suggested
 * walk is for and how it differs from the others offered with it. Written
 * from the same measurements the walks were chosen by, so it says why the
 * walk is on the list and not merely what is on the map near it.
 *
 * No distances or heights are given, so it reads the same in miles or
 * kilometres.
 */
import { isOld, isTop, likedBy, type Like, type RouteResult } from './planner';
import { fameOf, goalOf, interestOf, type Highlight } from './suggest';
import type { TransitInfo } from './transit';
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
  const run = r.mode === 'run';
  const sc = r.scenic ?? { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 };
  const out: string[] = [];

  // What was asked for. Where the walk has it, the sentence that describes it says so ("As you asked, …"),
  // so that nothing is said twice; where it has not, that is owned up to first.
  const likes = ctx.likes ?? [];
  const measure = { stats: { length: L, scenic: sc }, highlights: ctx.highlights };
  const met = new Set(likes.filter((k) => likedBy(k, measure) >= 0.6));
  const lacks = likes.filter((k) => likedBy(k, measure) < 0.35).map((k) => LIKE_NAME[k]);
  if (lacks.length) out.push(`It is short on the ${list(lacks.map((l) => l.replace(/^a /, '')))} you asked for${met.size ? '' : ', but nothing of this length from here has more'}.`);
  let nods = 0;
  /** A sentence, opened with a nod to the wish it answers if it answers one. */
  const sentence = (wish: boolean, rest: string) => (wish ? `${nods++ ? 'Also as you asked' : 'As you asked'}, ${rest}` : cap(rest));
  const answered = new Set<Like>();
  const answers = (k: Like, does: boolean) => {
    if (!does || !met.has(k)) return false;
    answered.add(k);
    return true;
  };

  // The point of it.
  const goal = goalOf(ctx.highlights, L, oneWay);
  const said = new Set<string>();
  let followsWater = false;
  const lake = ctx.how?.startsWith('round a lake') ? r.waters?.[0] : undefined;
  if (lake) {
    out.push(sentence(answers('water', true), `it is a full circuit of ${lake.name}.`));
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
    const both = second ? [goal, second] : [goal];
    const summit = answers('summit', both.some(isTop));
    const history = answers('history', both.some(isOld));
    out.push(sentence(summit || history, `it ${verb} ${theRiver(goal.name)}${more}.`));
  } else if (r.waters?.[0] && r.waters[0].length >= 0.25 * L) {
    out.push(sentence(answers('water', true), `it follows ${theRiver(r.waters[0].name)} for ${shareWord(r.waters[0].length / L) ?? 'a good stretch'} of the way.`));
    followsWater = true;
  } else if (sc.coast >= 0.3 * L) {
    out.push(sentence(answers('water', true), `it is a ${run ? 'run' : 'walk'} along the coast.`));
    followsWater = true;
  }
  if (met.has('summit') && !answered.has('summit')) {
    const top = ctx.highlights.filter(isTop).sort((a, b) => (b.dominance ?? 0) - (a.dominance ?? 0))[0];
    if (top) {
      said.add(top.id);
      out.push(sentence(answers('summit', true), `it goes over the top of ${top.name}.`));
    }
  }
  if (oneWay && r.endStop) {
    // The ride need not come back to the very start: say so where there is a walk worth mentioning.
    const onFoot = r.transit?.services[0]?.journeys[0]?.walkAfter ?? 0;
    const setDown = onFoot >= 8 ? `, which sets you down about ${Math.round(onFoot / 5) * 5} minutes' walk from where you began` : '';
    out.push(`It is one way, finishing at ${r.endStop.name} for the ride back${setDown}.`);
  }

  // Scenery, by how much of the walk has it: what was asked for in a sentence of its own.
  const off = (r.byKind.path + r.byKind.track) / L;
  const open = Math.max(sc.open, Math.min((sc.high ?? 0) * off, L - sc.wood));
  const wet = (sc.water + sc.coast) / L;
  const kinds: [number, string][] = [
    [followsWater ? 0 : wet, 'beside water'],
    [sc.wood / L, 'in woodland'],
    [open / L, 'in open country'],
  ];
  const scenery = kinds.map(([f, where]) => [shareWord(f), where, f] as const).filter(([w]) => w) as [string, string, number][];
  // Asked for and there, if in too small a share to put a fraction to (a waterfall makes up the rest).
  if (met.has('water') && !followsWater && !scenery.some(([, where]) => where === 'beside water')) scenery.push(['a good stretch', 'beside water', wet]);
  scenery.sort((a, b) => b[2] - a[2]);
  const names = !followsWater ? (r.waters ?? []).slice(0, 2).map((w) => theRiver(w.name)) : [];
  const say = ([w, where]: [string, string, number], first: boolean) => `${first ? `${w} of it is` : w} ${where}${where === 'beside water' && names.length ? ` (${list(names)})` : ''}`;
  const wished = scenery.filter(([, where]) => (where === 'beside water' && met.has('water')) || (where === 'in woodland' && met.has('woods')));
  const rest = scenery.filter((x) => !wished.includes(x)).slice(0, 3 - wished.length);
  if (wished.length) {
    for (const [, where] of wished) answers(where === 'beside water' ? 'water' : 'woods', true);
    out.push(sentence(true, `${list(wished.map((x, i) => say(x, i === 0)))}.`));
  }
  if (rest.length) out.push(sentence(false, `${list(rest.map((x, i) => say(x, i === 0)))}.`));

  // History asked for, and not already named as where the walk goes.
  if (met.has('history') && !answered.has('history')) {
    const old = ctx.highlights
      .filter((h) => isOld(h) && !said.has(h.id))
      .sort((a, b) => interestOf(b) - interestOf(a))
      .filter((h, i, all) => all.findIndex((o) => o.name === h.name) === i)
      .slice(0, 3)
      .sort((a, b) => a.at - b.at);
    if (old.length) {
      for (const h of old) said.add(h.id);
      out.push(sentence(answers('history', true), `there is history on the way: ${list(old.map((h) => h.name!))}.`));
    }
  }

  // Underfoot.
  if (off >= 0.9) out.push('Almost all of it is off-road.');
  else if (off >= 0.72) out.push('It is mostly off-road.');
  // (For a run, what is underfoot is said below, in the terms a runner asks about.)
  else if (run && r.ground) void 0;
  else if (off >= 0.5) out.push('Rather more than half is on paths and tracks, the rest on lanes and streets.');
  else out.push('Paths are scarce here, so a good deal of it is on lanes and streets.');
  const trail = r.trails[0] && r.trails[0].length >= 0.29 * L ? r.trails[0] : null;
  if (trail) out.push(`${cap(shareWord(trail.length / L) ?? 'part')} of it follows ${/^the /i.test(trail.name) ? trail.name : `the ${trail.name}`}.`);
  if (r.byKind.road >= 0.06 * L) out.push('There is a stretch along a busier road.');
  if (r.laps) out.push(`It is ${NUMBER[r.laps] ?? r.laps} laps of one circuit, so you pass your start each time round and can stop a lap short.`);
  else if (!oneWay && r.repeated >= 0.2 * L) out.push('Part of it is there and back along the same path.');
  if (run) {
    // What a runner asks first: what is underfoot, and what will break the stride.
    const g = r.ground;
    if (g) {
      const firm = (g.hard + g.firm) / L;
      const share = shareWord(firm);
      if (firm >= 0.85) out.push('It is firm underfoot nearly all the way: tarmac, paving and made-up paths.');
      else if (g.rough >= 0.1 * L) out.push('Some of it is rough going: mud, sand or rock.');
      else if (firm < 0.19) out.push('It is soft underfoot nearly all the way: earth and grass.');
      else if (share) out.push(`${cap(share)} of it is on tarmac or firm paths, the rest on earth and grass.`);
    }
    const stiles = r.stiles ?? 0;
    const gates = r.gates ?? 0;
    const steps = (r.steps ?? 0) >= 30;
    if (!stiles && !gates && !steps) out.push('Nothing on the map breaks your stride: no stiles, kissing gates or flights of steps.');
    else {
      const what = [stiles ? `${NUMBER[stiles] ?? stiles} stile${stiles === 1 ? '' : 's'}` : '', gates ? `${NUMBER[gates] ?? gates} kissing gate${gates === 1 ? '' : 's'}` : '', steps ? 'some steps' : ''].filter(Boolean);
      out.push(`There ${stiles === 1 || (!stiles && gates === 1) ? 'is' : 'are'} ${list(what)} to slow for.`);
    }
    if (r.lit !== undefined) {
      const lit = shareWord(r.lit / L);
      out.push(lit ? `${cap(lit)} of it is recorded as lit.` : 'Little of it is recorded as lit, which is as likely to be a gap in the map as a dark street.');
    }
  }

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
    const firmness = (o: RouteResult) => (o.ground ? (o.ground.hard + o.ground.firm) / Math.max(1, o.length) : 0);
    if (run && most(firmness, 0.12)) marks.push('is the firmest underfoot');
    const two = marks.slice(0, 2);
    // "is the hilliest and the most off-road", not "is the hilliest and is the most off-road".
    if (two.length === 2 && two[0].startsWith('is ') && two[1].startsWith('is ')) two[1] = two[1].slice(3);
    if (two.length) out.push(`Of the ${NUMBER[set.length] ?? set.length} ${run ? 'runs' : 'walks'} found here, it ${list(two)}.`);
  }

  return out.join(' ');
}

/** Which end of a one-way walk to take the bus or train at, and why. */
export interface RideAdvice {
  rideFirst: boolean;
  text: string;
}

/** "every 20 minutes", "every 20 to 30 minutes", "about once an hour", "about every 2 hours". */
function every(h: { lo: number; hi: number }): string {
  if (h.hi >= 90) return `about every ${Math.round(h.hi / 30) / 2} hours`;
  if (h.lo >= 50) return 'about once an hour';
  return h.lo === h.hi ? `every ${h.lo} minutes` : `every ${h.lo} to ${h.hi} minutes`;
}

/**
 * Whether to ride out and walk back, or walk out and ride back. The ride back
 * is the one that can be missed, so a service that is sparse, or stops soon
 * after the walk would end, is better taken first: the walk then ends where it
 * began, whenever it ends. A frequent service is left for the end, which keeps
 * the walk as suggested.
 *
 * `back` is the timetable from the far end to the start on the day in
 * question, `finish` when the walk would end if walked first, and `clock`
 * writes a time of day.
 */
export function rideAdvice(r: RouteResult, back: TransitInfo | null | undefined, finish: string, clock: (iso: string) => string): RideAdvice | null {
  const s = back?.services[0];
  if (!back || !s || !s.journeys.length) return null;
  const ready = Date.parse(finish);
  const leaves = back.services
    .flatMap((x) => x.journeys)
    .map((j) => Date.parse(j.depart))
    .sort((a, b) => a - b);
  const after = leaves.filter((t) => t >= ready);
  const last = leaves[leaves.length - 1];
  // Walked first it is downhill overall, or uphill: riding first turns that round.
  const net = r.descent - r.ascent;
  const run = r.mode === 'run';
  const go = run ? 'run' : 'walk';
  const walkingBack = net >= 80 ? ` ${run ? 'Running' : 'Walking'} back is uphill overall, though.` : net <= -80 ? ` ${run ? 'Running' : 'Walking'} back is downhill overall, too.` : '';

  if (!back.partial && !after.length) {
    return { rideFirst: true, text: `Ride first. Nothing runs back after about ${clock(finish)}, when you would finish, so take ${s.label} out at the start and ${go} back.${walkingBack}` };
  }
  if (!back.partial && (after.length === 1 || last - ready < 75 * 60000)) {
    const spare = Math.max(5, Math.round((last - ready) / 300000) * 5);
    return {
      rideFirst: true,
      text: `Ride first. The last ride back leaves at ${clock(new Date(last).toISOString())}, only about ${spare} minutes after you would finish. Taking ${s.label} out and ${run ? 'running' : 'walking'} back leaves nothing to miss.${walkingBack}`,
    };
  }
  const sparse = s.headway ? s.headway.hi >= 50 : leaves.length <= 5;
  if (sparse) {
    const often = s.headway ? every(s.headway) : `${NUMBER[leaves.length] ?? leaves.length} time${leaves.length === 1 ? '' : 's'} a day`;
    return {
      rideFirst: true,
      text: `Ride first. ${s.label} runs only ${often}, so take it out at a time you know and ${go} back at your own pace, with no wait${run ? ' getting cold' : ''} and nothing to miss at the end.${walkingBack}`,
    };
  }
  const until = back.partial ? '' : ` until ${clock(new Date(last).toISOString())}`;
  return {
    rideFirst: false,
    text: `${run ? 'Run' : 'Walk'} first and ride back. ${s.label} runs ${s.headway ? every(s.headway) : 'often'}${until}, so there is no need to time the ${go}.${net >= 80 ? ' This way it is downhill overall, too.' : ''}`,
  };
}
