import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { tileKey, tilesForBBox, type Tile } from '../src/engine/geo';
import { Graph } from '../src/engine/graph';
import { isPlace, isWalkWay, nodeUses, packTile, splitIntoTiles, TILE_VERSION, TILE_ZOOM, TileStore, unpackTile, type FetchLike } from '../src/engine/osm';
import { loopBox } from '../src/engine/planner';
import type { KV, TileData } from '../src/engine/types';
import { loadArea } from './helpers';

const BASE = 'https://app.example/tiles';
const start = { lat: 54.6006, lon: -3.1347 };

function memoryKV(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    set: async <T>(k: string, v: T) => void data.set(k, v),
  };
}

/** A host with ready-made tiles for the Keswick fixture, less any tiles named in `leaveOut`. */
function host(opts: { built?: number; version?: number; leaveOut?: string[]; broken?: string[] } = {}) {
  const tiles = tilesForBBox(loopBox(start, 8000), TILE_ZOOM);
  const built = opts.built ?? 1_800_000_000_000;
  const data = new Map<string, TileData>();
  const area = loadArea('keswick');
  const uses = nodeUses(area.ways);
  for (const td of splitIntoTiles(area, tiles, built)) if (!opts.leaveOut?.includes(td.key)) data.set(td.key, td);
  const present: Record<string, number[]> = {};
  for (const key of data.keys()) {
    const [, x, y] = key.split('/').map(Number);
    (present[x] ??= []).push(y);
  }
  const asked = { manifest: 0, tiles: [] as string[], overpass: 0 };
  const fetchFn: FetchLike = async (url) => {
    if (url === `${BASE}/manifest.json`) {
      asked.manifest++;
      return new Response(JSON.stringify({ version: opts.version ?? TILE_VERSION, zoom: TILE_ZOOM, built, tiles: present }));
    }
    if (url.startsWith(BASE)) {
      const key = url.slice(BASE.length + 1).replace('.json.gz', '');
      asked.tiles.push(key);
      const td = data.get(key);
      if (!td || opts.broken?.includes(key)) return new Response('no', { status: 404 });
      const { fetchedAt: _, ...content } = td;
      return new Response(gzipSync(JSON.stringify(packTile(content, uses))));
    }
    asked.overpass++;
    return new Response(JSON.stringify({ elements: [] }));
  };
  return { tiles, data, asked, fetchFn, built };
}

