/** Ground a route should warn about: sand and mud the tide covers, firing ranges, high ground in winter. */
import { describe, expect, it } from 'vitest';
import { Graph } from '../src/engine/graph';
import { buildQuery, OVERPASS_ENDPOINTS, parseOverpass } from '../src/engine/osm';
import type { RouteResult } from '../src/engine/planner';
import { hazardsOf, shortestPath, walkStats } from '../src/engine/route';
import { markScenic, RANGE, riskAlong, scenicClass, scenicFlags, TIDAL, type ScenicFeature } from '../src/engine/scenic';
import { rateWalk, TIDE_LIMIT } from '../src/engine/suggest';
import type { OsmWay } from '../src/engine/types';
import { cautionsOf, reportLink, topOf } from '../src/ui/cautions';
import { Guide, hazardNear } from '../src/ui/guide';
import { reverseRoute } from '../src/ui/reverse';

const LAT0 = 55;
const LON0 = -2;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];
const line = (pts: [number, number][]) => pts.flatMap(([x, y]) => at(x, y));
/** A square of ground, x0…x1 by y0…y1 in metres. */
const square = (x0: number, y0: number, x1: number, y1: number) => line([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);

function ways(lines: { pts: [number, number][]; tags: Record<string, string> }[]): OsmWay[] {
  const ids = new Map<string, number>();
  const node = (x: number, y: number) => {
    const k = `${x},${y}`;
    if (!ids.has(k)) ids.set(k, ids.size + 1);
    return ids.get(k)!;
  };
  return lines.map((l, i) => ({ id: i + 1, nodes: l.pts.map(([x, y]) => node(x, y)), coords: line(l.pts), tags: l.tags }));
}
const vertex = (g: Graph, x: number, y: number) => {
  const [lat, lon] = at(x, y);
  return g.snap({ lat, lon }, 20)!.vertex;
};

describe('what the map says of tides and ranges', () => {
  it('knows tidal flats and firing ranges, and that a beach is neither', () => {
    expect(scenicClass({ natural: 'wetland', wetland: 'tidalflat' })?.cls).toBe('tidal');
    expect(scenicClass({ natural: 'sand', tidal: 'yes' })?.cls).toBe('tidal');
    expect(scenicClass({ natural: 'mud', tidal: 'yes' })?.cls).toBe('tidal');
    expect(scenicClass({ natural: 'sand' })).toBeNull();
    expect(scenicClass({ natural: 'beach' })?.cls).toBe('water');
    expect(scenicClass({ natural: 'wetland', wetland: 'bog' })).toBeNull();
    expect(scenicClass({ landuse: 'military', military: 'danger_area' })?.cls).toBe('range');
    expect(scenicClass({ military: 'range' })?.cls).toBe('range');
    expect(scenicClass({ landuse: 'military', military: 'barracks' })).toBeNull();
  });

  it('marks the points of a path that lie on them, apart from its scenery', () => {
    const [path] = ways([{ pts: [[-200, 0], [-100, 0], [100, 0], [300, 0], [500, 0], [700, 0]], tags: { highway: 'path' } }]);
    const feats: ScenicFeature[] = [
      { cls: 'tidal', area: true, lines: [square(0, -150, 400, 150)] },
      { cls: 'range', area: true, lines: [square(250, -150, 600, 150)] },
    ];
    markScenic([path], feats);
    expect(path.scenic).toBeUndefined();
    expect([...path.risk!].map((_, i) => scenicFlags(path.risk!, i))).toEqual([0, 0, TIDAL, TIDAL | RANGE, RANGE, 0]);
    const all = riskAlong(path.coords, path.risk, 0, 5);
    // Each step counts half for each of its ends: 100 + 200 + 100 on the flats, 100 + 200 + 100 on the range.
    expect(all.tidal).toBeCloseTo(400, -1);
    expect(all.range).toBeCloseTo(400, -1);
    // Marking it again with nothing about takes the marks away.
    markScenic([path], [{ cls: 'wood', area: true, lines: [square(5000, 5000, 5400, 5400)] }]);
    expect(path.risk).toBeUndefined();
  });

  it('asks the live map for them and reads them off it', () => {
    const q = buildQuery({ south: 55, west: -2, north: 55.05, east: -1.95 });
    expect(q).toContain('way[wetland=tidalflat]');
    expect(q).toMatch(/rel\[military~"\^\(danger_area\|range\)\$"\]\(55\.00000,/);
    const ring = (x0: number, y0: number, x1: number, y1: number) => {
      const c = square(x0, y0, x1, y1);
      return Array.from({ length: c.length / 2 }, (_, i) => ({ lat: c[2 * i], lon: c[2 * i + 1] }));
    };
    const pt = (x: number, y: number) => ({ lat: at(x, y)[0], lon: at(x, y)[1] });
    const area = parseOverpass({
      elements: [
        { type: 'way', id: 1, tags: { highway: 'path' }, nodes: [1, 2, 3], geometry: [pt(-300, 0), pt(100, 0), pt(300, 0)] },
        { type: 'way', id: 2, tags: { highway: 'track', tidal: 'yes' }, nodes: [3, 4], geometry: [pt(300, 0), pt(300, 400)] },
        { type: 'way', id: 9, tags: { natural: 'wetland', wetland: 'tidalflat' }, geometry: ring(0, -200, 500, 200) },
      ] as never,
    });
    expect(area.ways.find((w) => w.id === 1)?.risk).toBe('011');
    expect(area.ways.find((w) => w.id === 2)?.tags.tidal).toBe('yes');
  });

  it('no longer leans on the main public server when its own files cannot be had', () => {
    expect(OVERPASS_ENDPOINTS.some((e) => e.includes('overpass-api.de'))).toBe(false);
    expect(OVERPASS_ENDPOINTS.length).toBeGreaterThan(0);
  });
});

describe('routing where the tide comes in', () => {
  // From the shore to the island: 600 m straight over the causeway, or 3 km round by the bridge.
  const shore = (round = true) => {
    const list = ways([
      { pts: [[0, 0], [300, 0], [600, 0]], tags: { highway: 'unclassified', tidal: 'yes' } },
      ...(round ? [{ pts: [[0, 0], [0, 1200], [600, 1200], [600, 0]] as [number, number][], tags: { highway: 'path', designation: 'public_footpath' } }] : []),
      { pts: [[600, 0], [900, 0]], tags: { highway: 'path' } },
    ]);
    return Graph.build(list, [], []);
  };

  it('goes a long way round sooner than across', () => {
    const g = shore();
    const s = walkStats(g, shortestPath(g, vertex(g, 0, 0), vertex(g, 900, 0))!);
    expect(s.tidal).toBe(0);
    expect(s.length).toBeGreaterThan(3000);
  });

  it('still crosses where there is no other way, and says how much is tidal', () => {
    const g = shore(false);
    const w = shortestPath(g, vertex(g, 0, 0), vertex(g, 900, 0))!;
    const s = walkStats(g, w);
    expect(s.tidal).toBeCloseTo(600, -1);
    expect(s.length).toBeCloseTo(900, -1);
    // …but such a walk is never one of the app's own suggestions.
    expect(s.tidal).toBeGreaterThan(TIDE_LIMIT);
    expect(rateWalk(g, w, 900, 'linear')).toBeNull();
  });

  it('counts a path over mapped flats as tidal though the path itself does not say so', () => {
    const list = ways([{ pts: [[0, 0], [200, 0], [400, 0], [600, 0]], tags: { highway: 'path' } }]);
    markScenic(list, [{ cls: 'tidal', area: true, lines: [square(100, -200, 500, 200)] }]);
    const g = Graph.build(list, [], []);
    const plain = Graph.build(ways([{ pts: [[0, 0], [200, 0], [400, 0], [600, 0]], tags: { highway: 'path' } }]), [], []);
    const cross = (x: Graph) => shortestPath(x, vertex(x, 0, 0), vertex(x, 600, 0))!;
    expect(walkStats(g, cross(g)).tidal).toBeCloseTo(400, -1);
    const cost = (x: Graph) => cross(x).edges.reduce((sum, e) => sum + x.edges[e].cost, 0);
    expect(cost(g)).toBeGreaterThan(cost(plain) + 3000);
  });

  it('adds up what crosses a firing range without pricing it', () => {
    const list = ways([{ pts: [[0, 0], [200, 0], [400, 0], [600, 0]], tags: { highway: 'path' } }]);
    markScenic(list, [{ cls: 'range', area: true, lines: [square(100, -200, 700, 200)] }]);
    const g = Graph.build(list, [], []);
    const plain = Graph.build(ways([{ pts: [[0, 0], [200, 0], [400, 0], [600, 0]], tags: { highway: 'path' } }]), [], []);
    const w = shortestPath(g, vertex(g, 0, 0), vertex(g, 600, 0))!;
    const s = walkStats(g, w);
    expect(s.range).toBeCloseTo(500, -1);
    expect(s.tidal).toBe(0);
    const cost = (x: Graph, p: typeof w) => p.edges.reduce((sum, e) => sum + x.edges[e].cost, 0);
    expect(cost(g, w)).toBeCloseTo(cost(plain, shortestPath(plain, vertex(plain, 0, 0), vertex(plain, 600, 0))!), 3);
  });
});

describe('what a route warns of', () => {
  const route = (over: Partial<RouteResult>) => ({ title: 'x', shape: 'loop', length: 8000, coords: [], highlights: [], turns: [], profile: null, ...over }) as unknown as RouteResult;
  const june = new Date('2027-06-15T10:00:00');
  const january = new Date('2027-01-15T10:00:00');

  it('says nothing of an ordinary walk', () => {
    expect(cautionsOf(route({}), january, 'km')).toEqual([]);
  });

  it('warns of the tide and of a firing range, with somewhere to look each up', () => {
    const c = cautionsOf(route({ tidal: 640, range: 2300 }), june, 'km');
    expect(c.map((x) => x.key)).toEqual(['tidal', 'range']);
    expect(c[0].text).toContain('640 m');
    expect(c[0].text).toMatch(/tide times/);
    expect(c[0].link?.href).toMatch(/^https:\/\/easytide\.admiralty\.co\.uk/);
    expect(c[1].text).toContain('2.3 km');
    expect(c[1].text).toMatch(/red flags/);
    expect(c[1].link?.href).toMatch(/^https:\/\/www\.gov\.uk\//);
    expect(cautionsOf(route({ tidal: 640, mode: 'run' }), june, 'km')[0].text).toContain('faster than you can run');
  });

  it('warns of winter on high ground, in winter only', () => {
    const high = route({ profile: { dist: [0, 4000, 8000], ele: [150, 931, 150] } });
    const low = route({ profile: { dist: [0, 4000, 8000], ele: [150, 420, 150] } });
    expect(topOf(high)).toBe(931);
    expect(cautionsOf(high, january, 'km').map((x) => x.key)).toEqual(['winter']);
    expect(cautionsOf(high, january, 'km')[0].text).toContain('930 m');
    expect(cautionsOf(high, june, 'km')).toEqual([]);
    expect(cautionsOf(low, january, 'km')).toEqual([]);
    expect(topOf(route({}))).toBeNull();
  });
});

describe('starting by the shore', () => {
  it('begins from dry land though a tidal path is nearer, and from the tidal path only if there is nothing else', () => {
    const list = ways([
      { pts: [[0, 0], [400, 0]], tags: { highway: 'path', tidal: 'yes' } },
      { pts: [[0, 0], [0, 80], [2400, 80]], tags: { highway: 'residential' } },
    ]);
    const g = Graph.build(list, [], []);
    const [lat, lon] = at(200, 10);
    const s = g.snap({ lat, lon }, 600)!;
    expect(Math.round((s.lat - LAT0) * 111000)).toBe(80);
    const only = Graph.build(ways([{ pts: [[0, 0], [400, 0], [2400, 0]], tags: { highway: 'path', tidal: 'yes' } }]), [], []);
    expect(only.snap({ lat, lon }, 600)!.dist).toBeCloseTo(10, 0);
  });
});

describe('warned on the way', () => {
  it('finds where on a walk the tide covers the way', () => {
    const list = ways([
      { pts: [[0, 0], [300, 0]], tags: { highway: 'path' } },
      { pts: [[300, 0], [700, 0]], tags: { highway: 'path', tidal: 'yes' } },
      { pts: [[700, 0], [1000, 0]], tags: { highway: 'path' } },
    ]);
    const g = Graph.build(list, [], []);
    const a = g.snap({ lat: at(0, 0)[0], lon: at(0, 0)[1] }, 50)!;
    const b = g.snap({ lat: at(1000, 0)[0], lon: at(1000, 0)[1] }, 50)!;
    const walk = shortestPath(g, a.vertex, b.vertex)!;
    const hz = hazardsOf(g, walk);
    expect(hz).toHaveLength(1);
    expect(hz[0].kind).toBe('tidal');
    expect(Math.abs(hz[0].from - 300)).toBeLessThan(5);
    expect(Math.abs(hz[0].to - 700)).toBeLessThan(5);
  });

  const hazards = [{ kind: 'tidal' as const, from: 1000, to: 1400 }, { kind: 'range' as const, from: 3000, to: 5000 }];
  const fix = (along: number) => ({ along, off: 2 }) as Parameters<Guide['update']>[0];

  it('says so once, shortly before each stretch, and buzzes', () => {
    const g = new Guide([], 8000, 'km', false, hazards);
    expect(g.update(fix(500), 5, 0)).toBeNull();
    const said = g.update(fix(880), 5, 10)!;
    expect(said.text).toMatch(/^Take care\. The next 400 metres is covered at high tide/);
    expect(said.alert).toBe(true);
    expect(g.update(fix(950), 5, 20)).toBeNull();
    expect(g.update(fix(1200), 5, 30)).toBeNull();
    expect(g.update(fix(2900), 5, 40)!.text).toMatch(/crosses a military firing range.*red flags/);
    expect(g.update(fix(4000), 5, 50)).toBeNull();
  });

  it('says nothing of a stretch joined half way along, where it is too late to choose', () => {
    const g = new Guide([], 8000, 'km', false, hazards);
    expect(g.update(fix(1300), 5, 0)).toBeNull();
  });

  it('warns a runner from further back', () => {
    const walk = new Guide([], 8000, 'km', false, hazards);
    const run = new Guide([], 8000, 'km', true, hazards);
    expect(walk.update(fix(780), 5, 0)).toBeNull();
    expect(run.update(fix(780), 5, 0)!.text).toMatch(/high tide/);
  });

  it('shows it on the bar for as long as it applies', () => {
    expect(hazardNear(hazards, 500, 'km')).toBeNull();
    expect(hazardNear(hazards, 900, 'km')).toBe('🌊 Covered at high tide in 100 m: only with the tide out');
    expect(hazardNear(hazards, 1300, 'km')).toMatch(/^🌊 Covered at high tide for 100 m more/);
    expect(hazardNear(hazards, 1500, 'km')).toBeNull();
    expect(hazardNear(hazards, 4000, 'km')).toMatch(/^🚩 Firing range for 1(\.0)? km more: only if it is open/);
    expect(hazardNear(undefined, 4000, 'km')).toBeNull();
  });

  it('turns the stretches round with the route', () => {
    const r = { coords: [LAT0, LON0, LAT0 + 0.01, LON0], length: 8000, hazards, highlights: [], start: { lat: LAT0, lon: LON0 }, end: { lat: LAT0 + 0.01, lon: LON0 }, ascent: 0, descent: 0, minutes: 100, profile: null, shape: 'linear' } as unknown as RouteResult;
    expect(reverseRoute(r, 4.5).hazards).toEqual([{ kind: 'range', from: 3000, to: 5000 }, { kind: 'tidal', from: 6600, to: 7000 }]);
  });

  it('opens a note on the map at the middle of the route', () => {
    expect(reportLink({ coords: [54, -3, 54.01, -3.01, 54.02, -3.02, 54.03, -3.03] })).toBe('https://www.openstreetmap.org/note/new#map=15/54.02000/-3.02000');
  });
});
