import { describe, expect, it } from 'vitest';
import { directionLean, finerLean, finerReason, turnRound } from '../src/engine/direction';
import { Elevation, highGround, profileOf, valleyFloor, type Profile } from '../src/engine/elevation';
import { fastDist } from '../src/engine/geo';
import { Graph } from '../src/engine/graph';
import { gentleLimit } from '../src/engine/planner';
import { classifyWay } from '../src/engine/profile';
import { joinWalks, shortestPath, walkStats } from '../src/engine/route';
import { fameOf, generateLoops, interestOf, rateWalk, scoreTerms, type Candidate } from '../src/engine/suggest';
import { reverseRoute } from '../src/ui/reverse';
import type { RouteResult } from '../src/engine/planner';
import type { OsmWay, Poi } from '../src/engine/types';

/** A flat patch of country measured in metres east and north of a corner, to draw test maps on. */
const LAT0 = 54;
const LON0 = -3;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];

/** Paths through the given points (as [x, y] metres); points with the same coordinates are the same junction. */
function country(
  lines: [number, number][][],
  pois: Poi[],
  tags: Record<string, string> = { highway: 'path', designation: 'public_footpath' },
  wet = 0,
  /** Lines from this one on are for paying visitors only. */
  paidFrom = Infinity,
): Graph {
  const ids = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${x},${y}`;
    if (!ids.has(k)) ids.set(k, ids.size + 1);
    return ids.get(k)!;
  };
  const ways: OsmWay[] = lines.map((line, i) => ({
    id: i + 1,
    nodes: line.map(([x, y]) => node(x, y)),
    coords: line.flatMap(([x, y]) => at(x, y)),
    tags: i >= paidFrom ? { highway: 'path', access: 'customers' } : tags,
    // The first `wet` lines run beside water all the way (see scenic.ts: one digit a point).
    scenic: i < wet ? '1'.repeat(line.length) : undefined,
  }));
  return Graph.build(ways, [], pois);
}

/**
 * A tarn with a path round it, inside a bigger square of paths joined to it at
 * the corners; and a summit at the end of a short dead-end path off the south side.
 */
function tarnAndSummit(): { g: Graph; start: number; summit: Poi } {
  const [sLat, sLon] = at(1000, -250);
  const summit: Poi = { id: 'peak', kind: 'peak', lat: sLat, lon: sLon, name: 'Test Pike', ele: 600, info: { wikipedia: 'en:Test Pike' } };
  const [bs, bw] = at(600, 600);
  const [bn, be] = at(1400, 1400);
  const tarn: Poi = { id: 'tarn', kind: 'water', lat: (bs + bn) / 2, lon: (bw + be) / 2, name: 'Test Tarn', box: [bs, bw, bn, be] };
  const g = country(
    [
      // Round the tarn.
      [[500, 500], [1000, 500], [1500, 500]],
      [[1500, 500], [1500, 1000], [1500, 1500]],
      [[1500, 1500], [1000, 1500], [500, 1500]],
      [[500, 1500], [500, 1000], [500, 500]],
      // The outer square, with the foot of the summit path half way along its south side.
      [[0, 0], [1000, 0], [2000, 0]],
      [[2000, 0], [2000, 2000]],
      [[2000, 2000], [0, 2000]],
      [[0, 2000], [0, 0]],
      // Corner to corner.
      [[0, 0], [500, 500]],
      [[2000, 0], [1500, 500]],
      [[2000, 2000], [1500, 1500]],
      [[0, 2000], [500, 1500]],
      // Up to the summit and no further.
      [[1000, 0], [1000, -250]],
    ],
    [summit, tarn],
    undefined,
    4,
  );
  const [lat, lon] = at(0, 0);
  return { g, start: g.snap({ lat, lon }, 50)!.vertex, summit };
}

const passes = (c: Candidate, x: number, y: number, within = 30) => {
  const [lat, lon] = at(x, y);
  for (let i = 0; i < c.coords.length; i += 2) if (fastDist(lat, lon, c.coords[i], c.coords[i + 1]) <= within) return true;
  return false;
};

describe('going to what a walk is for', () => {
  const D = 6200;
  const { g, start, summit } = tarnAndSummit();
  const cands = generateLoops(g, start, D);
  const upTop = (c: Candidate) => c.highlights.some((h) => h.id === summit.id);

  it('goes up to a famous summit that the walk would otherwise pass the foot of', () => {
    expect(cands.some(upTop)).toBe(true);
    // Up and back is 500 m more, which there is room for: no walk goes by without.
    const byTheFoot = cands.filter((c) => passes(c, 1000, 0));
    expect(byTheFoot.length).toBeGreaterThan(0);
    expect(byTheFoot.every(upTop)).toBe(true);
    // Walks that go nowhere near it are left alone.
    expect(cands.some((c) => !upTop(c))).toBe(true);
    // The way up is walked twice, and that is kept, not trimmed off as a mistake.
    expect(cands.filter(upTop).every((c) => c.stats.repeated >= 240)).toBe(true);
  });

  it('counts the best thing on a walk for more than one of many', () => {
    const withIt = cands.find(upTop)!;
    const without = cands.find((c) => !upTop(c))!;
    expect(scoreTerms(withIt, D).headline).toBeGreaterThan(0.05);
    expect(scoreTerms(without, D).headline).toBe(0);
    // Something on the doorstep is not where the walk goes.
    const atStart = { ...withIt, highlights: withIt.highlights.map((h) => ({ ...h, at: 50 })) };
    expect(scoreTerms(atStart, D).headline).toBe(0);
  });

  it('offers a walk once round the tarn', () => {
    const round = cands.filter((c) => passes(c, 1000, 500) && passes(c, 1500, 1000) && passes(c, 1000, 1500) && passes(c, 500, 1000));
    expect(round.length).toBeGreaterThan(0);
  });
});

describe('what counts as somewhere to go', () => {
  it('tells the top of a mountain from the shoulders on the way up it', () => {
    const peak = (id: string, x: number, ele: number, article = true): Poi => {
      const [lat, lon] = at(x, 0);
      return { id, kind: 'peak', lat, lon, name: id, ele, info: article ? { wikipedia: `en:${id}` } : undefined };
    };
    // A mountain, a shoulder 800 m from its top, and a hillock 6 km off that nobody has written about.
    const g = country([[[0, 0], [100, 0]]], [peak('top', 0, 950), peak('shoulder', 800, 890), peak('hillock', 6000, 310, false)]);
    const [top, shoulder, hillock] = ['top', 'shoulder', 'hillock'].map((id) => g.pois.find((p) => p.id === id)!);
    expect(shoulder.dominance).toBeGreaterThan(700);
    expect(shoulder.dominance).toBeLessThan(900);
    expect(top.dominance).toBeGreaterThan(5000);
    expect(fameOf(top)).toBeGreaterThan(fameOf(shoulder) + 0.2);
    // Standing alone does not make a hillock a destination.
    expect(fameOf(hillock)).toBe(interestOf(hillock));
    expect(fameOf(hillock)).toBeLessThan(0.85);
  });

  it('counts a landmark with an article, but not a village with one', () => {
    const base = { id: 'x', lat: LAT0, lon: LON0, name: 'Somewhere', info: { wikipedia: 'en:Somewhere' } };
    expect(fameOf({ ...base, kind: 'place', place: 'locality' })).toBeGreaterThan(0.85);
    expect(fameOf({ ...base, kind: 'place', place: 'village' })).toBe(0);
    expect(fameOf({ ...base, kind: 'place', place: 'locality', info: undefined })).toBe(0);
    expect(fameOf({ ...base, kind: 'attraction' })).toBeGreaterThan(0.85);
    expect(fameOf({ ...base, kind: 'attraction', info: undefined })).toBeLessThan(0.85);
    // Anyone can mark a viewpoint.
    expect(fameOf({ ...base, kind: 'viewpoint', info: undefined })).toBeLessThan(0.85);
  });
});

describe('paths for paying visitors', () => {
  it('are allowed, marked, and a little less liked than a public path', () => {
    const trail = classifyWay({ highway: 'path', access: 'customers' }, false)!;
    expect(trail.paid).toBe(true);
    expect(trail.rightOfWay).toBe(false);
    expect(trail.factor).toBeGreaterThan(classifyWay({ highway: 'path' }, false)!.factor);
    expect(classifyWay({ highway: 'footway', foot: 'customers' }, false)!.paid).toBe(true);
    // A public footpath through the same grounds is simply a footpath.
    expect(classifyWay({ highway: 'path', access: 'customers', designation: 'public_footpath' }, false)!.paid).toBe(false);
    expect(classifyWay({ highway: 'path', access: 'customers', foot: 'yes' }, false)!.paid).toBe(false);
    // Drives and yards for customers stay out of bounds, and private is still private.
    expect(classifyWay({ highway: 'service', access: 'customers' }, false)).toBeNull();
    expect(classifyWay({ highway: 'track', access: 'customers' }, false)).toBeNull();
    expect(classifyWay({ highway: 'path', access: 'private' }, false)).toBeNull();
    expect(classifyWay({ highway: 'path', access: 'customers', foot: 'no' }, false)).toBeNull();
  });

  it('are added up along a walk', () => {
    const g = country([[[0, 0], [400, 0]]], [], { highway: 'path', access: 'customers' });
    const a = g.snap({ lat: at(0, 0)[0], lon: at(0, 0)[1] }, 50)!.vertex;
    const b = g.snap({ lat: at(400, 0)[0], lon: at(400, 0)[1] }, 50)!.vertex;
    const edge = g.adj[a][0];
    const stats = walkStats(g, { vertices: [a, b], edges: [edge] });
    expect(stats.paid).toBeCloseTo(400, -1);
  });
});

/** A square of paths with corners at 0 and 1500 m, each side in three pieces so that there are junctions to turn at. */
const square = (): [number, number][][] => {
  const out: [number, number][][] = [];
  const corners: [number, number][] = [[0, 0], [1500, 0], [1500, 1500], [0, 1500], [0, 0]];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[i + 1];
    for (let k = 0; k < 3; k++) out.push([[ax + ((bx - ax) * k) / 3, ay + ((by - ay) * k) / 3], [ax + ((bx - ax) * (k + 1)) / 3, ay + ((by - ay) * (k + 1)) / 3]]);
  }
  return out;
};

/** Something to walk to at the far corner of the square. */
const knott = (): Poi => {
  const [lat, lon] = at(1500, 1500);
  return { id: 'knott', kind: 'peak', lat, lon, name: 'Far Knott', ele: 400 };
};

describe('grounds you pay to go into', () => {
  const vertex = (g: Graph, x: number, y: number) => {
    const [lat, lon] = at(x, y);
    return g.snap({ lat, lon }, 20)!.vertex;
  };

  it('are walked round, not through', () => {
    // A square of public paths, and a ruin's own path cutting the corner from (500, 0) to (0, 500).
    const g = country([...square(), [[500, 0], [0, 500]]], [knott()], undefined, 0, 12);
    const a = vertex(g, 500, 0);
    const b = vertex(g, 0, 500);
    const round = walkStats(g, shortestPath(g, a, b)!);
    expect(round.paid).toBe(0);
    expect(round.length).toBeGreaterThan(990);
    // Someone who has paid to be there takes the short way.
    g.paidOpen = true;
    expect(walkStats(g, shortestPath(g, a, b)!).paid).toBeGreaterThan(700);
    g.paidOpen = false;
    // And no suggested walk uses it: there is not enough of it to be a trail in its own right.
    const cands = generateLoops(g, vertex(g, 0, 0), 6000);
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.every((c) => c.stats.paid === 0)).toBe(true);
  });

  it('are seen from the public path outside', () => {
    // An abbey 60 m inside its grounds: 20 m from its own path, 60 m from the public one.
    const [lat, lon] = at(750, 60);
    const abbey: Poi = { id: 'abbey', kind: 'historic', sub: 'abbey', lat, lon, name: 'Test Abbey', info: { wikipedia: 'en:Test Abbey' } };
    const g = country([...square(), [[700, 0], [700, 80], [800, 80], [800, 0]]], [abbey], undefined, 0, 12);
    const cands = generateLoops(g, vertex(g, 1500, 1500), 6000);
    const seen = cands.filter((c) => c.highlights.some((h) => h.id === 'abbey'));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((c) => c.stats.paid === 0)).toBe(true);
  });

  it('are where the walk goes when the trail itself is what you pay for', () => {
    // A circuit of which the far half is a paying trail, and no other way round.
    const g = country(square(), [knott()], undefined, 0, 4);
    const cands = generateLoops(g, vertex(g, 500, 0), 6000);
    const trail = cands.filter((c) => c.shape === 'loop');
    expect(trail.length).toBeGreaterThan(0);
    expect(trail.every((c) => c.stats.paid >= 0.3 * c.stats.length)).toBe(true);
    // Left as it was found.
    expect(g.paidOpen).toBe(false);
  });
});

describe('which way round', () => {
  /** Once round the square from (0, 0), by (1500, 0) first, with each side of the given kind. */
  const round = (sides: Record<string, string>[], pois: Poi[] = []): { g: Graph; c: Candidate } => {
    const ids = new Map<string, number>();
    const node = (x: number, y: number) => {
      const k = `${Math.round(x)},${Math.round(y)}`;
      if (!ids.has(k)) ids.set(k, ids.size + 1);
      return ids.get(k)!;
    };
    const ways: OsmWay[] = square().map((line, i) => ({
      id: i + 1,
      nodes: line.map(([x, y]) => node(x, y)),
      coords: line.flatMap(([x, y]) => at(x, y)),
      tags: sides[Math.floor(i / 3)],
    }));
    const g = Graph.build(ways, [], pois);
    const v = (x: number, y: number) => {
      const [lat, lon] = at(x, y);
      return g.snap({ lat, lon }, 20)!.vertex;
    };
    const corners = [v(0, 0), v(1500, 0), v(1500, 1500), v(0, 1500), v(0, 0)];
    // Corner to corner the straight side is the shortest way, whatever it is made of.
    const walk = joinWalks(...[0, 1, 2, 3].map((i) => shortestPath(g, corners[i], corners[i + 1])!));
    return { g, c: rateWalk(g, walk, 6000, 'loop')! };
  };
  const path = { highway: 'path', designation: 'public_footpath' };
  /** Heights along a 6 km walk, given as [metres along, height] corners. */
  const heights = (c: Candidate, corners: [number, number][]): Profile => {
    const dist: number[] = [];
    const ele: number[] = [];
    for (let d = 0; d <= c.stats.length; d += 30) {
      let i = 0;
      while (i + 2 < corners.length && corners[i + 1][0] <= d) i++;
      const [d0, h0] = corners[i];
      const [d1, h1] = corners[i + 1];
      dist.push(d);
      ele.push(h0 + ((h1 - h0) * Math.max(0, Math.min(1, (d - d0) / (d1 - d0)))));
    }
    return { pts: [], dist, ele, ascent: 300, descent: 300, min: 100, max: 400 };
  };

  it('goes up the steep side and down the easy one', () => {
    const { g, c } = round([path, path, path, path]);
    // 300 m up in the first kilometre, then four and a half kilometres back down.
    c.profile = heights(c, [[0, 100], [1000, 400], [1500, 400], [6000, 100]]);
    const up = directionLean(g, c).steep;
    expect(up).toBeGreaterThan(0.05);
    turnRound(c);
    expect(directionLean(g, c).steep).toBeCloseTo(-up, 5);
  });

  it('climbs rough ground and does not come down it', () => {
    const { g, c } = round([{ highway: 'path', sac_scale: 'demanding_mountain_hiking' }, path, path, path]);
    // The same climb either way: only where the rough ground lies tells them apart.
    c.profile = heights(c, [[0, 100], [1500, 250], [3000, 400], [4500, 250], [6000, 100]]);
    const lean = directionLean(g, c);
    expect(lean.rough).toBeGreaterThan(0.1);
    expect(lean.steep).toBe(0);
    turnRound(c);
    expect(directionLean(g, c).rough).toBeLessThan(-0.1);
  });

  it('gets the road done first, and keeps the best till later', () => {
    const [lat, lon] = at(1500, 1000);
    const pike: Poi = { id: 'pike', kind: 'peak', lat, lon, name: 'Test Pike', ele: 600, info: { wikipedia: 'en:Test Pike' } };
    // (A minor road through a village, no pavement: anything busier or faster and the router would sooner walk the other three sides.)
    const { g, c } = round([{ highway: 'tertiary', maxspeed: '30 mph', sidewalk: 'no' }, path, path, path], [pike]);
    const lean = directionLean(g, c);
    expect(lean.roads).toBeGreaterThan(0.03);
    // The pike comes a little before half way, which counts a little against this way round.
    expect(lean.goal).toBeLessThan(0);
    expect(lean.goal).toBeGreaterThan(-0.03);
    turnRound(c);
    expect(directionLean(g, c).roads).toBeLessThan(-0.03);
    expect(directionLean(g, c).goal).toBeCloseTo(-lean.goal, 5);
    // Turned round, the walk is the same ground in the other order.
    const again = { ...c, coords: [...c.coords], highlights: c.highlights.map((h) => ({ ...h })) };
    turnRound(c);
    turnRound(c);
    expect(c.coords).toEqual(again.coords);
    expect(c.highlights.map((h) => Math.round(h.at))).toEqual(again.highlights.map((h) => Math.round(h.at)));
    expect(c.highlights.find((h) => h.id === 'pike')!.at).toBeGreaterThan(0.5 * c.stats.length);
  });

  it('always has something to choose by, where the weightier reasons leave nothing in it', () => {
    // A gentle rise over the first two kilometres and a long easy way back down: nothing steep, nothing rough, no road.
    const { g, c } = round([path, path, path, path]);
    c.profile = heights(c, [[0, 100], [2000, 220], [6000, 100]]);
    const main = directionLean(g, c);
    expect(Math.abs(main.steep) + Math.abs(main.rough) + Math.abs(main.goal) + Math.abs(main.roads)).toBe(0);
    const finer = finerLean(g, c);
    expect(finer.climb).toBeGreaterThan(0.35);
    expect(finerReason('climb', finer.climb)).toBe("the climbing is over sooner, while you're fresh, and the easier going is left to finish on");
    turnRound(c);
    expect(finerLean(g, c).climb).toBeCloseTo(-finer.climb, 5);
    // Less in it, and it is said more softly.
    c.profile = heights(c, [[0, 100], [2800, 220], [6000, 100]]);
    expect(finerLean(g, c).climb).toBeCloseTo(-finerLean(g, (turnRound(c), c)).climb, 5);
    turnRound(c);
    const slight = finerLean(g, c).climb;
    expect(slight).toBeGreaterThan(0);
    expect(slight).toBeLessThan(0.35);
    expect(finerReason('climb', slight)).toBe("a little more of the climbing comes early, while you're fresh");
    // Level ground says nothing either way.
    c.profile = heights(c, [[0, 100], [6000, 100]]);
    expect(finerLean(g, c).climb).toBe(0);
  });

  it('keeps the sights for later when nothing else decides', () => {
    const [lat, lon] = at(500, 1500);
    const mill: Poi = { id: 'mill', kind: 'historic', sub: 'watermill', lat, lon, name: 'Old Mill', info: { wikipedia: 'en:Old Mill' } };
    const { g, c } = round([path, path, path, path], [mill]);
    // The mill is on the third side, two-thirds of the way round.
    expect(c.highlights.find((h) => h.id === 'mill')!.at).toBeGreaterThan(0.5 * c.stats.length);
    const finer = finerLean(g, c);
    expect(finer.sights).toBeGreaterThan(0);
    turnRound(c);
    expect(finerLean(g, c).sights).toBeCloseTo(-finer.sights, 5);
    expect(finerReason('sights', 0.8)).toBe('the best of what there is to see is kept for the second half');
    expect(finerReason('water', 0.8, 'River Esk')).toBe('the stretch beside the River Esk is kept for later');
    expect(finerReason('water', 0.2)).toBe('a little more of the time beside the water comes later on');
    expect(finerReason('noise', 0.8)).toBe('the noisier, less pleasant stretch is got out of the way early');
  });

  it('can be reversed by hand, and the place for a break moves with it', () => {
    const place = (id: string, kind: Poi['kind'], along: number) => ({ id, kind, lat: 54, lon: -3, name: id, at: along });
    const r = {
      id: 'r1', title: 'Round', shape: 'loop', coords: [54, -3, 54.01, -3, 54.01, -2.99, 54, -3], length: 10000, minutes: 150, ascent: 300, descent: 280,
      profile: { dist: [0, 5000, 10000], ele: [100, 400, 120] },
      highlights: [place('The Early Arms', 'pub', 2000), place('Top', 'peak', 5000), place('The Late Café', 'cafe', 6500)],
      refreshment: place('The Late Café', 'cafe', 6500), start: { lat: 54, lon: -3 }, end: { lat: 54, lon: -3 },
      atFinish: [], direction: 'Top comes in the second half',
    } as unknown as RouteResult;
    const back = reverseRoute(r, 4.5);
    expect(back.coords.slice(0, 4)).toEqual([54, -3, 54.01, -2.99]);
    expect(back.highlights.map((h) => [h.name, h.at])).toEqual([['The Late Café', 3500], ['Top', 5000], ['The Early Arms', 8000]]);
    expect(back.profile).toEqual({ dist: [0, 5000, 10000], ele: [120, 400, 100] });
    expect([back.ascent, back.descent]).toEqual([280, 300]);
    // The café still falls where a break is wanted (3.5 km of 10); the pub, at 8 km, would not have.
    expect(back.refreshment?.name).toBe('The Late Café');
    expect(back.direction).toBeUndefined();
    // A circuit ends where it began, so what is near the finish still holds.
    expect(back.atFinish).toEqual([]);
    // One whose stop would now come in the first quarter of an hour hands over to another.
    const early = reverseRoute({ ...r, refreshment: place('The Late Café', 'cafe', 9000), highlights: [place('The Early Arms', 'pub', 4000), place('The Late Café', 'cafe', 9000)] } as unknown as RouteResult, 4.5);
    expect(early.refreshment?.name).toBe('The Early Arms');
  });
});

describe('high ground', () => {
  /** Every height tile the same: sea level on its west half, a 200 m plateau on its east half. */
  const stepped = () => {
    const data = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < 256 * 256; i++) {
      const h = i % 256 < 128 ? 0 : 200;
      data[4 * i] = Math.floor((h + 32768) / 256);
      data[4 * i + 1] = (h + 32768) % 256;
      data[4 * i + 3] = 255;
    }
    return new Elevation(async () => ({ width: 256, height: 256, data }));
  };
  // Tile 2013 at zoom 12 runs from 3.0762°W to 2.9883°W: about 5.7 km at this latitude.
  const west = (2013 / 4096) * 360 - 180;
  const east = (2014 / 4096) * 360 - 180;
  const line = [54.0, west + 0.001, 54.0, east - 0.001];
  const box = { south: 53.99, west, north: 54.01, east };

  it('is ground well above the lowest ground nearby, not simply ground that is high', async () => {
    const elev = stepped();
    const prof = (await profileOf(elev, line))!;
    expect(prof.max).toBeGreaterThan(190);
    // Looking 600 m around: the edges of the plateau stand above the low ground, its middle does not.
    const floor = (await valleyFloor(elev, box, 600, 150))!;
    const mid = (west + east) / 2;
    expect(floor(54.0, mid + 0.003)).toBeLessThan(20);
    expect(floor(54.0, mid + (east - mid) / 2)).toBeGreaterThan(180);
    const high = highGround(prof, floor);
    expect(high).toBeGreaterThan(800);
    expect(high).toBeLessThan(1700);
  });

  it('is nowhere on flat country', async () => {
    const data = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 128;
      data[i + 1] = 100;
      data[i + 3] = 255;
    }
    const elev = new Elevation(async () => ({ width: 256, height: 256, data }));
    const floor = (await valleyFloor(elev, box))!;
    expect(highGround((await profileOf(elev, line))!, floor)).toBe(0);
  });

  it('counts as open country in the score, but not on a road', async () => {
    const { g, start } = tarnAndSummit();
    const c = generateLoops(g, start, 6200)[0];
    const plain = scoreTerms(c, 5500).scenery;
    const lifted: Candidate = { ...c, stats: { ...c.stats, scenic: { ...c.stats.scenic, high: c.stats.length } } };
    expect(scoreTerms(lifted, 5500).scenery).toBeGreaterThan(plain + 0.05);
    const tarmac: Candidate = { ...lifted, stats: { ...lifted.stats, byKind: { path: 0, track: 0, lane: 0, road: c.stats.length } } };
    expect(scoreTerms(tarmac, 5500).scenery).toBeCloseTo(plain, 5);
  });
});

describe('a gentle option', () => {
  it('is wanted when every walk on offer is hilly, and what counts as gentle depends on the rest', () => {
    // Metres climbed per kilometre for each walk on offer: first an easy walk is looked for,
    // and failing that one with about half the climb of the rest.
    expect(gentleLimit([50, 60, 44, 75])).toEqual([25, 0.55 * 60]);
    expect(gentleLimit([36, 38, 40, 37]).map(Math.round)).toEqual([21]);
    // One of them is fairly gentle already, but none is easy.
    expect(gentleLimit([87, 36, 113, 94])).toEqual([25]);
    // One of them is easy already.
    expect(gentleLimit([50, 60, 20, 75])).toEqual([]);
    // Rolling country: nothing here needs an easier alternative.
    expect(gentleLimit([25, 30, 32, 28])).toEqual([]);
    expect(gentleLimit([15, 18, 20, 12])).toEqual([]);
  });
});
