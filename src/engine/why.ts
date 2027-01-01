/**
 * "Why this walk?": a short paragraph on what a suggested walk is like and how
 * it differs from the others offered with it. Written from the same
 * measurements the walks were chosen by, so it says why the walk is on the
 * list and not merely what is on the map near it.
 *
 * It is meant to read as someone who knows the ground would put it: first what
 * kind of outing this is ("A hilly walk over the top of Latrigg"), then where
 * the effort comes, what the country is like, and what is worth knowing before
 * setting off. Each thing is said once, in the plainest words that will do.
 *
 * No distances or heights are given, so it reads the same in miles or
 * kilometres.
 */
import { gradeOf, hardestStretch } from './elevation';
import { fastDist } from './geo';
import { isOld, isTop, likedBy, type Like, type RouteResult } from './planner';
import { fameOf, goalOf, interestOf, type Highlight } from './suggest';
import { STARS_MEAN, isOldPub, pastOf, prizeOf, starsOf } from './pub-past';
import { listOf, topOf } from './hills';
import type { TransitInfo } from './transit';
import { isRefreshment, type Poi } from './types';

/** Somewhere people set out to reach, as against something passed on the way. */
const FAMOUS = 0.75;

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** A share of the walk, as it would be said. Null when too little to be worth saying. */
export function shareWord(f: number): string | null {
  return f >= 0.85 ? 'nearly all' : f >= 0.62 ? 'most' : f >= 0.42 ? 'about half' : f >= 0.29 ? 'a third' : f >= 0.19 ? 'a quarter' : null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const theRiver = (n: string) => (/^river\b/i.test(n) || /\b(canal|navigation)$/i.test(n) ? `the ${n.replace(/^the /i, '')}` : n);
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const a = (phrase: string) => `${/^[aeiou]/i.test(phrase) ? 'An' : 'A'} ${phrase}`;

/** How a walk reaches a place: "over the top of Latrigg", "to Aira Force". */
function toPlace(h: Highlight, level = false): string {
  const name = theRiver(h.name!);
  if (h.kind === 'peak') return `over the top of ${name}`;
  // (Not "up to" on a walk with no up in it.)
  if (h.kind === 'viewpoint') return `${level ? '' : 'up '}to ${/view/i.test(name) ? name : `the viewpoint at ${name}`}`;
  // A lake miles long is not somewhere to arrive at, but its shore is.
  if (h.kind === 'water' && h.box && fastDist(h.box[0], h.box[1], h.box[2], h.box[3]) > 1500) return `to the shore of ${name}`;
  return `to ${name}`;
}

/** How a piece of country is crossed: "over Epsom Downs", "across Epsom Common", "through Richmond Park". */
export function acrossLand(name: string): string {
  const said = /^the /i.test(name) ? `the ${name.slice(4)}` : name;
  if (/\b(woods?|forest|copse|coppice|plantation|grove|spinney|hanger|park|gardens?|reserve|chase|warren)\b/i.test(name)) return `through ${said}`;
  if (/\b(downs?|hills?|fells?|moors?|edge|ridge|pike|beacon|top)\b/i.test(name)) return `over ${said}`;
  return `across ${said}`;
}

/** What kind of walk a stretch of water makes for. */
function waterWalk(name: string): string {
  if (/\b(canal|navigation)\b/i.test(name)) return 'towpath';
  if (/\b(river|afon|beck|burn|brook|stream|water of)\b/i.test(name)) return 'riverside';
  return 'waterside';
}

/**
 * The one long climb of a walk, if it has one: how much of all its climbing is in it, and where
 * along the walk it comes. A dip of a few metres on the way up does not end a climb.
 */
export function mainClimb(p: { dist: number[]; ele: number[] }): { gain: number; total: number; from: number; to: number } | null {
  const DIP = 12;
  const { dist, ele } = p;
  let low = 0;
  let peak = 0;
  let total = 0;
  let best = { gain: 0, from: 0, to: 0 };
  const close = () => {
    const gain = ele[peak] - ele[low];
    if (gain < DIP) return;
    total += gain;
    if (gain > best.gain) best = { gain, from: dist[low], to: dist[peak] };
  };
  for (let i = 1; i < ele.length; i++) {
    if (ele[i] > ele[peak]) peak = i;
    // (Level ground before a climb is not part of it: the climb starts where the ground last stood lowest.)
    else if (peak === low && ele[i] <= ele[low]) low = peak = i;
    else if (ele[peak] - ele[i] > DIP) {
      close();
      low = peak = i;
    }
  }
  close();
  return best.gain ? { ...best, total } : null;
}

/** A trail's name as it would be said: "the Ranmore Circular", not "Ranmore Circular (SCC)". */
function trailName(name: string): string {
  const plain = name.replace(/\s*\([^)]*\)/g, '').replace(/,.*$/, '').trim();
  return /^the /i.test(plain) ? plain : `the ${plain}`;
}

