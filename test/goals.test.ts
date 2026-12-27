import { describe, expect, it } from 'vitest';
import { Elevation, highGround, profileOf, valleyFloor } from '../src/engine/elevation';
import { fastDist } from '../src/engine/geo';
import { Graph } from '../src/engine/graph';
import { gentleLimit } from '../src/engine/planner';
import { classifyWay } from '../src/engine/profile';
import { shortestPath, walkStats } from '../src/engine/route';
import { fameOf, generateLoops, interestOf, scoreTerms, type Candidate } from '../src/engine/suggest';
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
