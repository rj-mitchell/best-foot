import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hillsFrom, parseCsv } from '../scripts/build-hills';
import { Graph } from '../src/engine/graph';
import { ALL_LISTS, HILL_LISTS, collecting, hillFor, hillNear, hillsAlong, hillsIn, isNewTop, labelOf, listOf, useHills, type HillRow } from '../src/engine/hills';
import { isTop, likedBy } from '../src/engine/planner';
import { fameOf } from '../src/engine/suggest';
import real from '../src/engine/hills.json';
import type { Poi } from '../src/engine/types';
import { doneIds, followToggled, followed, nth, ordinal, summitsOf, tallies, toggled, withWalk, type Summits } from '../src/ui/summits';
import type { RouteResult } from '../src/engine/planner';

const bit = (code: string) => HILL_LISTS.find((l) => l.code === code)!.bit;

/** A handful of hills, placed for the tests (the heights are right; the positions are near enough). */
const SAMPLE: HillRow[] = [
  [2320, 'Skiddaw', 54.6514, -3.1478, 931, bit('W') | bit('Hew') | bit('N') | bit('Ma')],
  [2420, 'Latrigg', 54.6117, -3.1106, 368, bit('W')],
  [2441, 'Walla Crag', 54.5817, -3.1217, 379, bit('W')],
  [278, 'Ben Nevis', 56.7969, -5.0036, 1345, bit('M') | bit('Ma')],
  [900, 'The Cobbler', 56.2131, -4.8086, 884, bit('C') | bit('Ma')],
  [1500, 'Broad Law', 55.4983, -3.3528, 840, bit('C') | bit('D') | bit('Ma')],
  [2800, 'Leith Hill', 51.1764, -0.3706, 295, bit('Ma')],
];

beforeAll(() => useHills(SAMPLE));
afterAll(() => useHills(real as HillRow[]));