/** A place's name without the map-maker's note on the end: "Kirkstall Abbey", not "Kirkstall Abbey (Ruins)". */
const plain = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '');

/** Names that are on the map but are not somewhere anyone would set out to pass. */
const NOT_A_SIGHT = /#\s*\d|photo post|\bbench\b/i;
/** A river is walked beside, and said so where it is: it is not passed. */
const NOT_PASSED = /^(river|afon)\b|\b(beck|burn|brook|canal|navigation|goit)$/i;

/** What makes a pub worth a word: its interior, its prize, its listing, its age. The first that applies. */
function pubPast(p: Poi): string | null {
  const stars = starsOf(p);
  if (stars) return `CAMRA lists its interior as one of ${STARS_MEAN[stars]}`;
  const prize = prizeOf(p);
  if (prize) return `it was CAMRA's National Pub of the Year in ${prize}`;
  if (!isOldPub(p)) return null;
  const g = p.info?.listed_status;
  const year = Number(/\b(1[0-9]{3})\b/.exec(p.info?.start_date ?? '')?.[1]);
  if (g && /^(grade|category) /i.test(g)) return `the building is ${g.replace(/^grade/i, 'Grade').replace(/^category/i, 'Category')} listed${year && year < 1850 ? `, and dates from ${year}` : ''}`;
  return year ? `it dates from ${year}` : null;
}

