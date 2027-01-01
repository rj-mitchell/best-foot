import { describe, expect, it } from 'vitest';
import { bearing, fastDist, haversine, inScotland, projectOnSegment, tileBBox, tilesForBBox } from '../src/engine/geo';
import { resample, walkingMinutes } from '../src/engine/elevation';
import { buildQuery, parseOverpass, splitIntoTiles } from '../src/engine/osm';
import { classifyWay } from '../src/engine/profile';
import { search, shortestPath, stripSpurs, walkCoords, walkStats } from '../src/engine/route';
import { findHighlights, generateLinear, generateLoops, overlap, pickDiverse } from '../src/engine/suggest';
import { nameRide, summarise, ukDay, ukDayOf, type Journey } from '../src/engine/transit';
import { cumulative, locate, pointAt } from '../src/ui/follow';
import { toGpx } from '../src/ui/gpx';
import { loadArea, loadGraph } from './helpers';

const KESWICK = { lat: 54.6006, lon: -3.1378 };
const LATRIGG = { lat: 54.6119, lon: -3.1183 };

describe('geo', () => {
  it('measures distance and bearing', () => {
    expect(haversine(54.6, -3.13, 54.6, -3.13)).toBe(0);
    // One degree of latitude is about 111.2 km.
    expect(haversine(54, -3, 55, -3) / 1000).toBeCloseTo(111.2, 0);
    expect(fastDist(54.6, -3.13, 54.61, -3.12)).toBeCloseTo(haversine(54.6, -3.13, 54.61, -3.12), 0);
    expect(bearing(54, -3, 55, -3)).toBeCloseTo(0, 5);
    expect(bearing(54, -3, 54, -2)).toBeGreaterThan(85);
  });

  it('projects a point onto a segment', () => {
    const p = projectOnSegment(54.001, -3.0, 54.0, -3.01, 54.0, -2.99);
    expect(p.t).toBeCloseTo(0.5, 2);
    expect(p.dist).toBeCloseTo(111.2, 0);
  });

  it('covers a bounding box with tiles', () => {
    const box = { south: 54.56, west: -3.2, north: 54.64, east: -3.08 };
    const tiles = tilesForBBox(box, 12);
    expect(tiles.length).toBeGreaterThanOrEqual(2);
    for (const t of tiles) {
      const b = tileBBox(t);
      expect(b.west).toBeLessThan(box.east);
      expect(b.east).toBeGreaterThan(box.west);
    }
  });
});

describe('walking profile', () => {
  it('prefers rights of way to roads', () => {
    const footpath = classifyWay({ highway: 'path', designation: 'public_footpath' }, false)!;
    const lane = classifyWay({ highway: 'unclassified' }, false)!;
    const aRoad = classifyWay({ highway: 'primary' }, false)!;
    expect(footpath.kind).toBe('path');
    expect(footpath.rightOfWay).toBe(true);
    expect(footpath.factor).toBeLessThan(lane.factor);
    expect(lane.factor).toBeLessThan(aRoad.factor);
  });

  it('refuses private ways unless a right of way is recorded', () => {
    // Busier roads cost more, a pavement helps less the busier the road, and a street is not an open road.
    const f = (tags: Record<string, string>, builtUp = false) => classifyWay(tags, false, builtUp)!.factor;
    expect(f({ highway: 'primary' })).toBeGreaterThan(f({ highway: 'secondary' }));
    expect(f({ highway: 'secondary' })).toBeGreaterThan(f({ highway: 'tertiary' }));
    expect(f({ highway: 'tertiary' })).toBeGreaterThan(f({ highway: 'unclassified' }));
    expect(f({ highway: 'primary', sidewalk: 'both' })).toBeLessThan(f({ highway: 'primary' }));
    expect(f({ highway: 'primary', sidewalk: 'both' })).toBeGreaterThan(f({ highway: 'secondary', sidewalk: 'both' }));
    // A pavement drawn separately is still a pavement.
    expect(f({ highway: 'secondary', 'sidewalk:both': 'separate' })).toBe(f({ highway: 'secondary', sidewalk: 'both' }));
    // In a village, or under a 30 limit, a pavement is assumed unless the map says there is none.
    expect(f({ highway: 'secondary' }, true)).toBe(f({ highway: 'secondary', sidewalk: 'both' }));
    expect(f({ highway: 'secondary', maxspeed: '30 mph' })).toBe(f({ highway: 'secondary', sidewalk: 'both' }));
    expect(f({ highway: 'secondary', maxspeed: '60 mph' })).toBe(f({ highway: 'secondary' }));
    expect(f({ highway: 'secondary', sidewalk: 'no' }, true)).toBeGreaterThan(f({ highway: 'secondary' }, true));
    expect(f({ highway: 'secondary', sidewalk: 'no' }, true)).toBeLessThan(f({ highway: 'secondary', sidewalk: 'no' }));
    expect(classifyWay({ highway: 'track', access: 'private' }, false)).toBeNull();
    expect(classifyWay({ highway: 'footway', foot: 'no' }, false)).toBeNull();
    expect(classifyWay({ highway: 'track', access: 'private', designation: 'public_footpath' }, false)).not.toBeNull();
    expect(classifyWay({ highway: 'service', access: 'private', foot: 'yes' }, false)).not.toBeNull();
    expect(classifyWay({ highway: 'motorway' }, false)).toBeNull();
  });

  it('flags tracks with no recorded right for walkers', () => {
    expect(classifyWay({ highway: 'track' }, false)!.unverified).toBe(true);
    expect(classifyWay({ highway: 'track' }, true)!.unverified).toBe(false);
    expect(classifyWay({ highway: 'track', designation: 'public_bridleway' }, false)!.unverified).toBe(false);
  });
});