describe('the hill lists', () => {
  it('calls a hill by the best-known list it is on', () => {
    expect(labelOf(bit('W') | bit('Hew') | bit('Ma'))?.name).toBe('Wainwright');
    expect(labelOf(bit('C') | bit('D') | bit('Ma'))?.name).toBe('Corbett');
    expect(labelOf(bit('G') | bit('D'))?.name).toBe('Graham');
    expect(labelOf(bit('Hew') | bit('N'))?.name).toBe('Hewitt');
    expect(labelOf(bit('Ma'))?.name).toBe('Marilyn');
    expect(labelOf(0)).toBeNull();
    expect(new Set(HILL_LISTS.map((l) => l.bit)).size).toBe(HILL_LISTS.length);
    expect(HILL_LISTS.reduce((a, l) => a + l.bit, 0)).toBe(ALL_LISTS);
  });

  it('knows a summit by where it stands, or by its name a little way off', () => {
    expect(hillNear(54.6515, -3.1479)?.name).toBe('Skiddaw');
    expect(hillNear(54.66, -3.1479)).toBeNull();
    // The map's cairn, 300 m from the surveyors' highest point, with the hill's name on it.
    expect(hillFor({ kind: 'peak', name: 'Skiddaw', lat: 54.654, lon: -3.1478 })?.id).toBe(2320);
    expect(hillFor({ kind: 'peak', name: 'Skiddaw Little Man', lat: 54.654, lon: -3.1478 })).toBeNull();
    expect(hillFor({ kind: 'viewpoint', name: 'Skiddaw', lat: 54.6514, lon: -3.1478 })).toBeNull();
    expect(hillFor({ id: 'hill:2800', lat: 0, lon: 0 })?.name).toBe('Leith Hill');
    expect(listOf({ kind: 'peak', name: 'Ben Nevis', lat: 56.7969, lon: -5.0036, ele: 1345 })).toBe('Munro');
    expect(listOf({ kind: 'peak', name: 'Leith Hill', lat: 51.1764, lon: -0.3706 })).toBe('Marilyn');
    expect(hillsIn([54.5, -3.2, 54.7, -3.0]).map((h) => h.name).sort()).toEqual(['Latrigg', 'Skiddaw', 'Walla Crag']);
  });

  it('tells a walk over a summit from one round the side of it', () => {
    // A straight path with its points 600 m apart, passing right over Latrigg between two of them.
    const over = [54.6117, -3.1206, 54.6117, -3.1006];
    expect(hillsAlong(over).map((h) => h.name)).toEqual(['Latrigg']);
    // The same path 250 m to the south goes round it.
    expect(hillsAlong([54.6094, -3.1206, 54.6094, -3.1006])).toEqual([]);
    // In the order they are come to.
    expect(hillsAlong([54.5817, -3.1217, 54.6, -3.115, 54.6117, -3.1106, 54.6514, -3.1478]).map((h) => h.name)).toEqual(['Walla Crag', 'Latrigg', 'Skiddaw']);
  });

  it('makes a listed summit somewhere to go, the more so the better known its list', () => {
    const peak = (name: string, lat: number, lon: number, ele: number): Poi => ({ id: name, kind: 'peak', name, lat, lon, ele });
    const nameless = peak('Nowhere Hill', 53, -2, 400);
    const marilyn = peak('Leith Hill', 51.1764, -0.3706, 295);
    const wainwright = peak('Latrigg', 54.6117, -3.1106, 368);
    expect(fameOf(marilyn)).toBeGreaterThan(fameOf(nameless));
    expect(fameOf(wainwright)).toBeGreaterThan(fameOf(marilyn));
    // Over the bar for being gone out of the way for (FAMOUS in suggest.ts).
    expect(fameOf(wainwright)).toBeGreaterThanOrEqual(0.85);
    expect(isTop(marilyn)).toBe(true);
    expect(isTop(nameless)).toBe(false);
  });

  it('puts on the map a listed summit the map has not got, and names one it has without a name', () => {
    const ways = [{ id: 1, nodes: [1, 2], coords: [54.61, -3.12, 54.613, -3.105], tags: { highway: 'path' } }];
    const pois: Poi[] = [
      { id: 'n1', kind: 'peak', lat: 54.5818, lon: -3.1218 },
      { id: 'n2', kind: 'pub', name: 'The Dog', lat: 54.7, lon: -3.2 },
      { id: 'n3', kind: 'cafe', name: 'The Cat', lat: 54.5, lon: -3.0 },
    ];
    const g = Graph.build(ways as never, [], pois);
    const walla = g.pois.find((p) => p.id === 'n1')!;
    expect(walla.name).toBe('Walla Crag');
    expect(walla.ele).toBe(379);
    const latrigg = g.pois.find((p) => p.id === 'hill:2420')!;
    expect(latrigg).toMatchObject({ kind: 'peak', name: 'Latrigg', ele: 368 });
    expect(g.pois.filter((p) => p.name === 'Walla Crag').length).toBe(1);
    // Nothing from the other end of the country.
    expect(g.pois.some((p) => p.name === 'Ben Nevis')).toBe(false);
  });

  it('knows a summit new to the walker from one they have done, and one on a list they do not follow', () => {
    const latrigg = { id: 'hill:2420', kind: 'peak' as const, name: 'Latrigg', lat: 54.6117, lon: -3.1106, at: 2000 };
    const leith = { id: 'hill:2800', kind: 'peak' as const, name: 'Leith Hill', lat: 51.1764, lon: -0.3706, at: 2000 };
    const walk = (h: typeof latrigg) => ({ stats: { length: 8000, scenic: { coast: 0, water: 0, wood: 0 } }, highlights: [h] });
    collecting.lists = ALL_LISTS;
    collecting.done = new Set();
    expect(isNewTop(latrigg)).toBe(true);
    expect(likedBy('newTop', walk(latrigg) as never)).toBe(1);
    collecting.done = new Set([2420]);
    expect(likedBy('newTop', walk(latrigg) as never)).toBe(0);
    collecting.done = new Set();
    collecting.lists = ALL_LISTS & ~bit('Ma');
    expect(isNewTop(leith)).toBe(false);
    expect(isNewTop(latrigg)).toBe(true);
    collecting.lists = ALL_LISTS;
  });
});

