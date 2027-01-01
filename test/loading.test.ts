import { afterEach, describe, expect, it, vi } from 'vitest';
import { Elevation } from '../src/engine/elevation';
import { tileKey, tilesForBBox, type Tile } from '../src/engine/geo';
import { blocksOf, OverpassClient, splitIntoTiles, TILE_ZOOM, TileStore, type FetchLike } from '../src/engine/osm';
import { likedBy, loopBox, Planner, type Like, type RouteResult } from '../src/engine/planner';
import type { KV } from '../src/engine/types';
import { nextMorning } from '../src/engine/transit';
import { loadArea } from './helpers';

const A = 'https://a.example/api';
const B = 'https://b.example/api';
const ok = () => new Response(JSON.stringify({ elements: [] }), { status: 200 });
const busy = () => new Response('busy', { status: 429 });

function memoryKV(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    set: async <T>(k: string, v: T) => void data.set(k, v),
  };
}

const grid = (x0: number, y0: number, w: number, h: number): Tile[] => {
  const out: Tile[] = [];
  for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) out.push({ z: TILE_ZOOM, x, y });
  return out;
};

describe('choosing a map server', () => {
  afterEach(() => vi.useRealTimers());

  it('moves straight on when a server is busy, and goes back to the one that answered', async () => {
    const asked: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      asked.push(url);
      return url === A ? busy() : ok();
    };
    const client = new OverpassClient(fetchFn, [A, B]);
    const t0 = Date.now();
    await client.query('q');
    expect(asked).toEqual([A, B]);
    expect(Date.now() - t0).toBeLessThan(500);
    await client.query('q');
    expect(asked).toEqual([A, B, B]);
  });

  it('waits a few seconds, not longer, when every server is busy', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchFn: FetchLike = async () => (++calls <= 2 ? busy() : ok());
    const client = new OverpassClient(fetchFn, [A, B]);
    let told = 0;
    client.onBusy = () => told++;
    let done = false;
    const q = client.query('q').then(() => (done = true));
    await vi.advanceTimersByTimeAsync(2500);
    expect(done).toBe(false);
    expect(told).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    await q;
    expect(done).toBe(true);
    expect(calls).toBe(3);
  });

  it('asks a second server when the first is slow, and calls the first off', async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    let calledOff = false;
    const fetchFn: FetchLike = (url, init) => {
      asked.push(url);
      if (url === B) return Promise.resolve(ok());
      return new Promise((_, reject) => {
        init!.signal!.addEventListener('abort', () => {
          calledOff = true;
          reject(new Error('aborted'));
        });
      });
    };
    const client = new OverpassClient(fetchFn, [A, B]);
    const q = client.query('q');
    await vi.advanceTimersByTimeAsync(8000);
    expect(asked).toEqual([A]);
    await vi.advanceTimersByTimeAsync(1500);
    await q;
    expect(asked).toEqual([A, B]);
    expect(calledOff).toBe(true);
  });

  it('gives up promptly when every server rejects the query outright', async () => {
    const fetchFn: FetchLike = async () => new Response('bad', { status: 400 });
    const client = new OverpassClient(fetchFn, [A, B]);
    const t0 = Date.now();
    await expect(client.query('q')).rejects.toThrow(/Could not download/);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('splitting a download into queries', () => {
  it('fetches a 3×3 area in one query wherever it falls', () => {
    expect(blocksOf(grid(2011, 1305, 3, 3))).toHaveLength(1);
    expect(blocksOf(grid(2012, 1306, 3, 3))).toHaveLength(1);
  });

  it('splits larger areas into as few, evenly sized blocks as will do', () => {
    const four = blocksOf(grid(100, 100, 4, 4));
    expect(four).toHaveLength(4);
    expect(four.every((b) => b.length === 4)).toBe(true);
    expect(blocksOf(grid(100, 100, 7, 2))).toHaveLength(3);
    expect(blocksOf([])).toEqual([]);
  });
});

describe('the tile store', () => {
  it('downloads each tile once when two searches want it, two queries at a time', async () => {
    let running = 0;
    let most = 0;
    let queries = 0;
    const fetchFn: FetchLike = async () => {
      queries++;
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 20));
      running--;
      return ok();
    };
    const kv = memoryKV();
    const store = new TileStore(kv, fetchFn, [A]);
    const tiles = grid(2000, 1300, 6, 6);
    const [first, second] = await Promise.all([store.ensureTiles(tiles), store.ensureTiles(tiles.slice(0, 20))]);
    expect(first).toHaveLength(36);
    expect(second).toHaveLength(20);
    expect(queries).toBe(4);
    expect(most).toBe(2);
    await new Promise((r) => setTimeout(r, 10));
    expect(kv.data.size).toBe(36);
    // Everything is now to hand: nothing more is asked for.
    await store.ensureTiles(tiles);
    expect(queries).toBe(4);
  });

  it('reports a failed download instead of hanging', async () => {
    const fetchFn: FetchLike = async () => new Response('bad', { status: 400 });
    const store = new TileStore(memoryKV(), fetchFn, [A]);
    await expect(store.ensureTiles(grid(2000, 1300, 4, 1))).rejects.toThrow(/Could not download/);
  });
});

