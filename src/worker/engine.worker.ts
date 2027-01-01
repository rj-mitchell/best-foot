/// <reference lib="webworker" />
/** Runs the routing engine off the main thread so the map stays smooth. */
import { Elevation, type PngLoader } from '../engine/elevation';
import { hillsReady } from '../engine/hills-ready';
import { TileStore } from '../engine/osm';
import { Planner } from '../engine/planner';
import { remembering } from '../engine/remember';
import { TRANSITOUS } from '../engine/transit';
import type { TileData } from '../engine/types';
import { IdbKV } from './idb';
import type { Methods, Reply, Request, TrailsGeoJSON } from './protocol';

const pngLoader: PngLoader = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Elevation tile ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  return { width: img.width, height: img.height, data: img.data };
};

// Ready-made path tiles are looked for in a "tiles" folder beside the app, unless the build says
// where else they are. Once built, this script sits in the app's assets folder, one level down.
const appRoot = import.meta.env.DEV ? new URL('/', self.location.href) : new URL('..', self.location.href);
const readyTiles = (import.meta.env.VITE_TILES_URL as string | undefined) || new URL('tiles', appRoot).href;

const store = new IdbKV();
const planner = new Planner({
  tiles: new TileStore(store, fetch, undefined, readyTiles),
  elevation: new Elevation(pngLoader),
  // Stops and timetables asked for once are kept on the device for some hours: see remember.ts.
  fetchFn: remembering(store, (u, i) => fetch(u, i), TRANSITOUS),
});

/** Paths and tracks of the given tiles as map-ready lines. */
function trailsGeoJSON(tiles: TileData[]): TrailsGeoJSON {
  const features: TrailsGeoJSON['features'] = [];
  const seen = new Set<number>();
  for (const tile of tiles) {
    const trailOf = new Map<number, string>();
    for (const r of tile.routes) for (const id of r.ways) if (!trailOf.has(id)) trailOf.set(id, r.name);
    for (const w of tile.ways) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      const t = w.tags;
      const hw = t.highway;
      const trail = trailOf.get(w.id);
      const isPath = hw === 'path' || hw === 'footway' || hw === 'bridleway' || hw === 'steps' || hw === 'track';
      if (!isPath && !trail) continue;
      if ((t.access === 'private' || t.access === 'no' || t.foot === 'no' || t.foot === 'private') && !t.designation)
        continue;
      const d = t.designation ?? '';
      let c = 'path';
      if (/bridleway|byway/.test(d) || hw === 'bridleway') c = 'bridleway';
      else if (/footpath|core_path/.test(d)) c = 'footpath';
      else if (hw === 'track') c = 'track';
      else if (!isPath) c = 'road';
      const coordinates: [number, number][] = [];
      for (let i = 0; i < w.coords.length; i += 2) coordinates.push([w.coords[i + 1], w.coords[i]]);
      features.push({
        type: 'Feature',
        properties: trail ? { c, t: trail } : { c },
        geometry: { type: 'LineString', coordinates },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

const handlers: {
  [M in keyof Methods]: (
    args: Methods[M]['args'],
    progress: (m: string) => void,
    first: (r: Methods[M]['result']) => void,
  ) => Promise<Methods[M]['result']>;
} = {
  suggest: (args, progress, first) => planner.suggest(args, progress, first),
  route: (args, progress) => planner.route(args.waypoints, args.paceKmh, progress, args.who),
  trace: (args, progress) => planner.trace(args.line, args.paceKmh, args.title, args.shape, progress, args.who),
  transit: (args) => planner.transit(args.from, args.to, args.when),
  trails: async (args) => trailsGeoJSON(await planner.loadTiles(args.bbox)),
  warm: (args) => planner.warm(args.start, args.meters),
  starts: (args) => planner.startsNear(args.near, 2000, !!args.remote),
};

self.onmessage = async (ev: MessageEvent<Request>) => {
  const { id, method, args } = ev.data;
  const post = (r: Reply) => (self as unknown as Worker).postMessage(r);
  try {
    // Walks are chosen and described knowing which summits are on the hill lists: wait for those.
    if (method === 'suggest' || method === 'route' || method === 'trace') await hillsReady;
    const fn = handlers[method] as (a: unknown, p: (m: string) => void, f: (r: unknown) => void) => Promise<unknown>;
    const result = await fn(
      args,
      (message) => post({ id, kind: 'progress', message }),
      (part) => post({ id, kind: 'first', result: part }),
    );
    post({ id, kind: 'done', result });
  } catch (e) {
    post({ id, kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