describe('ready-made tiles', () => {
  it('lose nothing of the network by being packed small', () => {
    const area = loadArea('keswick');
    const tiles = tilesForBBox(loopBox(start, 8000), TILE_ZOOM);
    const whole = splitIntoTiles(area, tiles, 1);
    // Junctions are worked out a part of the country at a time, so a tile knows only those it can see:
    // here, each tile by itself, which is the least any tile will ever know.
    const packed = whole.map((td) => ({ ...unpackTile(packTile(td, nodeUses(td.ways))), fetchedAt: 1 }));
    const a = Graph.fromTiles(whole);
    const b = Graph.fromTiles(packed);
    expect(b.vlat.length).toBe(a.vlat.length);
    expect(b.edges.length).toBe(a.edges.length);
    const length = (g: Graph) => g.edges.reduce((sum, e) => sum + e.len, 0);
    expect(Math.abs(length(b) - length(a)) / length(a)).toBeLessThan(0.002);
    // Most points join nothing, and say so by having no id.
    const ids = packed.flatMap((t) => t.ways.flatMap((w) => w.nodes));
    expect(ids.filter((n) => n === 0).length).toBeGreaterThan(ids.length / 2);
    // Nothing has moved by more than a metre.
    const first = whole[0].ways[0];
    const same = packed[0].ways[0];
    expect(same.id).toBe(first.id);
    for (let i = 0; i < first.coords.length; i++) expect(Math.abs(same.coords[i] - first.coords[i])).toBeLessThan(1e-5);
  });

  it('are used instead of the map servers when the host has them', async () => {
    const h = host();
    const kv = memoryKV();
    const store = new TileStore(kv, h.fetchFn, ['https://overpass.example/api'], BASE + '/');
    const got = await store.ensureTiles(h.tiles);
    expect(got).toHaveLength(h.tiles.length);
    expect(got.map((t) => t.ways.length)).toEqual(h.tiles.map((t) => h.data.get(tileKey(t))!.ways.length));
    expect(got.every((t) => t.fetchedAt === h.built)).toBe(true);
    expect(h.asked.overpass).toBe(0);
    expect(h.asked.manifest).toBe(1);
    expect(h.asked.tiles.sort()).toEqual(h.tiles.map(tileKey).sort());
    await new Promise((r) => setTimeout(r, 10));
    expect(kv.data.size).toBe(h.tiles.length);
    // A second look needs nothing from the network.
    await store.ensureTiles(h.tiles);
    expect(h.asked.tiles).toHaveLength(h.tiles.length);
  });

  it('know which tiles are empty without asking for them', async () => {
    const sea = tileKey(tilesForBBox(loopBox(start, 8000), TILE_ZOOM)[0]);
    const h = host({ leaveOut: [sea] });
    const store = new TileStore(memoryKV(), h.fetchFn, ['https://overpass.example/api'], BASE);
    const got = await store.ensureTiles(h.tiles);
    expect(got).toHaveLength(h.tiles.length);
    expect(got.find((t) => t.key === sea)!.ways).toEqual([]);
    expect(h.asked.tiles).not.toContain(sea);
    expect(h.asked.overpass).toBe(0);
  });

  it('fall back to the map servers for a tile that cannot be fetched', async () => {
    const h = host();
    const bad = tileKey(h.tiles[2]);
    const h2 = host({ broken: [bad] });
    const store = new TileStore(memoryKV(), h2.fetchFn, ['https://overpass.example/api'], BASE);
    const got = await store.ensureTiles(h2.tiles);
    expect(got).toHaveLength(h2.tiles.length);
    expect(h2.asked.overpass).toBe(1);
  });

  it('are ignored when built for a different version of the app', async () => {
    const h = host({ version: TILE_VERSION + 1 });
    const store = new TileStore(memoryKV(), h.fetchFn, ['https://overpass.example/api'], BASE);
    await store.ensureTiles(h.tiles);
    expect(h.asked.tiles).toEqual([]);
    expect(h.asked.overpass).toBeGreaterThan(0);
  });

  it('replace older copies on the device when a newer set is built', async () => {
    const h = host({ built: 2_000_000_000_000 });
    const kv = memoryKV();
    const t: Tile = h.tiles[0];
    const old: TileData = { ...h.data.get(tileKey(t))!, fetchedAt: 1_900_000_000_000, pois: [] };
    kv.data.set('tile:' + old.key, old);
    const store = new TileStore(kv, h.fetchFn, ['https://overpass.example/api'], BASE);
    const got = await store.ensureTiles([t]);
    expect(got[0].fetchedAt).toBe(1_900_000_000_000);
    // The newer copy arrives in the background.
    await vi.waitFor(() => expect((kv.data.get('tile:' + old.key) as TileData).fetchedAt).toBe(2_000_000_000_000), { timeout: 5000 });
  });
});

describe('choosing what goes into a tile', () => {
  it('keeps every way the live query returned for the test area', () => {
    const ways = loadArea('keswick').ways;
    expect(ways.length).toBeGreaterThan(4000);
    expect(ways.filter((w) => !isWalkWay(w.tags))).toEqual([]);
  });

  it('follows the query on which ways and places count', () => {
    expect(isWalkWay({ highway: 'path' })).toBe(true);
    expect(isWalkWay({ highway: 'motorway' })).toBe(false);
    expect(isWalkWay({ highway: 'footway', footway: 'sidewalk' })).toBe(false);
    expect(isWalkWay({ highway: 'service' })).toBe(true);
    expect(isWalkWay({ highway: 'service', service: 'driveway' })).toBe(false);
    expect(isWalkWay({ highway: 'service', service: 'driveway', designation: 'public_footpath' })).toBe(true);
    expect(isPlace('node', { amenity: 'pub' })).toBe(true);
    expect(isPlace('node', { natural: 'peak' })).toBe(false);
    expect(isPlace('node', { natural: 'peak', name: 'Skiddaw' })).toBe(true);
    expect(isPlace('way', { natural: 'peak', name: 'Skiddaw' })).toBe(false);
    expect(isPlace('way', { natural: 'water', name: 'Derwent Water' })).toBe(true);
    expect(isPlace('node', { natural: 'water', name: 'Derwent Water' })).toBe(false);
    expect(isPlace('relation', { shop: 'bakery' })).toBe(false);
    expect(isPlace('relation', { tourism: 'picnic_site' })).toBe(true);
  });
});

