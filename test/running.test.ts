/** Going at a run: what changes underfoot, in the timing, in what is said, and in what a watch is given. */
import { afterEach, describe, expect, it } from 'vitest';
import { gradeOf, walkingMinutes } from '../src/engine/elevation';
import { Graph } from '../src/engine/graph';
import { markBarriers, parseOverpass } from '../src/engine/osm';
import { classifyWay, groundOf, litOf, setGoing } from '../src/engine/profile';
import type { RouteResult } from '../src/engine/planner';
import { shortestPath, walkStats } from '../src/engine/route';
import { generateLoops, lapsOf, scoreTerms } from '../src/engine/suggest';
import type { Turn } from '../src/engine/turns';
import type { OsmWay } from '../src/engine/types';
import { rideAdvice, whyWalk } from '../src/engine/why';
import { fmtDuration, fmtPace, kinds } from '../src/ui/format';
import { cuesOf, toGpx, toTcx } from '../src/ui/gpx';
import { Guide, spokenTime, writtenDirections } from '../src/ui/guide';
import { readShareLink, shareLink } from '../src/ui/share';
import { runPaces } from '../src/ui/state';
import { loadGraph } from './helpers';

// Who routes are for is set for each search: put it back after every test.
afterEach(() => void setGoing());

const LAT0 = 54;
const LON0 = -3;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];
/** A map of the given lines ([x, y] in metres), each with its own tags and, perhaps, stiles at some of its points. */
function map(lines: { pts: [number, number][]; tags: Record<string, string>; stiles?: number[]; gates?: number[] }[]): Graph {
  const ids = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${x},${y}`;
    if (!ids.has(k)) ids.set(k, ids.size + 1);
    return ids.get(k)!;
  };
  const ways: OsmWay[] = lines.map((l, i) => ({
    id: i + 1,
    nodes: l.pts.map(([x, y]) => node(x, y)),
    coords: l.pts.flatMap(([x, y]) => at(x, y)),
    tags: l.tags,
    ...(l.stiles ? { stiles: l.stiles } : {}),
    ...(l.gates ? { gates: l.gates } : {}),
  }));
  return Graph.build(ways, [], []);
}
const vertex = (g: Graph, x: number, y: number) => {
  const [lat, lon] = at(x, y);
  return g.snap({ lat, lon }, 20)!.vertex;
};

describe('what is underfoot', () => {
  it('reads the surface where the map gives one, and guesses from the kind of way where it does not', () => {
    expect(groundOf({ highway: 'path', surface: 'asphalt' })).toBe('hard');
    expect(groundOf({ highway: 'path', surface: 'compacted' })).toBe('firm');
    expect(groundOf({ highway: 'path', surface: 'grass' })).toBe('soft');
    expect(groundOf({ highway: 'bridleway', surface: 'mud' })).toBe('rough');
    expect(groundOf({ highway: 'path' })).toBe('soft');
    expect(groundOf({ highway: 'footway' })).toBe('hard');
    expect(groundOf({ highway: 'residential' })).toBe('hard');
    expect(groundOf({ highway: 'track', tracktype: 'grade1' })).toBe('hard');
    expect(groundOf({ highway: 'track' })).toBe('firm');
    expect(groundOf({ highway: 'track', tracktype: 'grade4' })).toBe('soft');
    expect(litOf({ lit: 'yes' })).toBe(true);
    expect(litOf({ lit: '24/7' })).toBe(true);
    expect(litOf({ lit: 'no' })).toBe(false);
    expect(litOf({})).toBeUndefined();
  });

  it('costs a walker exactly what it did before any of this', () => {
    expect(classifyWay({ highway: 'path', designation: 'public_footpath' }, false)!.factor).toBe(0.88);
    expect(classifyWay({ highway: 'steps' }, false)!.factor).toBe(1.1);
    expect(classifyWay({ highway: 'residential' }, false)!.factor).toBeCloseTo(1.45);
    expect(classifyWay({ highway: 'residential' }, false, true)!.factor).toBeCloseTo(1.3);
    expect(classifyWay({ highway: 'path', surface: 'mud' }, false)!.factor).toBe(1);
  });

  it('lets a runner choose tarmac or trails, and counts steps and rough ground against a run either way', () => {
    const f = (tags: Record<string, string>) => classifyWay(tags, false)!.factor;
    const field = { highway: 'path', designation: 'public_footpath' };
    const street = { highway: 'residential' };
    const cyclePath = { highway: 'cycleway', surface: 'asphalt', foot: 'designated' };

    setGoing({ mode: 'run', surface: 'road' });
    // On tarmac a quiet street is nearly as good as a path, and a field path is the thing to avoid.
    expect(f(street)).toBeLessThan(1.2);
    expect(f(field)).toBeGreaterThan(f(street));
    expect(f(cyclePath)).toBeLessThan(f(street));
    // A main road with no pavement is as bad at a run as at a walk.
    expect(f({ highway: 'primary' })).toBe(5.5);
    expect(f({ highway: 'steps' })).toBe(4);

    setGoing({ mode: 'run', surface: 'trail' });
    expect(f(field)).toBeLessThan(f(street));
    expect(f(field)).toBeLessThan(f(cyclePath));
    expect(f({ highway: 'path', surface: 'mud' })).toBeGreaterThan(f(field) * 1.4);
    expect(f({ highway: 'path', sac_scale: 'demanding_mountain_hiking' })).toBeGreaterThan(2);

    setGoing({ mode: 'run' });
    expect(f(street)).toBeGreaterThan(f(field));
    expect(f(street)).toBeLessThan(1.4);
  });

  it('keeps to lighting when asked, trusting a street among houses where the map is silent', () => {
    const f = (tags: Record<string, string>) => classifyWay(tags, false)!.factor;
    const plain = f({ highway: 'residential' });
    setGoing({ lit: true });
    expect(f({ highway: 'residential', lit: 'yes' })).toBeCloseTo(plain);
    expect(f({ highway: 'residential' })).toBeCloseTo(plain * 1.35);
    expect(f({ highway: 'residential', lit: 'no' })).toBeCloseTo(plain * 3);
    expect(f({ highway: 'path', designation: 'public_footpath' })).toBeCloseTo(0.88 * 3);
    expect(f({ highway: 'footway', lit: 'yes' })).toBe(1);
  });
});

describe('stiles and kissing gates', () => {
  it('are read off the map onto the paths they stand on', () => {
    const area = parseOverpass({
      elements: [
        { type: 'way', id: 1, tags: { highway: 'path' }, nodes: [10, 11, 12, 13], geometry: [0, 1, 2, 3].map((i) => ({ lat: 54 + i * 0.001, lon: -3 })) },
        { type: 'node', id: 11, tags: { barrier: 'stile' } },
        { type: 'node', id: 13, tags: { barrier: 'kissing_gate' } },
        { type: 'node', id: 99, tags: { barrier: 'stile' } },
      ],
    });
    expect(area.ways[0].stiles).toEqual([1]);
    expect(area.ways[0].gates).toEqual([3]);
    const bare: OsmWay = { id: 2, nodes: [1, 2], coords: [54, -3, 54.001, -3], tags: { highway: 'path' } };
    markBarriers([bare], new Set([7]), new Set());
    expect(bare.stiles).toBeUndefined();
  });

  // Two ways from A to B: straight across the fields over three stiles, or a little further round by a clear path.
  const fields = () =>
    map([
      { pts: [[0, 0], [100, 0], [200, 0], [300, 0], [400, 0]], tags: { highway: 'path', designation: 'public_footpath' }, stiles: [1, 2, 3] },
      { pts: [[0, 0], [0, 60], [400, 60], [400, 0]], tags: { highway: 'path', designation: 'public_footpath' }, gates: [1] },
    ]);
  const via = (g: Graph) => {
    const w = shortestPath(g, vertex(g, 0, 0), vertex(g, 400, 0))!;
    return walkStats(g, w);
  };

  it('do not trouble a walker, who takes the short way over them', () => {
    const s = via(fields());
    expect(s.stiles).toBe(3);
    expect(s.length).toBeCloseTo(400, -1);
  });

  it('send a runner, or someone with a dog, round by the clear path', () => {
    setGoing({ mode: 'run' });
    const run = via(fields());
    expect(run.stiles).toBe(0);
    expect(run.gates).toBe(1);
    expect(run.length).toBeCloseTo(520, -1);
    setGoing({ dog: true });
    expect(via(fields()).stiles).toBe(0);
  });
});

describe('timing and grading a run', () => {
  it('counts each metre climbed as eight along the flat, where a walker loses a minute to every ten', () => {
    expect(walkingMinutes(10000, 0, 10, true)).toBe(60);
    expect(walkingMinutes(10000, 250, 10, true)).toBeCloseTo(72);
    // The walker's rule is untouched.
    expect(walkingMinutes(5000, 600, 5)).toBe(120);
  });

  it('grades on a runner\'s scale: flat, undulating, hilly, mountainous', () => {
    expect(gradeOf(10000, 40, 20, 0, true)).toBe('easy');
    expect(gradeOf(10000, 120, 45, 0, true)).toBe('moderate');
    // What a walker calls easy is an undulating run, and a walker's moderate is hilly.
    expect(gradeOf(10000, 100, 60)).toBe('easy');
    expect(gradeOf(10000, 100, 60, 0, true)).toBe('moderate');
    expect(gradeOf(10000, 300, 250)).toBe('moderate');
    expect(gradeOf(10000, 300, 250, 0, true)).toBe('challenging');
    expect(gradeOf(12000, 700, 450, 0, true)).toBe('strenuous');
    // A short steep bank is not a mountain.
    expect(gradeOf(3000, 130, 70, 0, true)).toBe('moderate');
  });

  it('gives paces by the kilometre or the mile, and times to the minute', () => {
    const km = runPaces('km');
    expect(km[0].label).toBe('8:00 a km');
    expect(km.find((p) => p.label === '6:00 a km')!.kmh).toBeCloseTo(10);
    expect(km[km.length - 1].label).toBe('3:30 a km');
    const mi = runPaces('mi');
    expect(mi.find((p) => p.label === '10:00 a mile')!.kmh).toBeCloseTo(9.656, 2);
    expect(fmtPace(330, 'km')).toBe('5:30 /km');
    expect(fmtPace(330, 'mi')).toBe('8:51 /mi');
    expect(fmtDuration(28.4, true)).toBe('28 min');
    expect(fmtDuration(28.4)).toBe('30 min');
    expect(fmtDuration(64.6, true)).toBe('1 h 5 min');
  });
});

describe('choosing among runs', () => {
  const g = () => loadGraph('keswick');
  const KESWICK = { lat: 54.6006, lon: -3.1378 };

  it('does not mark a run down for going out and back, as it does a walk', () => {
    const graph = g();
    const s = graph.snap(KESWICK, 600)!.vertex;
    const there = generateLoops(graph, s, 6000).find((c) => c.shape === 'out-and-back');
    if (!there) return;
    const walk = scoreTerms(there, 6000);
    setGoing({ mode: 'run' });
    const run = scoreTerms(there, 6000);
    expect(walk.shape).toBeLessThan(0);
    expect(run.shape).toBeGreaterThanOrEqual(0);
    expect(run.stopStart).toBeLessThanOrEqual(0);
  });

  it('makes a run of laps from a short circuit', () => {
    setGoing({ mode: 'run' });
    const graph = g();
    const s = graph.snap(KESWICK, 600)!.vertex;
    const round = generateLoops(graph, s, 3000).find((c) => c.shape === 'loop')!;
    expect(round).toBeTruthy();
    const laps = lapsOf(graph, round, 2, 6000);
    expect(laps.laps).toBe(2);
    expect(laps.stats.length).toBeCloseTo(2 * round.stats.length, 0);
    expect(laps.walk.vertices[0]).toBe(laps.walk.vertices[laps.walk.vertices.length - 1]);
    // The same ground twice is what laps are: not held against them as retracing is.
    expect(scoreTerms(laps, 6000).fresh).toBeGreaterThan(0);
  });

  it('wants tarmac for a road run and paths for a trail run', () => {
    const graph = g();
    const s = graph.snap(KESWICK, 600)!.vertex;
    const cands = generateLoops(graph, s, 6000);
    type C = (typeof cands)[number];
    const sealed = (c: C) => (c.stats.ground.hard + 0.7 * c.stats.ground.firm) / c.stats.length;
    const paths = (c: C) => (c.stats.byKind.path + c.stats.byKind.track) / c.stats.length;
    const most = (f: (c: C) => number) => cands.reduce((a, b) => (f(b) > f(a) ? b : a));
    const least = (f: (c: C) => number) => cands.reduce((a, b) => (f(b) < f(a) ? b : a));
    expect(sealed(most(sealed))).toBeGreaterThan(sealed(least(sealed)) + 0.2);
    setGoing({ mode: 'run', surface: 'road' });
    expect(scoreTerms(most(sealed), 6000).offRoad).toBeGreaterThan(scoreTerms(least(sealed), 6000).offRoad + 0.05);
    setGoing({ mode: 'run', surface: 'trail' });
    expect(scoreTerms(most(paths), 6000).offRoad).toBeGreaterThan(scoreTerms(least(paths), 6000).offRoad + 0.05);
  });
});

describe('what is said on a run', () => {
  const turns: Turn[] = [{ at: 2400, angle: 90, onto: 'the bridleway', from: 'the footpath' }];
  const on = (along: number, off = 3) => ({ along, off, segment: 0 });

  it('calls a turn from further back than for a walker', () => {
    const walk = new Guide(turns, 5000, 'km');
    const run = new Guide(turns, 5000, 'km', true);
    expect(walk.update(on(2250), 10, 0)).toBeNull();
    expect(run.update(on(2250), 10, 0)?.text).toBe('In 150 metres, turn right onto the bridleway.');
    expect(run.update(on(2300), 10, 20)).toBeNull();
    expect(run.update(on(2355), 10, 40)?.text).toBe('Turn right onto the bridleway.');
    expect(walk.update(on(2355), 10, 40)?.text).toMatch(/^In 50 metres/);
  });

  it('calls each kilometre with the time so far and the time for the last one', () => {
    const g = new Guide([], 5000, 'km', true);
    expect(g.update(on(10), 10, 0)).toBeNull();
    expect(g.update(on(600), 10, 200)).toBeNull();
    expect(g.update(on(1005), 10, 340)?.text).toBe('1 kilometre. 5 minutes 40.');
    expect(g.update(on(1500), 10, 500)).toBeNull();
    expect(g.update(on(2010), 10, 670)?.text).toBe('2 kilometres. 11 minutes 10. Last kilometre, 5 minutes 30.');
    expect(g.update(on(4990), 10, 1700)?.text).toBe('You have arrived, in 28 minutes 20. Well run.');
    expect(spokenTime(3725)).toBe('1 hour 2 minutes');
    expect(spokenTime(60)).toBe('1 minute');
  });

  it('calls miles to someone who counts in miles, and no times for a run joined part way', () => {
    const g = new Guide([], 10000, 'mi', true);
    expect(g.update(on(1000), 10, 0)).toBeNull();
    // The first mile was not seen from its start: it is called, with no time to go with it.
    expect(g.update(on(1620), 10, 200)?.text).toBe('1 mile.');
    expect(g.update(on(3230), 10, 700)?.text).toBe('2 miles. Last mile, 8 minutes 20.');
  });

  it('holds a split back while a turn is about to be called, and says nothing to a walker', () => {
    const near: Turn[] = [{ at: 1030, angle: -90, onto: 'Mill Lane', from: 'the path' }];
    const g = new Guide(near, 5000, 'km', true);
    expect(g.update(on(5), 10, 0)).toBeNull();
    expect(g.update(on(870), 10, 290)?.text).toMatch(/^In 160 metres, turn left/);
    expect(g.update(on(1002), 10, 335)?.text).toBe('Turn left onto Mill Lane.');
    expect(g.update(on(1040), 10, 345)?.text).toBe('1 kilometre. 5 minutes 35.');
    const walk = new Guide([], 5000, 'km');
    walk.update(on(5), 10, 0);
    expect(walk.update(on(1005), 10, 800)).toBeNull();
  });
});

describe('a route for a watch', () => {
  const route = {
    id: 'r',
    title: 'Riverside & park loop',
    shape: 'loop',
    mode: 'run',
    coords: [...at(0, 0), ...at(0, 500), ...at(500, 500), ...at(500, 0), ...at(0, 0)],
    length: 2000,
    minutes: 12,
    ascent: 10,
    descent: 10,
    profile: { dist: [0, 1000, 2000], ele: [50, 60, 50] },
    turns: [
      { at: 500, angle: 90, onto: 'the cycle path', from: 'Mill Lane' },
      { at: 1000, angle: 88, onto: 'the cycle path', from: 'the cycle path' },
      { at: 1250, angle: 4, onto: 'the path', from: 'the path' },
      { at: 1500, angle: 20, keep: 1, onto: 'Park Road', from: 'the cycle path' },
    ],
    highlights: [{ id: 'n1', kind: 'tap', lat: at(250, 510)[0], lon: at(250, 510)[1], at: 750 }, { id: 'n2', kind: 'cafe', name: 'Mill <Café>', lat: at(500, 250)[0], lon: at(500, 250)[1], at: 1250 }],
    start: { lat: LAT0, lon: LON0 },
    end: { lat: LAT0, lon: LON0 },
  } as unknown as RouteResult;

  it('lists each turn where it happens, and water and places on the way', () => {
    const cues = cuesOf(route);
    expect(cues.map((c) => `${c.type}:${c.short}`)).toEqual(['Right:Right', 'Water:Water', 'Right:Right', 'Food:Mill <Café>', 'Right:Keep right']);
    // The first turn is at the corner 500 m up the first leg.
    expect(cues[0].lat).toBeCloseTo(at(0, 500)[0], 4);
    expect(cues[0].text).toBe('Turn right onto the cycle path');
  });

  it('writes them into the GPX as waypoints', () => {
    const gpx = toGpx(route);
    expect(gpx.match(/<wpt /g)).toHaveLength(5);
    expect(gpx).toContain('<name>Turn right onto the cycle path</name><sym>Right</sym><type>Right</type>');
    expect(gpx).toContain('<type>Water</type>');
    expect(gpx).toContain('Mill &#60;Caf');
    expect(gpx.match(/<trkpt /g)).toHaveLength(5);
  });

  it('writes a TCX course with a course point tied to the line at every one', () => {
    const tcx = toTcx(route);
    expect(tcx).toContain('<Name>Riverside park</Name>');
    const points = [...tcx.matchAll(/<CoursePoint><Name>([^<]*)<\/Name><Time>([^<]*)<\/Time>.*?<PointType>([^<]*)<\/PointType>/g)];
    expect(points.map((m) => `${m[1]}|${m[3]}`)).toEqual(['Right|Right', 'Water|Water', 'Right|Right', 'Mill &#60;Café|Food', 'Keep right|Right']);
    // Every course point's time is the time of a point of the track.
    const times = new Set([...tcx.matchAll(/<Trackpoint><Time>([^<]*)<\/Time>/g)].map((m) => m[1]));
    for (const m of points) expect(times.has(m[2])).toBe(true);
    // Timed at the pace planned: twelve minutes from first point to last.
    expect(tcx).toContain('<Time>2020-01-01T00:00:00Z</Time>');
    expect(tcx).toContain('<Time>2020-01-01T00:12:00Z</Time>');
    expect(tcx).toContain('<TotalTimeSeconds>720</TotalTimeSeconds>');
    expect(tcx).toContain('<AltitudeMeters>60.0</AltitudeMeters>');
    // A watch face has room for ten characters of a name.
    expect(cuesOf({ ...route, highlights: [{ id: 'n3', kind: 'peak', name: 'Skiddaw Little Man', lat: LAT0, lon: LON0, at: 100 }] } as unknown as RouteResult).length).toBe(4);
    expect(toTcx({ ...route, highlights: [{ id: 'n3', kind: 'peak', name: 'Skiddaw Little Man', lat: LAT0, lon: LON0, at: 100 }] } as unknown as RouteResult)).toContain('<Name>Skiddaw Li</Name>');
  });
});

describe('why this run', () => {
  const base = {
    id: 'a',
    title: 'A run',
    shape: 'loop',
    mode: 'run',
    coords: [],
    length: 8000,
    minutes: 48,
    ascent: 60,
    descent: 60,
    profile: null,
    byKind: { path: 5000, track: 0, lane: 3000, road: 0 },
    rightOfWay: 5000,
    unverified: 0,
    demanding: 0,
    repeated: 0,
    trails: [],
    scenic: { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 },
    highlights: [],
    start: { lat: 54, lon: -3 },
    end: { lat: 54, lon: -3 },
    ground: { hard: 7200, firm: 400, soft: 400, rough: 0 },
    steps: 0,
    stiles: 0,
    gates: 0,
  } as unknown as RouteResult;

  it('says what is underfoot and what would break the stride', () => {
    const text = whyWalk(base, { highlights: [] }, [base]);
    expect(text).toContain('It is firm underfoot nearly all the way');
    expect(text).toContain('Nothing on the map breaks your stride');
    const rough = whyWalk({ ...base, ground: { hard: 2000, firm: 0, soft: 6000, rough: 0 }, stiles: 3, gates: 1, steps: 40 }, { highlights: [] }, [base]);
    expect(rough).toContain('A quarter of it is on tarmac or firm paths');
    expect(rough).toContain('There are three stiles, one kissing gate and some steps to slow for.');
    expect(whyWalk({ ...base, laps: 3 }, { highlights: [] }, [base])).toContain('It is three laps of one circuit');
    expect(whyWalk({ ...base, lit: 6500 }, { highlights: [] }, [base])).toContain('of it is recorded as lit');
    // None of it is said of a walk.
    expect(whyWalk({ ...base, mode: undefined }, { highlights: [] }, [base])).not.toMatch(/stride|underfoot/);
  });

  it('talks of running back, not walking back', () => {
    const back = { services: [{ label: 'Bus 78', headway: { lo: 120, hi: 120 }, journeys: [{ depart: '2027-01-05T15:00:00Z' }, { depart: '2027-01-05T17:00:00Z' }, { depart: '2027-01-05T19:00:00Z' }] }] };
    const advice = rideAdvice({ ...base, shape: 'linear' } as RouteResult, back as never, '2027-01-05T14:00:00Z', (iso) => iso.slice(11, 16));
    expect(advice?.rideFirst).toBe(true);
    expect(advice?.text).toContain('run back at your own pace');
    expect(advice?.text).not.toMatch(/walk/i);
  });
});

describe('wording that follows what the route is', () => {
  const route = (mode?: 'walk' | 'run') =>
    ({ title: 'Round the lake', shape: 'loop', mode, length: 5000, coords: [53.8, -1.5, 53.801, -1.5, 53.802, -1.501, 53.803, -1.5], start: { lat: 53.8, lon: -1.5 }, end: { lat: 53.9, lon: -1.5 }, turns: [], highlights: [] }) as unknown as RouteResult;

  it('says in a shared link that it is a run, and reads old links as walks', () => {
    const run = readShareLink(new URL(shareLink(route('run'), 'https://example.org/')).hash);
    expect(run?.mode).toBe('run');
    const walk = readShareLink(new URL(shareLink(route('walk'), 'https://example.org/')).hash);
    expect(walk?.mode).toBe('walk');
    expect(shareLink(route('walk'), 'https://example.org/')).not.toContain('m=');
    const untitled = new URL(shareLink(route('run'), 'https://example.org/')).hash.replace(/n=[^&]*/, 'n=');
    expect(readShareLink(untitled)?.title).toBe('Shared run');
  });

  it('names a list by what is in it', () => {
    expect(kinds([undefined, 'walk'])).toBe('walks');
    expect(kinds(['run', 'run'])).toBe('runs');
    expect(kinds(['run', undefined])).toBe('walks and runs');
  });

  it('ends the written directions at the end of the run', () => {
    expect(writtenDirections(route('run')).at(-1)?.text).toBe('Arrive at the end of the run');
    expect(writtenDirections(route()).at(-1)?.text).toBe('Arrive at the end of the walk');
  });
});