describe('overpass data', () => {
  it('builds a query for the box', () => {
    const q = buildQuery({ south: 54.5, west: -3.2, north: 54.6, east: -3.1 });
    // Every statement is kept to the box…
    const box = '(54.50000,-3.20000,54.60000,-3.10000)';
    const statements = q.split('\n').filter((l) => /^  (way|node|nwr|wr|rel)\[/.test(l));
    expect(statements.length).toBeGreaterThan(30);
    const beyond = statements.filter((l) => !l.endsWith(box + ';'));
    // …except motorways, which are looked for a little past its edge.
    expect(beyond).toEqual(['  way[highway~"^(motorway|motorway_link)$"](54.49700,-3.20540,54.60300,-3.09460);']);
    expect(q).toContain('route~"^(hiking|foot)$"');
  });

  it('parses ways, route membership and points of interest', () => {
    const area = parseOverpass({
      elements: [
        { type: 'way', id: 1, nodes: [10, 11], geometry: [{ lat: 54, lon: -3 }, { lat: 54.001, lon: -3 }], tags: { highway: 'path', source: 'survey' } },
        { type: 'way', id: 2, nodes: [11, 12], geometry: [{ lat: 54.001, lon: -3 }, { lat: 54.002, lon: -3 }], tags: { highway: 'track' } },
        { type: 'relation', id: 99, tags: { type: 'route', route: 'hiking', name: 'Test Way' } },
        { type: 'way', id: 1 },
        { type: 'node', id: 5, lat: 54.0005, lon: -3, tags: { natural: 'peak', name: 'Test Pike', ele: '612' } },
        { type: 'way', id: 7, bounds: { minlat: 54, minlon: -3.01, maxlat: 54.01, maxlon: -3 }, tags: { natural: 'water', name: 'Test Tarn' } },
        { type: 'way', id: 8, bounds: { minlat: 54, minlon: -3.0001, maxlat: 54.0001, maxlon: -3 }, tags: { natural: 'water', name: 'Duck Pond' } },
      ],
    });
    expect(area.ways).toHaveLength(2);
    expect(area.ways[0].tags).toEqual({ highway: 'path' });
    expect(area.routes).toEqual([{ id: 99, name: 'Test Way', ref: undefined, network: undefined, ways: [1] }]);
    expect(area.pois.map((p) => p.name)).toEqual(['Test Pike', 'Test Tarn']);
    expect(area.pois[0].ele).toBe(612);

    const tiles = splitIntoTiles(area, tilesForBBox({ south: 54, west: -3.001, north: 54.002, east: -2.999 }, 12), 0);
    expect(tiles.some((t) => t.ways.length === 2)).toBe(true);
  });
});

describe('graph and routing (Keswick fixture)', () => {
  const g = loadGraph('keswick');

  it('builds one large connected network', () => {
    expect(g.vertexCount).toBeGreaterThan(3000);
    const biggest = Math.max(...g.compLen);
    const total = g.compLen.reduce((a, b) => a + b, 0);
    expect(biggest / total).toBeGreaterThan(0.9);
  });

  it('collapses plain shape points into edges', () => {
    const nodes = loadArea('keswick').ways.reduce((n, w) => n + w.nodes.length, 0);
    expect(g.vertexCount).toBeLessThan(nodes / 3);
  });

  it('snaps to the network, splitting an edge when needed', () => {
    const before = g.vertexCount;
    const a = g.snap(KESWICK)!;
    expect(a.dist).toBeLessThan(30);
    expect(g.vertexCount).toBeGreaterThanOrEqual(before);
    expect(g.snap({ lat: 54.0, lon: -3.9 })).toBeNull();
  });

  it('routes from the town up Latrigg, mostly off-road', () => {
    const a = g.snap(KESWICK)!.vertex;
    const b = g.snap(LATRIGG)!.vertex;
    const walk = shortestPath(g, a, b)!;
    const stats = walkStats(g, walk);
    expect(stats.length).toBeGreaterThan(2000);
    expect(stats.length).toBeLessThan(4500);
    expect((stats.byKind.path + stats.byKind.track) / stats.length).toBeGreaterThan(0.5);
    const coords = walkCoords(g, walk);
    expect(fastDist(coords[0], coords[1], KESWICK.lat, KESWICK.lon)).toBeLessThan(40);
    // The search tree agrees with the point-to-point search.
    const tree = search(g, a);
    expect(tree.len[b]).toBeCloseTo(stats.length, 3);
  });

  it('removes there-and-back spurs', () => {
    const a = g.snap(KESWICK)!.vertex;
    const b = g.snap(LATRIGG)!.vertex;
    const out = shortestPath(g, a, b)!;
    const there = { vertices: [...out.vertices, ...[...out.vertices].reverse().slice(1)], edges: [...out.edges, ...[...out.edges].reverse()] };
    expect(stripSpurs(there).edges).toHaveLength(0);
  });

  it('suggests circular walks of the requested length', () => {
    const s = g.snap(KESWICK)!.vertex;
    for (const target of [5000, 9000]) {
      const cands = generateLoops(g, s, target);
      const top = pickDiverse(g, cands, 4);
      expect(top.length).toBeGreaterThanOrEqual(3);
      for (const c of top) {
        expect(Math.abs(c.stats.length - target) / target).toBeLessThan(0.25);
        // Starts and ends at the same place.
        expect(c.walk.vertices[0]).toBe(c.walk.vertices[c.walk.vertices.length - 1]);
      }
      // The best suggestion is a real circuit, not a there-and-back.
      expect(top[0].shape).not.toBe('out-and-back');
      expect(top[0].stats.repeated / top[0].stats.length).toBeLessThan(0.3);
      // And the suggestions differ from one another.
      for (let i = 1; i < top.length; i++) expect(overlap(g, top[0], top[i])).toBeLessThanOrEqual(0.6);
    }
  });

  it('suggests one-way walks ending at stops the right distance away', () => {
    const s = g.snap(KESWICK)!.vertex;
    const stops = [
      { name: 'Grange Bridge', lat: 54.5463, lon: -3.1575 },
      { name: 'Too close', lat: 54.6015, lon: -3.135 },
      { name: 'Nowhere near a path', lat: 54.2, lon: -3.9 },
    ];
    const cands = generateLinear(g, s, 8500, stops);
    expect(cands).toHaveLength(1);
    expect(cands[0].stop).toBe(0);
    expect(cands[0].shape).toBe('linear');
    expect(Math.abs(cands[0].stats.length - 8500) / 8500).toBeLessThan(0.2);
  });

  it('notices named features beside a route', () => {
    const a = g.snap(KESWICK)!.vertex;
    const b = g.snap(LATRIGG)!.vertex;
    const coords = walkCoords(g, shortestPath(g, a, b)!);
    const names = findHighlights(g.pois, coords).map((h) => h.name);
    expect(names).toContain('Latrigg');
  });
});

describe('elevation helpers', () => {
  it('resamples a line at even spacing', () => {
    const { pts, dist } = resample([54, -3, 54.009, -3], 100);
    expect(dist[1] - dist[0]).toBeCloseTo(100, 5);
    expect(dist[dist.length - 1]).toBeCloseTo(fastDist(54, -3, 54.009, -3), 0);
    expect(pts.length).toBe(dist.length * 2);
  });

  it("applies Naismith's rule", () => {
    expect(walkingMinutes(5000, 0, 5)).toBe(60);
    expect(walkingMinutes(5000, 600, 5)).toBe(120);
  });
});

describe('timetable summaries', () => {
  const journey = (hhmm: string, line = '555', mins = 30): Journey => {
    const depart = `2027-01-05T${hhmm}:00Z`;
    return {
      depart,
      arrive: new Date(Date.parse(depart) + mins * 60000).toISOString(),
      firstRide: depart,
      minutes: mins,
      walkBefore: 2,
      walkAfter: 3,
      rides: [{ mode: 'BUS', line, label: `Bus ${line}`, from: 'Stop A', to: 'Stop B', fromPos: KESWICK, toPos: LATRIGG, depart, arrive: depart }],
    };
  };

  it('groups journeys by service and works out the frequency', () => {
    const s = summarise([journey('09:00'), journey('09:30'), journey('10:00'), journey('10:30'), journey('12:15', 'X4', 45), journey('09:30')]);
    expect(s).toHaveLength(2);
    expect(s[0].label).toBe('Bus 555');
    expect(s[0].journeys).toHaveLength(4);
    expect(s[0].headway).toEqual({ lo: 30, hi: 30 });
    expect(s[1].label).toBe('Bus X4');
    expect(s[1].headway).toBeUndefined();
  });

  it('names trains by operator and groups them whatever the train', () => {
    expect(nameRide({ mode: 'REGIONAL_RAIL', routeShortName: '', routeLongName: 'Northern', displayName: 'NT614800', agencyName: 'Northern' }).label).toBe('Train (Northern)');
    expect(nameRide({ mode: 'SUBWAY', routeShortName: 'Victoria', agencyName: 'London Underground (TfL)' }).label).toBe('Victoria line');
    expect(nameRide({ mode: 'BUS', routeShortName: '78', agencyName: 'Stagecoach' }).label).toBe('Bus 78');
    const train = (hhmm: string, operator: string): Journey => {
      const j = journey(hhmm);
      j.rides[0] = { ...j.rides[0], mode: 'REGIONAL_RAIL', line: operator, label: `Train (${operator})` };
      return j;
    };
    const s = summarise([train('08:36', 'Northern'), train('09:35', 'Northern'), train('10:36', 'Northern'), train('06:42', 'EMR')]);
    expect(s).toHaveLength(1);
    expect(s[0].label).toBe('Train');
    expect(s[0].journeys).toHaveLength(4);
  });

  it('treats journeys with a change as one service however the buses combine', () => {
    const change = (hhmm: string, first: string, second: string): Journey => {
      const j = journey(hhmm, first, 55);
      j.rides.push({ ...j.rides[0], line: second, label: `Bus ${second}`, from: 'Stop B', to: 'Stop C' });
      return j;
    };
    const s = summarise([change('09:00', '12', '28'), change('09:30', '14', '28'), change('10:00', '12', '29'), change('10:30', '12', '28')]);
    expect(s).toHaveLength(1);
    expect(s[0].label).toBe('Bus 12 or 14 then Bus 28 or 29');
    expect(s[0].changes).toBe(1);
    expect(s[0].headway).toEqual({ lo: 30, hi: 30 });
  });

  it('knows when a UK day starts, in winter and summer', () => {
    expect(ukDay('2027-01-05').start.toISOString()).toBe('2027-01-05T00:00:00.000Z');
    expect(ukDay('2027-07-05').start.toISOString()).toBe('2027-07-04T23:00:00.000Z');
    expect(ukDayOf(new Date('2027-07-04T23:30:00Z'))).toBe('2027-07-05');
  });
});

describe('following a route', () => {
  // A square loop of about 400 m a side, starting and ending at the same corner.
  const loop = [54, -3, 54.0036, -3, 54.0036, -2.9939, 54, -2.9939, 54, -3];
  const cum = cumulative(loop);

  it('starts a circular walk at the beginning, not the end', () => {
    const p = locate(loop, cum, { lat: 54.00001, lon: -3.00001 }, null);
    expect(p.along).toBeLessThan(20);
  });

  it('tracks progress and distance off the route', () => {
    const first = locate(loop, cum, { lat: 54.0018, lon: -3.0003 }, null);
    expect(first.along).toBeCloseTo(200, -1);
    expect(first.off).toBeCloseTo(19.5, 0);
    const later = locate(loop, cum, { lat: 54.0001, lon: -2.9939 }, { ...first, along: 1150, segment: 2 });
    expect(later.along).toBeGreaterThan(1100);
    const end = pointAt(loop, cum, cum[cum.length - 1]);
    expect(end.lat).toBeCloseTo(54, 6);
  });

  it('exports GPX', () => {
    const gpx = toGpx({
      id: 'r1', title: 'Test & <walk>', shape: 'loop', coords: loop, length: 1600, minutes: 20, ascent: 0, descent: 0, profile: null,
      byKind: { path: 1600, track: 0, lane: 0, road: 0 }, rightOfWay: 0, unverified: 0, demanding: 0, repeated: 0, trails: [],
      highlights: [{ id: 'n1', kind: 'peak', name: 'Test Pike', lat: 54.002, lon: -3, at: 200 }],
      start: { lat: 54, lon: -3 }, end: { lat: 54, lon: -3 },
    });
    expect(gpx).toContain('<trkpt lat="54.003600" lon="-3.000000"/>');
    expect(gpx).toContain('Test &#38; &#60;walk&#62;');
    expect(gpx.match(/<trkpt/g)).toHaveLength(5);
  });
});

describe('Scotland', () => {
  it('is told from England, Northern Ireland and the Isle of Man', () => {
    const at = (lat: number, lon: number) => inScotland({ lat, lon });
    // Edinburgh, Gretna, Stranraer, Campbeltown, Port Ellen on Islay, Kirk Yetholm, Lerwick.
    for (const [lat, lon] of [[55.95, -3.19], [55.0, -3.07], [54.9, -5.03], [55.42, -5.6], [55.63, -6.19], [55.547, -2.275], [60.15, -1.15]])
      expect(at(lat, lon), `${lat},${lon}`).toBe(true);
    // Berwick, Carlisle, Kielder, Wooler, Belfast, Rathlin Island, Douglas, Keswick.
    for (const [lat, lon] of [[55.77, -2.0], [54.89, -2.93], [55.234, -2.581], [55.547, -2.01], [54.6, -5.93], [55.29, -6.2], [54.15, -4.48], [54.6, -3.14]])
      expect(at(lat, lon), `${lat},${lon}`).toBe(false);
  });

  it('needs no recorded right of way for a path or a track', () => {
    const track = { highway: 'track' };
    expect(classifyWay(track, false)!.unverified).toBe(true);
    expect(classifyWay(track, false, false, true)!.unverified).toBe(false);
    expect(classifyWay(track, false, false, true)!.rightOfWay).toBe(true);
    expect(classifyWay({ highway: 'path' }, false, false, true)!.factor).toBe(classifyWay({ highway: 'path', designation: 'public_footpath' }, false)!.factor);
    // Private is still private, and a drive is still somebody's drive.
    expect(classifyWay({ highway: 'track', access: 'private' }, false, false, true)).toBeNull();
    expect(classifyWay({ highway: 'service' }, false, false, true)!.unverified).toBe(true);
  });
});

describe('the nearest path to a place', () => {
  it('is the same found quickly, looking only nearby, as found by going through every way', () => {
    const g = loadGraph('keswick');
    const plain = (p: { lat: number; lon: number }, reach: number) => {
      const pass = (least: number) => {
        let best = Infinity;
        let at = { lat: 0, lon: 0 };
        for (const w of g.ways) {
          if (!w.edges.length || w.tags.tidal === 'yes' || g.compLen[g.comp[g.edges[w.edges[0]].u]] < least) continue;
          const c = w.coords;
          for (let i = 0; i + 3 < c.length; i += 2) {
            const pr = projectOnSegment(p.lat, p.lon, c[i], c[i + 1], c[i + 2], c[i + 3]);
            if (pr.dist < best) (best = pr.dist), (at = pr);
          }
        }
        return best > reach ? null : { dist: best, ...at };
      };
      return pass(2000) ?? pass(0);
    };
    const places = g.pois.filter((_, i) => i % 7 === 0);
    expect(places.length).toBeGreaterThan(40);
    let found = 0;
    places.forEach((p, i) => {
      const reach = [80, 150, 600][i % 3];
      const want = plain(p, reach);
      const got = g.snap(p, reach);
      if (!want) return expect(got).toBeNull();
      found++;
      expect(got!.dist).toBeCloseTo(want.dist, 3);
      expect(got!.lat).toBeCloseTo(want.lat, 7);
      expect(got!.lon).toBeCloseTo(want.lon, 7);
    });
    expect(found).toBeGreaterThan(20);
    // And somewhere far from any path there is nothing to find.
    expect(g.snap({ lat: g.pois[0].lat + 1, lon: g.pois[0].lon }, 600)).toBeNull();
  });
});
