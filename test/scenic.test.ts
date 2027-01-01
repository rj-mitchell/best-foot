import { afterEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../src/engine/graph';
import { parseOverpass, type OverpassElement } from '../src/engine/osm';
import { shortestPath, walkStats } from '../src/engine/route';
import { COAST, GRIM, LOUD, OPEN, WATER, WOOD, isNamedLand, scenicFlags, markScenic, mergeScenic, scenicAlong, scenicClass, scenicName, type ScenicFeature } from '../src/engine/scenic';
import { interestOf } from '../src/engine/suggest';
import type { OsmWay, Poi } from '../src/engine/types';
import { factsOf, readAbout, servesOf, typeOf } from '../src/ui/about';
import { tilesFor } from '../src/ui/offline';

/** A way running east along a line of latitude, one point every ~65 m. */
function way(id: number, lat: number, lon0: number, points: number, tags: Record<string, string> = { highway: 'path' }, firstNode = id * 100): OsmWay {
  const coords: number[] = [];
  const nodes: number[] = [];
  for (let i = 0; i < points; i++) {
    coords.push(lat, lon0 + i * 0.001);
    nodes.push(firstNode + i);
  }
  return { id, nodes, coords, tags };
}
const flagsOf = (w: OsmWay) => w.nodes.map((_, i) => (w.scenic ? scenicFlags(w.scenic, i) : 0));
const ring = (s: number, w: number, n: number, e: number) => [s, w, s, e, n, e, n, w, s, w];

describe('scenery', () => {
  it('hears a motorway from a distance, and more so close to', () => {
    // A motorway running east–west, and a path heading north away from it: 50 m, 200 m, 280 m and 400 m off.
    const m = 1 / 111320;
    const path: OsmWay = { id: 1, nodes: [1, 2, 3, 4], coords: [54 + 50 * m, -3, 54 + 200 * m, -3, 54 + 280 * m, -3, 54 + 400 * m, -3], tags: { highway: 'path' } };
    markScenic([path], [{ ...scenicClass({ highway: 'motorway' })!, lines: [[54, -3.02, 54, -2.98]] }]);
    expect(flagsOf(path)).toEqual([GRIM | LOUD, GRIM, GRIM, 0]);
    // Both marks survive being stored as text.
    expect(scenicAlong(path.coords, path.scenic, 0, 3)).toMatchObject({ grim: expect.closeTo(290, -1), loud: expect.closeTo(75, -1) });
  });

  it('knows what counts, and what does not', () => {
    expect(scenicClass({ waterway: 'river' })).toMatchObject({ cls: 'water', area: false });
    expect(scenicClass({ waterway: 'river', tunnel: 'culvert' })).toBeNull();
    expect(scenicClass({ natural: 'coastline' })?.cls).toBe('coast');
    // A beach may be on a lake; the sea's own has the coastline along it.
    expect(scenicClass({ natural: 'beach' })?.cls).toBe('water');
    // Open hill country, however it is mapped.
    for (const natural of ['heath', 'fell', 'moor', 'grassland', 'bare_rock', 'scree']) expect(scenicClass({ natural })?.cls).toBe('open');
    expect(scenicClass({ landuse: 'forest' })?.cls).toBe('wood');
    expect(scenicClass({ leisure: 'nature_reserve' })?.cls).toBe('open');
    expect(scenicClass({ landuse: 'industrial' })?.cls).toBe('grim');
    expect(scenicClass({ amenity: 'parking' })?.cls).toBe('grim');
    expect(scenicClass({ amenity: 'parking', parking: 'underground' })).toBeNull();
    expect(scenicClass({ highway: 'motorway' })).toMatchObject({ cls: 'grim', area: false, reach: 300, loud: 120 });
    expect(scenicClass({ highway: 'primary' })).toMatchObject({ cls: 'grim', reach: 25 });
    expect(scenicClass({ highway: 'trunk' })).toEqual({ cls: 'grim', area: false, reach: 50 });
    expect(scenicClass({ highway: 'trunk', oneway: 'yes' })).toMatchObject({ reach: 100, loud: 40 });
    expect(scenicClass({ highway: 'primary', oneway: 'yes' })).toEqual({ cls: 'grim', area: false, reach: 25 });
    expect(scenicClass({ highway: 'secondary' })).toBeNull();
    expect(scenicClass({ highway: 'residential' })).toBeNull();
    expect(scenicClass({ landuse: 'farmland' })).toBeNull();
    expect(scenicClass({ waterway: 'stream', name: 'Sour Milk Gill' })).toMatchObject({ cls: 'water', area: false, reach: 25 });
    expect(scenicClass({ waterway: 'stream' })).toBeNull();
    expect(scenicClass({ waterway: 'stream', name: 'Winterbourne', intermittent: 'yes' })).toBeNull();
    // Rivers mapped under a bare name get their title back.
    expect(scenicName({ waterway: 'river', name: 'Ouse' })).toBe('River Ouse');
    expect(scenicName({ waterway: 'river', name: 'River Greta' })).toBe('River Greta');
    expect(scenicName({ waterway: 'river', name: 'Watendlath Beck' })).toBe('Watendlath Beck');
    expect(scenicName({ natural: 'water', name: 'Derwent Water' })).toBe('Derwent Water');
    expect(scenicName({ waterway: 'canal' })).toBeUndefined();
  });

  it('marks the points of a path beside water, in woods, in the open and somewhere grim', () => {
    const path = way(1, 54.0, -3.0, 12);
    const feats: ScenicFeature[] = [
      // A river 20 m north of the first three points only.
      { cls: 'water', area: false, lines: [[54.00018, -3.0005, 54.00018, -2.9979]] },
      // A wood around points 4–6, with a clearing around point 5.
      { cls: 'wood', area: true, lines: [ring(53.999, -2.9965, 54.001, -2.9935), ring(53.9995, -2.9954, 54.0005, -2.9946)] },
      // A car park around point 8, and a nature reserve around points 10–11.
      { cls: 'grim', area: true, lines: [ring(53.9996, -2.9925, 54.0004, -2.9915)] },
      { cls: 'open', area: true, lines: [ring(53.998, -2.9905, 54.002, -2.988)] },
      // A garden pond right beside point 7: too small to count.
      { cls: 'water', area: true, lines: [ring(54.00002, -2.99305, 54.00012, -2.99295)] },
    ];
    markScenic([path], feats);
    expect(flagsOf(path)).toEqual([WATER, WATER, WATER, 0, WOOD, 0, WOOD, 0, GRIM, 0, OPEN, OPEN]);
  });

  it('says which named land a path crosses, and not one whose corner it clips', () => {
    // Twelve points west to east. A down covers the first eight; a small wood inside it covers three of those.
    const over = way(1, 54.0, -3.0, 12);
    const clips = way(2, 54.0, -2.9905, 12);
    const down: ScenicFeature = { cls: 'open', area: true, name: 'Test Downs', lines: [ring(53.998, -3.001, 54.002, -2.9925)] };
    const wood: ScenicFeature = { cls: 'wood', area: true, name: 'Little Wood', lines: [ring(53.999, -2.9985, 54.001, -2.996)] };
    markScenic([over, clips], [down, wood]);
    expect(over.on).toBe('Test Downs');
    // The second path starts at the down's far edge and leaves it at once.
    expect(clips.on).toBeUndefined();
    // In the wood it is woodland and open down at once; the name is the down's, which more of the path is on.
    expect(flagsOf(over).slice(0, 8).every((f) => f & OPEN)).toBe(true);
    expect(flagsOf(over).some((f) => f & WOOD)).toBe(true);
    // A path wholly in the wood is in the wood.
    const inWood = way(3, 54.0, -2.998, 3);
    markScenic([inWood], [wood]);
    expect(inWood.on).toBe('Little Wood');
    // Land with no name says nothing.
    markScenic([inWood], [{ ...wood, name: undefined }]);
    expect(inWood.on).toBeUndefined();
    expect(isNamedLand('Epsom Downs')).toBe(true);
    expect(isNamedLand('Recreation Ground')).toBe(false);
    expect(isNamedLand('Tattenham Way Recreation Ground')).toBe(false);
    expect(isNamedLand('St Mary\'s Churchyard')).toBe(false);
  });

  it('counts a seafront as coast, and leaves plain paths unmarked', () => {
    const front = way(1, 54.0, -3.0, 3);
    const inland = way(2, 54.01, -3.0, 3);
    markScenic([front, inland], [{ cls: 'coast', area: false, lines: [[54.0008, -3.001, 54.0008, -2.997]] }]);
    expect(flagsOf(front)).toEqual([COAST, COAST, COAST]);
    expect(inland.scenic).toBeUndefined();
  });

  it('adds up what a stretch of path has, and joins what two downloads saw', () => {
    const w = way(1, 54.0, -3.0, 5);
    const along = scenicAlong(w.coords, '11020', 0, 4);
    const step = along.length / 4;
    expect(along.water).toBeCloseTo(1.5 * step, 3); // two points and half a step each side… less the end
    expect(along.wood).toBeCloseTo(step, 3);
    expect(along.grim).toBe(0);
    expect(along.appeal).toBeGreaterThan(0.1);
    expect(scenicAlong(w.coords, undefined, 0, 4).appeal).toBe(0);
    expect(mergeScenic('1100', '0012')).toBe('1112');
    expect(mergeScenic(undefined, '02')).toBe('02');
    // An industrial canal is half the draw of a country one.
    expect(scenicAlong(w.coords, 'hhhhh', 0, 4).appeal).toBeCloseTo(scenicAlong(w.coords, '11111', 0, 4).appeal / 2, 5);
  });
});

describe('routing with scenery', () => {
  /** Two ways from A to B of the same length and kind: a northern and a southern one. */
  function twoWays(north: string | undefined, south: string | undefined): { g: Graph; a: number; b: number; northId: number } {
    const mk = (id: number, lat: number, scenic?: string): OsmWay => ({
      id,
      nodes: [1, id * 10, id * 10 + 1, 2],
      coords: [54.0, -3.0, lat, -2.999, lat, -2.996, 54.0, -2.995],
      tags: { highway: 'path' },
      ...(scenic ? { scenic } : {}),
    });
    const g = Graph.build([mk(1, 54.001, north), mk(2, 53.999, south)], []);
    const a = g.snap({ lat: 54.0, lon: -3.0 }, 50)!.vertex;
    const b = g.snap({ lat: 54.0, lon: -2.995 }, 50)!.vertex;
    return { g, a, b, northId: 1 };
  }
  const wayOf = (g: Graph, a: number, b: number) => g.ways[g.edges[shortestPath(g, a, b)!.edges[0]].way].id;

  it('takes the riverside path when two are otherwise the same', () => {
    const { g, a, b } = twoWays(undefined, '1111');
    expect(wayOf(g, a, b)).toBe(2);
    const flipped = twoWays('1111', undefined);
    expect(wayOf(flipped.g, flipped.a, flipped.b)).toBe(1);
  });

  it('keeps away from the industrial estate', () => {
    const { g, a, b } = twoWays('gggg', undefined);
    expect(wayOf(g, a, b)).toBe(2);
    const flipped = twoWays(undefined, 'gggg');
    expect(wayOf(flipped.g, flipped.a, flipped.b)).toBe(1);
  });

  it('reports how much of a walk is scenic', () => {
    const { g, a, b } = twoWays(undefined, '0330');
    const stats = walkStats(g, shortestPath(g, a, b)!);
    expect(stats.scenic.water).toBeGreaterThan(200);
    expect(stats.scenic.water).toBeLessThan(stats.length);
    expect(stats.scenic.wood).toBeCloseTo(stats.scenic.water, 3);
    expect(stats.scenic.grim).toBe(0);
  });
});

describe('places of interest', () => {
  const place = (kind: Poi['kind'], sub?: string, info?: Record<string, string>): Poi => ({ id: 'n1', kind, lat: 54, lon: -3, name: 'X', sub, info });

  it('ranks the grand above the small, but counts the small', () => {
    const castle = interestOf(place('historic', 'castle'));
    const stone = interestOf(place('historic', 'standing_stone'));
    const well = interestOf(place('historic', 'well'));
    const memorial = interestOf(place('historic', 'memorial'));
    expect(castle).toBeGreaterThan(stone);
    expect(stone).toBeGreaterThan(well);
    expect(well).toBeGreaterThan(memorial);
    expect(memorial).toBeGreaterThan(0);
    expect(interestOf(place('feature', 'survey_point'))).toBeGreaterThan(0);
    expect(interestOf(place('church'))).toBeGreaterThan(0);
    expect(interestOf(place('pub'))).toBe(0);
    // Something with an encyclopedia article counts for more than the same thing without.
    expect(interestOf(place('church', undefined, { wikipedia: 'en:St Mary' }))).toBeGreaterThan(interestOf(place('church')));
    // A bare catalogue entry is not an article: every listed barn has one.
    expect(interestOf(place('church', undefined, { wikidata: 'Q1' }))).toBe(interestOf(place('church')));
  });

  it('reads landmarks, large and small, and what a pub serves, from the map', () => {
    const el = (id: number, tags: Record<string, string>): OverpassElement => ({ type: 'node', id, lat: 54, lon: -3, tags });
    const { pois } = parseOverpass({
      elements: [
        el(1, { historic: 'archaeological_site', site_type: 'stone_circle', name: 'Castlerigg', wikipedia: 'en:Castlerigg stone circle', 'historic:civilization': 'neolithic' }),
        el(2, { man_made: 'survey_point', name: 'Latrigg trig point' }),
        el(3, { amenity: 'place_of_worship', name: 'St Kentigern', denomination: 'anglican', listed_status: 'Grade II*' }),
        el(4, { amenity: 'pub', name: 'The Dog & Gun', cuisine: 'pub;hungarian', real_ale: 'yes', 'diet:vegetarian': 'yes', food: 'yes' }),
        el(5, { historic: 'memorial', memorial: 'bench', name: 'In memory of Fred' }),
        el(6, { waterway: 'waterfall', name: 'Aira Force', height: '20' }),
        el(7, { natural: 'spring', name: 'St Helen’s Well', description: 'A holy well, dressed each May.' }),
      ],
    });
    const byId = Object.fromEntries(pois.map((p) => [p.id, p]));
    expect(byId.n1).toMatchObject({ kind: 'historic', sub: 'stone_circle' });
    expect(typeOf(byId.n1)).toBe('Stone circle');
    expect(factsOf(byId.n1, 'km')).toEqual(['Neolithic']);
    expect(byId.n2).toMatchObject({ kind: 'feature', sub: 'survey_point' });
    expect(typeOf(byId.n2)).toBe('Trig point');
    expect(byId.n3.kind).toBe('church');
    expect(factsOf(byId.n3, 'km')).toEqual(['Grade II* listed', 'Anglican']);
    expect(servesOf(byId.n4)).toEqual(['Serves pub food and hungarian', 'real ale', 'vegetarian options']);
    // "yes" and "various" are what a mapper writes in place of a brewery's name: they are not one.
    const pub = (brewery: string, more: object = {}) => servesOf({ id: 'p', kind: 'pub', lat: 54, lon: -3, info: { brewery, ...more } } as never);
    expect(pub('yes;various')).toEqual(['beers from several breweries']);
    expect(pub('yes')).toEqual([]);
    expect(pub('Jennings;various')).toEqual(['beers from Jennings and others']);
    expect(pub('Jennings; Robinsons')).toEqual(['beers from Jennings and Robinsons']);
    expect(pub('free_house')).toEqual([]);
    expect(pub('yes', { cuisine: 'yes;pizza' })).toEqual(['Serves pizza']);
    expect(byId.n5).toBeUndefined();
    expect(factsOf(byId.n6, 'km')).toEqual(['20 m high']);
    expect(factsOf(byId.n6, 'mi')).toEqual(['66 ft high']);
    expect(byId.n7.info?.description).toBe('A holy well, dressed each May.');
    expect(typeOf(byId.n7)).toBe('Spring');
  });
});

describe('reading about a place', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it('fetches the article the map links to', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return reply({ type: 'standard', extract: 'Aira Force is a waterfall in the Lake District. It falls 20 metres.', content_urls: { mobile: { page: 'https://en.m.wikipedia.org/wiki/Aira_Force' } } });
    });
    const a = await readAbout({ id: 'n901', kind: 'waterfall', lat: 54.57, lon: -2.93, name: 'Aira Force', info: { wikipedia: 'en:Aira Force' } });
    expect(a).toEqual({ text: 'Aira Force is a waterfall in the Lake District. It falls 20 metres.', url: 'https://en.m.wikipedia.org/wiki/Aira_Force', source: 'Wikipedia' });
    expect(asked).toEqual(['https://en.wikipedia.org/api/rest_v1/page/summary/Aira_Force?redirect=true']);
  });

  it('finds an article of the same name nearby when the map links to none, and gives up quietly otherwise', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('list=geosearch')) return reply({ query: { geosearch: [{ title: 'Keswick, Cumbria' }, { title: 'Latrigg' }] } });
      if (url.includes('/summary/Latrigg')) return reply({ type: 'standard', extract: 'Latrigg is one of the lowest fells in the Lake District.', content_urls: {} });
      return reply({}, 404);
    });
    const hill = await readAbout({ id: 'n902', kind: 'peak', lat: 54.612, lon: -3.118, name: 'Latrigg' });
    expect(hill?.text).toMatch(/lowest fells/);
    expect(hill?.url).toBe('https://en.wikipedia.org/wiki/Latrigg');
    expect(await readAbout({ id: 'n903', kind: 'historic', sub: 'well', lat: 54.6, lon: -3.1, name: 'Nun’s Well' })).toBeNull();
  });

  it('falls back to a one-line description when there is no article', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('wbgetentities') ? reply({ entities: { Q42: { sitelinks: {}, descriptions: { en: { value: 'stone bridge in Cumbria, England' } } } } }) : reply({}, 404),
    );
    const a = await readAbout({ id: 'n904', kind: 'historic', sub: 'bridge', lat: 54.6, lon: -3.1, name: 'Old Bridge', info: { wikidata: 'Q42' } });
    expect(a).toEqual({ text: 'Stone bridge in Cumbria, England.', url: 'https://www.wikidata.org/wiki/Q42', source: 'Wikidata' });
  });
});

describe('keeping a map for offline use', () => {
  it('lists the map tiles around a walk at every zoom', () => {
    // About 3 km east from Keswick.
    const coords: number[] = [];
    for (let i = 0; i <= 30; i++) coords.push(54.6, -3.14 + i * 0.0015);
    const tiles = [...tilesFor(coords).values()];
    const at = (z: number) => tiles.filter((t) => t[0] === z);
    expect(at(14).length).toBeGreaterThanOrEqual(6);
    expect(at(14).length).toBeLessThanOrEqual(20);
    expect(at(5)).toHaveLength(1);
    expect(tiles.length).toBeLessThan(120);
    // The tile under the start is among them (zoom 14: x = 8048, y = 5213 for Keswick).
    expect(at(14).some((t) => t[1] === Math.floor(((-3.14 + 180) / 360) * 16384))).toBe(true);
    expect(tilesFor([]).size).toBe(0);
  });
});