describe('a search', () => {
  const start = { lat: 54.6006, lon: -3.1347 };

  /** A planner whose map data is already cached, with flat ground and no timetable service. */
  function offlinePlanner(onMapRequest: () => void, rides?: FetchLike) {
    const area = loadArea('keswick');
    const kv = memoryKV();
    const tiles = tilesForBBox(loopBox(start, 8000), TILE_ZOOM);
    for (const td of splitIntoTiles(area, tiles, Date.now())) kv.data.set('tile:' + td.key, td);
    const flat = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < flat.length; i += 4) {
      flat[i] = 128;
      flat[i + 1] = 100;
      flat[i + 3] = 255;
    }
    const mapFetch: FetchLike = async () => {
      onMapRequest();
      return ok();
    };
    return new Planner({
      tiles: new TileStore(kv, mapFetch, [A]),
      elevation: new Elevation(async () => ({ width: 256, height: 256, data: flat })),
      fetchFn:
        rides ??
        (async () => {
          throw new Error('offline');
        }),
    });
  }

  it('hands over circular walks before the one-way ones are settled', async () => {
    let mapRequests = 0;
    const planner = offlinePlanner(() => mapRequests++);
    const order: string[] = [];
    let early: string[] = [];
    const res = await planner.suggest(
      { start, target: { kind: 'distance', meters: 8000 }, loops: true, linear: true, paceKmh: 4.5, depart: '2027-06-05T09:00:00Z' },
      (m) => order.push(m),
      (soFar) => {
        order.push('FIRST');
        early = soFar.routes.map((r) => r.id);
        expect(soFar.routes.every((r) => r.shape !== 'linear' && r.title)).toBe(true);
      },
    );
    expect(early.length).toBeGreaterThan(1);
    expect(order.indexOf('FIRST')).toBeLessThan(order.indexOf('Checking buses and trains…'));
    expect(res.routes.map((r) => r.id)).toEqual(early);
    expect(res.notes.join(' ')).toMatch(/Public transport information is unavailable/);
    expect(mapRequests).toBe(0);
  });

  it('goes by the morning\'s rides back when nothing runs at the time searched for', async () => {
    const asked: string[] = [];
    // A timetable service where nothing runs after eight at night, and whose timetables cannot be read.
    const rides: FetchLike = async (url) => {
      const u = new URL(url);
      if (!u.pathname.endsWith('/one-to-all')) throw new Error('no timetable');
      const time = u.searchParams.get('time')!;
      asked.push(time);
      const hour = new Date(time).getUTCHours();
      const stop = (stopId: string, name: string, lat: number, lon: number) => ({ place: { stopId, name, lat, lon, modes: ['BUS'] }, duration: 15, k: 1 });
      const all =
        hour >= 20 || hour < 5
          ? []
          : [stop('s1', 'Ashness Gate', 54.567, -3.135), stop('s2', 'Grange', 54.547, -3.158), stop('s3', 'Threlkeld', 54.618, -3.052), stop('s4', 'Little Crosthwaite', 54.64, -3.175), stop('s5', 'Braithwaite', 54.604, -3.196)];
      return new Response(JSON.stringify({ all }), { status: 200 });
    };
    const search = async (depart: string) => {
      const planner = offlinePlanner(() => undefined, rides);
      return planner.suggest({ start, target: { kind: 'distance', meters: 8000 }, loops: true, linear: true, paceKmh: 4.5, depart });
    };
    // Late on a winter evening: asked once for that night, then for nine the next morning.
    const night = await search('2027-01-05T21:30:00Z');
    expect(asked).toHaveLength(2);
    expect(new Date(asked[1]).getTime()).toBeGreaterThan(Date.parse('2027-01-06T09:00:00Z'));
    expect(new Date(asked[1]).getTime()).toBeLessThan(Date.parse('2027-01-06T13:00:00Z'));
    const oneWay = night.routes.filter((r) => r.shape === 'linear');
    expect(oneWay.length).toBeGreaterThan(0);
    expect(oneWay.every((r) => r.planFor === '2027-01-06T09:00:00.000Z')).toBe(true);
    expect(night.routes.filter((r) => r.shape !== 'linear').every((r) => r.planFor === undefined)).toBe(true);
    expect(night.notes.join(' ')).toMatch(/one-way walks go by Wednesday morning's buses and trains/);
    // In the daytime nothing of the kind is needed, or said.
    asked.length = 0;
    const day = await search('2027-01-05T10:00:00Z');
    expect(asked).toHaveLength(1);
    expect(day.routes.some((r) => r.shape === 'linear')).toBe(true);
    expect(day.routes.every((r) => r.planFor === undefined)).toBe(true);
    expect(day.notes.join(' ')).not.toMatch(/morning's buses/);
  });

  it('knows when the next morning is', () => {
    const iso = (d: Date) => d.toISOString();
    expect(iso(nextMorning(new Date('2027-01-05T21:30:00Z')))).toBe('2027-01-06T09:00:00.000Z');
    // After midnight, the morning is the same day's.
    expect(iso(nextMorning(new Date('2027-01-06T01:10:00Z')))).toBe('2027-01-06T09:00:00.000Z');
    // In summer, nine in Britain is eight by the world's clock.
    expect(iso(nextMorning(new Date('2027-06-05T20:00:00Z')))).toBe('2027-06-06T08:00:00.000Z');
    expect(iso(nextMorning(new Date('2027-06-05T10:00:00Z')))).toBe('2027-06-06T08:00:00.000Z');
  });

  it('has nothing to hand over early when only circular walks are wanted', async () => {
    const planner = offlinePlanner(() => undefined);
    let early = 0;
    const res = await planner.suggest(
      { start, target: { kind: 'distance', meters: 8000 }, loops: true, linear: false, paceKmh: 4.5, depart: '2027-06-05T09:00:00Z' },
      undefined,
      () => early++,
    );
    expect(early).toBe(0);
    expect(res.routes.length).toBeGreaterThan(1);
  });

  it('offers a car park only when the start is somewhere a walk cannot begin', async () => {
    const planner = offlinePlanner(() => undefined);
    // The middle of Keswick is on a street: nothing to suggest. Asked without the condition, there are car parks about.
    expect(await planner.startsNear(start, 2000, true)).toEqual([]);
    expect((await planner.startsNear(start)).length).toBeGreaterThan(0);
    // The top of Latrigg is a mile from any road.
    const fromSummit = await planner.startsNear({ lat: 54.6119, lon: -3.1178 }, 2000, true);
    expect(fromSummit.length).toBeGreaterThan(0);
    expect(fromSummit.some((s) => s.kind === 'parking')).toBe(true);
  });

  it('puts walks with more of what was asked for first', async () => {
    const planner = offlinePlanner(() => undefined);
    const ask = (likes: Like[]) =>
      planner.suggest({ start, target: { kind: 'distance', meters: 8000 }, loops: true, linear: false, paceKmh: 4.5, depart: '2027-06-05T09:00:00Z', likes });
    const mean = (rs: RouteResult[], f: (r: RouteResult) => number) => rs.reduce((a, r) => a + f(r), 0) / rs.length;
    const top = (r: RouteResult) => likedBy('summit', { stats: { length: r.length, scenic: r.scenic! }, highlights: r.highlights });
    const plain = await ask([]);
    const summit = await ask(['summit']);
    expect(summit.routes.length).toBeGreaterThan(1);
    expect(top(summit.routes[0])).toBeGreaterThan(0.5);
    // (No less than unasked: from Keswick the fells on the lists draw walks up them anyway.)
    expect(mean(summit.routes, top)).toBeGreaterThanOrEqual(mean(plain.routes, top));
    // Nothing is said when the wish was met.
    expect(summit.notes.join(' ')).not.toMatch(/summit/);
    // A wish that cannot be met is owned up to. (This map extract was saved without its lakes and rivers.)
    const water = await ask(['water']);
    expect(water.routes.length).toBeGreaterThan(1);
    expect(water.notes.join(' ')).toMatch(/No walk of this length from here spends much of its length beside water/);
  });

  it('warming up fetches exactly the tiles the search then uses', async () => {
    let queries = 0;
    const fetchFn: FetchLike = async () => {
      queries++;
      return ok();
    };
    const kv = memoryKV();
    const store = new TileStore(kv, fetchFn, [A]);
    const planner = new Planner({ tiles: store, elevation: new Elevation(async () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) })) });
    await planner.warm(start, 8000);
    const wanted = tilesForBBox(loopBox(start, 8000), TILE_ZOOM);
    expect(store.loaded().map((t) => t.key).sort()).toEqual(wanted.map(tileKey).sort());
    expect(queries).toBe(blocksOf(wanted).length);
  });
});