describe('keeping count of summits', () => {
  const none: Summits = { done: {}, off: [] };

  it('ticks the summits a kept walk went over, once each', () => {
    const route = { coords: [54.61, -3.12, 54.6117, -3.1106, 54.62, -3.1], length: 2000 } as unknown as RouteResult;
    // The walker's own track went over the top; they gave up before the end.
    const tops = summitsOf(route, { pts: [54.61, -3.12, 54.6118, -3.1107], walked: 700 });
    expect(tops.map((h) => h.name)).toEqual(['Latrigg']);
    // A track that lost its way in a pocket, on a walk done in full: the walk's own line is believed.
    expect(summitsOf(route, { pts: [54.61, -3.12], walked: 1900 }).map((h) => h.name)).toEqual(['Latrigg']);
    expect(summitsOf(route, { pts: [54.61, -3.12], walked: 300 })).toEqual([]);
    const first = withWalk(none, tops, 1000);
    expect(first.fresh.map((h) => h.name)).toEqual(['Latrigg']);
    expect(doneIds(first.next)).toEqual([2420]);
    const again = withWalk(first.next, tops, 2000);
    expect(again.fresh).toEqual([]);
    expect(again.next.done[2420]).toBe(1000);
  });

  it('counts each list, and says which of a list a summit makes', () => {
    let s = toggled(toggled(none, 2320), 2441);
    const w = tallies(s).find((t) => t.list.name === 'Wainwright')!;
    expect([w.done, w.total]).toEqual([2, 3]);
    expect(tallies(s).find((t) => t.list.name === 'Munro')).toMatchObject({ done: 0, total: 1 });
    // No Grahams among the hills to hand: the list is not shown as nought of nought.
    expect(tallies(s).some((t) => t.list.name === 'Graham')).toBe(false);
    expect(nth(s, HILL_LISTS.find((l) => l.name === 'Wainwright')!)).toBe(2);
    s = toggled(s, 2441);
    expect(nth(s, HILL_LISTS.find((l) => l.name === 'Wainwright')!)).toBe(1);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd', '111th']);
    expect(followed(none)).toBe(ALL_LISTS);
    const noMarilyns = followToggled(none, 'Ma');
    expect(followed(noMarilyns) & bit('Ma')).toBe(0);
    expect(followed(followToggled(noMarilyns, 'Ma'))).toBe(ALL_LISTS);
    expect(tallies(noMarilyns).find((t) => t.list.code === 'Ma')!.counted).toBe(false);
  });
});

describe("reading the hills database's download", () => {
  const csv = [
    'Number,Name,Parent (SMC),Section,Metres,Feet,Latitude,Longitude,Ma,M,C,G,D,Hew,N,W,B',
    '278,"Ben Nevis [Beinn Nibheis]",0,04A,1344.53,4411,56.796849,-5.003508,1,1,0,0,0,0,0,0,0',
    '2320,Skiddaw,0,34A,931,3054,54.651392,-3.147768,1,0,0,0,0,1,1,1,1',
    '9999,"Hill, with a comma and a ""quote""",0,01A,610,2001,57.1,-4.2,0,0,0,1,0,0,0,0,0',
    '5000,Birkett Only,0,34A,500,1640,54.5,-3.1,0,0,0,0,0,0,0,0,1',
    '',
  ].join('\r\n');

  it('reads quoted cells, and keeps the hills on the lists carried', () => {
    expect(parseCsv('a,"b, c","d ""e"""\n1,2,3\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
    const { rows, counts } = hillsFrom(csv);
    expect(rows.map((r) => r[1])).toEqual(['Ben Nevis', 'Skiddaw', 'Hill, with a comma and a "quote"']);
    expect(rows[0]).toEqual([278, 'Ben Nevis', 56.79685, -5.00351, 1345, bit('M') | bit('Ma')]);
    expect(rows[1][5]).toBe(bit('W') | bit('Hew') | bit('N') | bit('Ma'));
    expect(counts).toMatchObject({ Munros: 1, Wainwrights: 1, Grahams: 1, Marilyns: 2 });
  });

  it('says so when the file is not the database', () => {
    expect(() => hillsFrom('Name,Height\nSkiddaw,931\n')).toThrow(/no "Number" column/);
  });
});

describe('the lists as the database has them', () => {
  it('has each list whole', () => {
    const count = (code: string) => (real as HillRow[]).filter((r) => r[5] & bit(code)).length;
    expect(count('M')).toBe(282);
    expect(count('C')).toBe(222);
    expect(count('W')).toBe(214);
    expect(count('G')).toBe(231);
    expect(count('D')).toBe(89);
    expect(count('Ma')).toBeGreaterThan(1900);
    // Each in Britain or Ireland, with a name and a height.
    for (const [id, name, lat, lon, m, lists] of real as HillRow[]) {
      expect(id > 0 && !!name && lat > 49.8 && lat < 61 && lon > -11 && lon < 2 && m > 0 && lists > 0, name).toBe(true);
    }
  });

  it('knows the hills a walker would ask about', () => {
    useHills(real as HillRow[]);
    const peak = (name: string, lat: number, lon: number) => ({ kind: 'peak', name, lat, lon });
    expect(listOf(peak('Ben Lomond', 56.1903, -4.633))).toBe('Munro');
    expect(listOf(peak('Ben Ledi', 56.2587, -4.3233))).toBe('Corbett');
    expect(listOf(peak('Skiddaw', 54.6514, -3.1478))).toBe('Wainwright');
    expect(listOf(peak('Yr Wyddfa', 53.0685, -4.0763))).toBe('Hewitt');
    expect(listOf(peak('Leith Hill', 51.1763, -0.3707))).toBe('Marilyn');
    // One of a dozen hills of the name, standing nowhere near a listed one.
    expect(listOf(peak('Beinn Dearg', 56.5, -4.5))).toBeNull();
    useHills(SAMPLE);
  });
});