describe('building tiles from an extract', () => {
  it('turns OpenStreetMap objects into the tiles the app reads', () => {
    const out = mkdtempSync(join(tmpdir(), 'tiles-'));
    try {
      // Two paths sharing a node, a driveway, a pub, a lake made of two ways, a waymarked route — and
      // some scenery: a river beside the first path and a wood around the end of the second.
      // Relations come first, as scripts/build-tiles.sh feeds them.
      const opl = [
        'r30 Tname=Derwent%20%Water,natural=water,type=multipolygon Mw20@outer,w21@outer',
        'r31 Tname=Cumbria%20%Way,route=hiking,type=route,network=rwn Mw10@,w11@,n1@',
        'n1 Tamenity=pub,name=The%20%Dog%20%&%20%Gun,opening_hours=Mo-Su%20%11:00-23:00,cuisine=pub x-3.1341 y54.6012',
        'n2 Tnatural=peak x-3.14 y54.61',
        'w10 Thighway=path,name=Lake%20%Path,source=survey Nn100x-3.1350y54.6000,n101x-3.1340y54.6010',
        'w11 Thighway=footway,designation=public_footpath Nn101x-3.1340y54.6010,n102x-3.1330y54.6020,n998xy,n999',
        'w12 Thighway=service,service=driveway Nn103x-3.1320y54.6000,n104x-3.1310y54.6000',
        'w20 T Nn200x-3.150y54.560,n201x-3.140y54.570',
        'w21 T Nn201x-3.140y54.570,n202x-3.130y54.590',
        'w40 Twaterway=river,name=River%20%Greta Nn400x-3.1352y54.6000,n401x-3.1342y54.6010',
        'w41 Tnatural=wood Nn410x-3.1345y54.6015,n411x-3.1315y54.6015,n412x-3.1315y54.6035,n413x-3.1345y54.6035,n410x-3.1345y54.6015',
        '',
      ].join('\n');
      const run = spawnSync('npx', ['tsx', 'scripts/build-tiles.ts', out, '2027-01-01'], { input: opl, encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
      expect(manifest).toMatchObject({ version: TILE_VERSION, zoom: TILE_ZOOM, data: '2027-01-01', count: 1 });
      const [x] = Object.keys(manifest.tiles);
      const y = manifest.tiles[x][0];
      const packed = JSON.parse(gunzipSync(readFileSync(join(out, String(TILE_ZOOM), x, `${y}.json.gz`))).toString());
      // Positions are written as whole-number steps, and ids only for the points that join paths.
      expect(packed.ways[0]).toMatchObject({ id: 10, n: [0, 100, 1, 101], c: [5460000, -313500, 100, 100] });
      const tile = unpackTile(packed) as ReturnType<typeof unpackTile> & { fetchedAt?: number };
      expect(tile.key).toBe(`${TILE_ZOOM}/${x}/${y}`);
      expect(tile.fetchedAt).toBeUndefined();
      expect(tile.ways.map((w: { id: number }) => w.id)).toEqual([10, 11]);
      // Beside the river all the way (1 = water at each point).
      expect(tile.ways[0]).toEqual({ id: 10, nodes: [100, 101], coords: [54.6, -3.135, 54.601, -3.134], tags: { highway: 'path', name: 'Lake Path' }, scenic: '11', beside: 'River Greta' });
      // Nodes outside the extract are dropped from the way that referred to them.
      expect(tile.ways[1].nodes).toEqual([101, 102]);
      // …and the second path leaves the river for the wood (2 = woodland).
      expect(tile.ways[1].scenic).toBe('12');
      expect(tile.routes).toEqual([{ id: 31, name: 'Cumbria Way', network: 'rwn', ways: [10, 11] }]);
      const pub = tile.pois.find((p: { kind: string }) => p.kind === 'pub');
      expect(pub).toMatchObject({ id: 'n1', name: 'The Dog & Gun', hours: 'Mo-Su 11:00-23:00', info: { cuisine: 'pub' } });
      const lake = tile.pois.find((p: { kind: string }) => p.kind === 'water');
      expect(lake).toMatchObject({ id: 'r30', name: 'Derwent Water', box: [54.56, -3.15, 54.59, -3.13] });
      expect(tile.pois).toHaveLength(2);

      // Fed the other way round, a lake's ways would be gone before anything said they made a lake.
      const lines = opl.split('\n');
      const wrong = spawnSync('npx', ['tsx', 'scripts/build-tiles.ts', out], { input: [...lines.slice(2), ...lines.slice(0, 2)].join('\n'), encoding: 'utf8' });
      expect(wrong.status).not.toBe(0);
      expect(wrong.stderr).toMatch(/relations first/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60000);
});
