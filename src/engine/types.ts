import type { LatLon } from './geo';

/** A walkable OpenStreetMap way, as stored in the tile cache. */
export interface OsmWay {
  id: number;
  /** OSM node ids, one per vertex — shared ids are how ways join up. */
  nodes: number[];
  /** Flat [lat0, lon0, lat1, lon1, …], same length ×2 as `nodes`. */
  coords: number[];
  tags: Record<string, string>;
  /**
   * Scenery at each point, one base-32 digit apiece (see scenic.ts): 1 beside water,
   * 2 in woodland, 4 in open country or a park, 8 on the coast, 16 somewhere grim
   * (industry, car parks, a motorway alongside). Absent when there is none.
   */
  scenic?: string;
  /** Ground to be warned about at each point of `coords` (see TIDAL and RANGE in scenic.ts), if any. */
  risk?: string;
  /** The named water it runs beside, if any: "River Ouse", "Derwent Water". */
  beside?: string;
  /** The named land it crosses, if any: "Epsom Downs", "Ilkley Moor", "Newton Wood". */
  on?: string;
  /** Where along it there is a stile to climb: positions in `nodes`. Absent when there is none. */
  stiles?: number[];
  /** …and where there is a kissing gate to squeeze through. */
  gates?: number[];
}

/** A waymarked walking route (OSM route relation), e.g. "Cumbria Way". */
export interface OsmRoute {
  id: number;
  name: string;
  ref?: string;
  /** iwn / nwn / rwn / lwn: international, national, regional, local. */
  network?: string;
  /** Ids of member ways inside the fetched area. */
  ways: number[];
}

export type PoiKind =
  | 'peak'
  | 'place'
  | 'viewpoint'
  | 'attraction'
  | 'pub'
  | 'cafe'
  | 'restaurant'
  | 'shop'
  | 'tap'
  | 'picnic'
  | 'parking'
  | 'toilets'
  | 'water'
  | 'wood'
  | 'waterfall'
  | 'historic'
  | 'church'
  | 'feature'
  | 'beach'
  | 'station';

export interface Poi extends LatLon {
  id: string;
  kind: PoiKind;
  name?: string;
  /** Elevation in metres for peaks, when tagged. */
  ele?: number;
  /**
   * For a peak of known height: metres to the nearest higher one on the map in
   * hand. Tells the top of a hill from the shoulders on the way up it. Worked
   * out when the paths are joined up (Graph.build), not stored.
   */
  dominance?: number;
  /**
   * For a peak: the number of the listed hill it is the summit of (see hills.ts), or 0 for none.
   * One place on the map per hill: a second cairn a stone's throw from the first is not the top
   * too. Settled when the paths are joined up (Graph.build), not stored in tiles.
   */
  hill?: number;
  /** place=* value (town, village, hamlet, …) for kind "place". */
  place?: string;
  /** Extent of area features (lakes, woods): [south, west, north, east]. */
  box?: [number, number, number, number];
  /** Opening hours as mapped (OpenStreetMap `opening_hours` syntax), for places to eat, drink or shop. */
  hours?: string;
  /** Whether food is served (pubs), when the map says either way. */
  food?: boolean;
  /** Whether dogs are welcome, when the map says either way. */
  dogs?: boolean;
  /** Has outdoor seating or a beer garden. */
  outdoor?: boolean;
  /** Web address, for checking details before setting off. */
  web?: string;
  /** What exactly it is, as the map has it: "castle", "stone_circle", "lighthouse", "cave_entrance"… */
  sub?: string;
  /** Other facts from the map worth showing (see INFO_TAGS in osm.ts), by OpenStreetMap tag. */
  info?: Record<string, string>;
}

/** Kinds of place where you can stop for something to eat or drink. */
export const REFRESHMENT_KINDS: readonly PoiKind[] = ['pub', 'cafe', 'restaurant'];
export const isRefreshment = (kind: PoiKind): boolean => kind === 'pub' || kind === 'cafe' || kind === 'restaurant';

export interface TileData {
  key: string;
  version: number;
  fetchedAt: number;
  ways: OsmWay[];
  routes: OsmRoute[];
  pois: Poi[];
}

/** What kind of ground an edge is, for stats and map styling. */
export type Kind = 'path' | 'track' | 'lane' | 'road';

/** Minimal async key-value store (IndexedDB in the app, memory in tests). */
export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
}

export class MemoryKV implements KV {
  private m = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return this.m.get(key) as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.m.set(key, value);
  }
}

export type Progress = (message: string) => void;