const LIKE_NAME: Record<Like, string> = { water: 'water', summit: 'a summit', woods: 'woodland', history: 'history', oldpub: 'historic pubs' };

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
  const go = run ? 'run' : 'walk';
  const sc = r.scenic ?? { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 };
  const out: string[] = [];

  // What was asked for. Where the walk has it, the sentence that describes it is answer enough and
  // nothing more is said; where it has not, that is owned up to first.
  const likes = ctx.likes ?? [];
  const measure = { stats: { length: L, scenic: sc }, highlights: ctx.highlights, coords: r.coords };
  const met = new Set(likes.filter((k) => likedBy(k, measure) >= 0.6));
  const lacks = likes.filter((k) => likedBy(k, measure) < 0.35).map((k) => LIKE_NAME[k]);
  if (lacks.length) out.push(`It's light on the ${list(lacks.map((l) => l.replace(/^a /, '')))} you asked for${met.size ? '' : ', but nothing of this length from here has more'}.`);
  /** A sentence. (`wish` says it answers something asked for: that is tracked by `answers`, and not remarked on.) */
  const sentence = (_wish: boolean, text: string) => `${cap(text)}.`;
  const answered = new Set<Like>();
  const answers = (k: Like, does: boolean) => {
    if (!does || !met.has(k)) return false;
    answered.add(k);
    return true;
  };

  // How much of a pull it is, in the words its grade goes by on the card.
  const rate = r.ascent / Math.max(0.5, L / 1000);
  const grade = gradeOf(L, r.ascent, r.profile ? hardestStretch(r.profile.dist, r.profile.ele) : 0, r.demanding, run);
  const effort = run
    ? { easy: 'flat', moderate: 'undulating', challenging: 'hilly', strenuous: 'tough' }[grade]
    : { easy: rate < 8 ? 'flat' : 'gentle', moderate: rate >= 30 ? 'hilly' : '', challenging: 'hilly', strenuous: 'tough' }[grade];
  const outing = (kind = '') => a([effort, kind, go].filter(Boolean).join(' '));

  // Scenery, by how much of the walk has it.
  const off = (r.byKind.path + r.byKind.track) / L;
  const open = Math.max(sc.open, Math.min((sc.high ?? 0) * off, L - sc.wood)) / L;
  const wood = sc.wood / L;
  const wet = (sc.water + sc.coast) / L;

  // What kind of outing it is, and the point of it.
  const goal = goalOf(ctx.highlights, L, oneWay);
  const said = new Set<string>();
  let followsWater = false;
  let saidCountry = false;
  // The named country it crosses, where that is a good part of the walk: Epsom Downs, Ilkley Moor.
  const land = r.lands?.find((l) => l.length >= 0.2 * L);
  const land2 = land && r.lands?.find((l) => l !== land && l.length >= 0.2 * L);
  let saidLand = false;
  let saidPaths = false;
  const lake = ctx.how?.startsWith('round a lake') ? r.waters?.[0] : undefined;
  const water = r.waters?.[0];
  if (lake) {
    out.push(sentence(answers('water', true), `${outing()} right round ${lake.name}`));
    followsWater = true;
  } else if (water && water.length >= 0.6 * L) {
    // Water nearly all the way is what the walk is, whatever it passes.
    out.push(sentence(answers('water', true), `${outing(waterWalk(water.name))} along ${theRiver(water.name)} ${shareWord(water.length / L) === 'nearly all' ? 'nearly all' : 'most of'} the way`));
    followsWater = true;
  } else if (goal?.name && fameOf(goal) >= FAMOUS) {
    said.add(goal.id);
    // A second place as well known, if it is not next door to the first.
    const second = ctx.highlights
      .filter((h) => h.name && h.id !== goal.id && fameOf(h) >= FAMOUS && Math.abs(h.at - goal.at) > 0.12 * L && h.at > 0.06 * L && (oneWay || h.at < 0.94 * L))
      .sort((x, y) => fameOf(y) - fameOf(x))[0];
    if (second) said.add(second.id);
    const both = second ? [goal, second] : [goal];
    // "over the top of Orrest Head and School Knott"; "to the castle and the abbey"; "over the top of Walla Crag and up to the viewpoint at Friar's Crag".
    const level = effort === 'flat' || effort === 'gentle';
    const first = toPlace(goal, level);
    const lead = first.slice(0, first.length - theRiver(goal.name).length);
    const then = !second ? '' : toPlace(second, level).startsWith(lead) ? ` and ${theRiver(second.name!)}` : ` and ${toPlace(second, level)}`;
    const summit = answers('summit', both.some(isTop));
    const history = answers('history', both.some(isOld));
    // What a hill-walker would say of it first: that it is a Munro, or that nothing in the county is higher.
    const known = both.map((h) => topOf(h) ?? (listOf(h) ? `a ${listOf(h)}` : null));
    const lists = both.map((h) => listOf(h));
    const listed =
      both.length === 2 && lists[0] && lists[0] === lists[1] && !topOf(both[0]) && !topOf(both[1])
        ? `, both ${lists[0]}s`
        : both.length === 1 && known[0]
          ? `, ${known[0]}`
          : known[0] && !known[1]
            ? `: ${theRiver(both[0].name!)} is ${known[0]}`
            : known[1] && !known[0]
              ? `: ${theRiver(both[1].name!)} is ${known[1]}`
              : known[0] && known[1]
                ? `: ${known[0]}, and ${known[1]}`
                : '';
    // (A hill walk, unless "hilly" has said so already.)
    out.push(sentence(summit || history, `${outing(both.some(isTop) && effort !== 'hilly' && effort !== 'flat' ? 'hill' : '')} ${first}${then}${listed}`));
  } else if (water && water.length >= 0.25 * L) {
    out.push(sentence(answers('water', true), `${outing()} that follows ${theRiver(water.name)} for ${shareWord(water.length / L) ?? 'a good stretch'} of the way`));
    followsWater = true;
  } else if (sc.coast >= 0.3 * L) {
    out.push(sentence(answers('water', true), `${outing()} along the coast`));
    followsWater = true;
  } else if (land) {
    // No one place to go to, but the country it crosses has a name: that is where the walk is.
    const first = acrossLand(land.name);
    const next = land2 ? acrossLand(land2.name) : '';
    const then = !land2 ? '' : next.split(' ')[0] === first.split(' ')[0] ? ` and ${next.slice(next.indexOf(' ') + 1)}` : ` and ${next}`;
    out.push(sentence(answers('woods', wood >= 0.29), `${outing()} ${first}${then}`));
    saidCountry = true;
    saidLand = true;
  } else if (wood >= 0.42 || open >= 0.42 || (wood >= 0.19 && open >= 0.19)) {
    // No one place to go to: the country it is in is the point.
    const woods = wood >= 0.19 && answers('woods', true);
    const where =
      wood >= 0.42 && open >= 0.42
        ? 'through woodland and open country'
        : wood >= 0.42
          ? open >= 0.19 ? 'through woodland, with some open country' : 'through woodland'
          : open >= 0.42
            ? wood >= 0.19 ? 'across open country, with some woodland' : 'across open country'
            : 'through a mix of woodland and open country';
    out.push(sentence(woods, `${outing()} ${where}`));
    saidCountry = true;
  } else {
    const paths = off >= 0.9 ? 'on paths nearly all the way' : off >= 0.72 ? 'mostly on paths' : off >= 0.5 ? 'on paths and lanes' : 'mostly on lanes and streets';
    out.push(sentence(false, `${outing()} ${paths}`));
    saidPaths = true;
  }
  if (met.has('summit') && !answered.has('summit')) {
    const top = ctx.highlights.filter(isTop).sort((x, y) => (y.dominance ?? 0) - (x.dominance ?? 0))[0];
    if (top) {
      said.add(top.id);
      out.push(sentence(answers('summit', true), `it goes over the top of ${top.name}`));
    }
  }

  // Where the effort comes.
  // (Only where there is enough of it to plan a day round: a rise nobody would notice needs no placing.)
  const climb = r.profile && !r.laps && effort !== 'flat' && effort !== 'gentle' ? mainClimb(r.profile) : null;
  if (climb && climb.gain >= 80 && climb.gain >= 0.6 * climb.total) {
    const mid = (climb.from + climb.to) / 2 / L;
    const when = mid < 0.38 ? 'comes early' : mid > 0.62 ? 'comes near the end' : 'comes around halfway';
    const top = ctx.highlights.filter((h) => h.name && (h.kind === 'peak' || h.kind === 'viewpoint') && Math.abs(h.at - climb.to) <= Math.max(250, 0.04 * L)).sort((x, y) => fameOf(y) - fameOf(x))[0];
    // (Not named again if it is what the walk was said to be for.)
    out.push(`The main climb ${when}${top && !said.has(top.id) ? `, up to ${top.name}` : ''}.`);
  } else if (climb && rate >= 25) {
    out.push('The climbing comes in stages.');
  }
  if (oneWay && r.endStop) {
    // The ride need not come back to the very start: say so where there is a walk worth mentioning.
    const onFoot = r.transit?.services[0]?.journeys[0]?.walkAfter ?? 0;
    const setDown = onFoot >= 8 ? `, to about ${Math.round(onFoot / 5) * 5} minutes' walk from where you started` : '';
    out.push(`It's one way: you finish at ${r.endStop.name} and ride back${setDown}.`);
  }

  // The country it goes through, and what is underfoot.
  const names = !followsWater ? (r.waters ?? []).slice(0, 2).map((w) => theRiver(w.name)) : [];
  const beside = `beside ${names.length ? list(names) : 'water'}`;
  const wetShare = followsWater ? 0 : wet;
  const wantsWater = met.has('water') && !followsWater;
  const kinds = saidCountry
    ? []
    : ([
        [wood, 'woodland', 'through woodland'],
        [open, 'open country', 'across open country'],
      ] as [number, string, string][])
        .filter(([f]) => f >= 0.19)
        .sort((x, y) => y[0] - x[0]);
  const hasWater = wetShare >= 0.19 || wantsWater;
  const share = (f: number) => (f >= 0.85 ? 'nearly all' : f >= 0.62 ? 'most' : f >= 0.42 ? 'about half' : 'part');
  let country = '';
  // Whether it can take "mostly on paths" after a comma (a phrase can; a sentence with its own verb reads better with its own).
  let phrase = false;
  if (hasWater && (!kinds.length || wetShare > kinds[0][0])) {
    country = `${share(wetShare)} of it is ${beside}${kinds.length ? `, with some ${kinds[0][1]}` : ''}`;
  } else if (land && !saidLand && !saidCountry) {
    // The walk was said to be for somewhere else, but this is the country it gets there by.
    country = `${share(land.length / L)} of it is ${acrossLand(land.name)}${land2 ? ` and ${acrossLand(land2.name)}` : ''}${hasWater ? `, with a stretch ${beside}` : ''}`;
  } else if (kinds.length >= 2) {
    country = kinds[0][0] >= 0.62 ? `mostly ${kinds[0][1]}, with some ${kinds[1][1]}` : `a mix of ${kinds[0][1]} and ${kinds[1][1]}`;
    phrase = true;
    if (hasWater) country += ` with a stretch ${beside}`;
  } else if (kinds.length === 1) {
    country = `${share(kinds[0][0])} of it is ${kinds[0][2]}${hasWater ? `, with a stretch ${beside}` : ''}`;
  }
  const wished = (hasWater && answers('water', wantsWater)) || (!saidCountry && wood >= 0.19 && answers('woods', true));
  const paths = saidPaths || (run && r.ground && off < 0.72) ? '' : off >= 0.9 ? 'on paths nearly all the way' : off >= 0.72 ? 'mostly on paths' : '';
  if (country && paths && !wished) out.push(phrase ? `${cap(country)}, ${paths}.` : `${cap(country)}, and it's ${paths}.`);
  else {
    if (country) out.push(sentence(wished, country));
    if (paths) out.push(`It's ${paths}.`);
  }
  if (!saidPaths && !(run && r.ground) && off < 0.72) out.push(off >= 0.5 ? 'A bit over half is on paths; the rest is lanes and streets.' : "There aren't many paths here, so a lot of it is on lanes and streets.");

  // History asked for, and not already named as where the walk goes.
  if (met.has('history') && !answered.has('history')) {
    const old = ctx.highlights
      .filter((h) => isOld(h) && !said.has(h.id))
      .sort((x, y) => interestOf(y) - interestOf(x))
      .filter((h, i, all) => all.findIndex((o) => o.name === h.name) === i)
      .slice(0, 3)
      .sort((x, y) => x.at - y.at);
    if (old.length) {
      for (const h of old) said.add(h.id);
      answers('history', true);
      out.push(`There's history on the way: ${list(old.map((h) => plain(h.name!)))}.`);
    }
  }

  // What else is worth knowing before setting off.
  const trail = r.trails[0] && r.trails[0].length >= 0.29 * L ? r.trails[0] : null;
  if (trail) out.push(`${cap(share(trail.length / L))} of it follows ${trailName(trail.name)}.`);
  if (r.byKind.road >= 0.06 * L) out.push('One stretch is along a busier road.');
  if (r.laps) out.push(`It's ${NUMBER[r.laps] ?? r.laps} laps of one circuit, so you pass your start each time round and can stop a lap early.`);
  else if (!oneWay && r.repeated >= 0.2 * L) out.push('Part of it is out and back on the same path.');
  if (run) {
    // What a runner asks first: what is underfoot, and what will break the stride.
    const g = r.ground;
    if (g) {
      const firm = (g.hard + g.firm) / L;
      if (firm >= 0.85) out.push('Firm underfoot nearly all the way: tarmac, paving and made paths.');
      else if (g.rough >= 0.1 * L) out.push('Some of it is rough going: mud, sand or rock.');
      else if (firm < 0.19) out.push('Soft underfoot nearly all the way: earth and grass.');
      else out.push(`${cap(share(firm))} of it is on tarmac or firm paths, the rest on earth and grass.`);
    }
    const stiles = r.stiles ?? 0;
    const gates = r.gates ?? 0;
    const steps = (r.steps ?? 0) >= 30;
    if (!stiles && !gates && !steps) out.push('Nothing on the map to break your stride: no stiles, kissing gates or flights of steps.');
    else {
      const what = [stiles ? `${NUMBER[stiles] ?? stiles} stile${stiles === 1 ? '' : 's'}` : '', gates ? `${NUMBER[gates] ?? gates} kissing gate${gates === 1 ? '' : 's'}` : '', steps ? 'some steps' : ''].filter(Boolean);
      out.push(`Expect to slow down for ${list(what)}.`);
    }
    if (r.lit !== undefined) {
      const lit = shareWord(r.lit / L);
      out.push(lit ? `${cap(lit)} of it is recorded as lit.` : 'Little of it is recorded as lit, though that may be a gap in the map rather than a dark street.');
    }
  }

  // What else it passes: places someone might be glad to have seen, not every name on the map.
  const sofar = out.join(' ');
  const also = r.highlights
    .filter((h) => h.name && !said.has(h.id) && !isRefreshment(h.kind) && h.kind !== 'shop' && interestOf(h) >= 0.5 && h.id !== r.refreshment?.id && !sofar.includes(h.name))
    .filter((h) => !NOT_A_SIGHT.test(h.name!) && !(h.kind === 'water' && !h.box) && !NOT_PASSED.test(h.name!))
    .sort((x, y) => interestOf(y) - interestOf(x))
    // A place mapped twice (the gorge and its waterfall, both "Gordale Scar") is named once.
    .filter((h, i, all) => all.findIndex((o) => o.name === h.name) === i)
    .slice(0, 3)
    .sort((x, y) => x.at - y.at)
    .map((h) => plain(h.name!));
  if (also.length) out.push(`You ${said.size || lake ? 'also pass' : 'pass'} ${list(also)}.`);

  // Somewhere to stop.
  const stop = r.refreshment;
  if (stop?.name) {
    const f = stop.at / L;
    const where = f < 0.45 ? 'before halfway' : f < 0.6 ? 'about halfway' : f < 0.74 ? `about two-thirds of the way ${oneWay ? 'along' : 'round'}` : 'near the end';
    const past = pubPast(stop);
    answers('oldpub', isOldPub(stop));
    out.push(past ? `${stop.name} is ${where}, for a break: ${past}.` : `${stop.name} is ${where}, for a break.`);
  } else if (oneWay && r.atFinish?.length) {
    out.push("There's somewhere to eat or drink at the finish.");
  }

  // A historic pub asked for: one the walk passes that is not the stop, if the stop is not one or this is the better.
  if (met.has('oldpub')) {
    const bar = answered.has('oldpub') ? Math.max(0.55, stop ? pastOf(stop) + 0.15 : 0) : 0;
    const pub = ctx.highlights.filter((h) => isOldPub(h) && h.id !== stop?.id && h.name !== stop?.name && pastOf(h) >= bar).sort((x, y) => pastOf(y) - pastOf(x))[0];
    const past = pub && pubPast(pub);
    if (pub && past) {
      out.push(`You ${answered.has('oldpub') ? 'also pass' : 'pass'} ${pub.name}: ${past}.`);
      answers('oldpub', true);
    }
  }

  // How it stands among the walks offered with it.
  const others = set.filter((o) => o.id !== r.id);
  if (others.length >= 2) {
    const steep = (o: RouteResult) => o.ascent / Math.max(1, o.length);
    const wetOf = (o: RouteResult) => ((o.scenic?.water ?? 0) + (o.scenic?.coast ?? 0)) / Math.max(1, o.length);
    const offRoad = (o: RouteResult) => (o.byKind.path + o.byKind.track) / Math.max(1, o.length);
    const most = (f: (o: RouteResult) => number, by: number) => f(r) >= Math.max(...others.map(f)) + by;
    const least = (f: (o: RouteResult) => number, by: number) => f(r) <= Math.min(...others.map(f)) - by;
    const is: string[] = [];
    if (r.easier || (least(steep, 0.008) && steep(r) <= 0.75 * Math.min(...others.map(steep)))) is.push('the gentlest');
    else if (most(steep, 0.008) && steep(r) >= 1.25 * Math.max(...others.map(steep))) is.push('the hilliest');
    const wettest = most(wetOf, 0.1) && wetOf(r) >= 0.25;
    if (most(offRoad, 0.08)) is.push('the most off-road');
    const firmness = (o: RouteResult) => (o.ground ? (o.ground.hard + o.ground.firm) / Math.max(1, o.length) : 0);
    if (run && most(firmness, 0.12)) is.push('the firmest underfoot');
    const all = `the ${NUMBER[set.length] ?? set.length} ${go}s found here`;
    // "The gentlest of the three walks found here, with the most time by water."
    const marks = is.slice(0, wettest ? 1 : 2);
    if (marks.length) out.push(`${cap(list(marks))} of ${all}${wettest ? ', with the most time by water' : ''}.`);
    else if (wettest) out.push(`Of ${all}, this one has the most time by water.`);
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
