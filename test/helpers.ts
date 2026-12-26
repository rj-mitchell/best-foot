/** Node-side stand-ins for the browser pieces of the engine, for tests and scripts. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import type { PngLoader } from '../src/engine/elevation';
import { Graph } from '../src/engine/graph';
import type { FetchLike, ParsedArea } from '../src/engine/osm';

/** fetch with an identifying User-Agent, which the open data services ask for. */
export const nodeFetch: FetchLike = (url, init = {}) =>
  fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), 'User-Agent': 'trails-walking-app/0.1 (development)' } });

export const pngLoader: PngLoader = async (url) => {
  const res = await nodeFetch(url);
  if (!res.ok) throw new Error(`DEM ${res.status}`);
  const png = PNG.sync.read(Buffer.from(await res.arrayBuffer()));
  return { width: png.width, height: png.height, data: png.data };
};

export function loadArea(name: string): ParsedArea {
  const file = new URL(`./fixtures/${name}.json.gz`, import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(file)).toString()) as ParsedArea;
}

export function loadGraph(name: string): Graph {
  const a = loadArea(name);
  return Graph.build(a.ways, a.routes, a.pois);
}

/** A key-value store kept as JSON files, so scripts don't re-download map data. */
export class FileKV {
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  private file(key: string) {
    return `${this.dir}/${key.replace(/[^\w.-]/g, '_')}.json.gz`;
  }
  async get<T>(key: string): Promise<T | undefined> {
    const f = this.file(key);
    return existsSync(f) ? (JSON.parse(gunzipSync(readFileSync(f)).toString()) as T) : undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    writeFileSync(this.file(key), gzipSync(JSON.stringify(value)));
  }
}
