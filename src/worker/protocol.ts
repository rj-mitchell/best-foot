/** Messages between the page and the engine worker. */
import type { BBox, LatLon } from '../engine/geo';
import type { Going } from '../engine/profile';
import type { RouteResult, StartPoint, SuggestRequest, SuggestResponse } from '../engine/planner';
import type { TransitInfo } from '../engine/transit';

export interface TrailFeatureProps {
  /** footpath | bridleway | path | track */
  c: string;
  /** Name of a waymarked route using this way, if any. */
  t?: string;
}

export interface TrailsGeoJSON {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: TrailFeatureProps;
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }[];
}

export interface Methods {
  suggest: { args: SuggestRequest; result: SuggestResponse };
  route: { args: { waypoints: LatLon[]; paceKmh: number; who?: Partial<Going> }; result: RouteResult };
  /** A walk given as a bare line (flat lat/lon), laid back on the paths. */
  trace: { args: { line: number[]; paceKmh: number; title?: string; shape?: string; who?: Partial<Going> }; result: RouteResult };
  transit: { args: { from: LatLon; to: LatLon; when: string }; result: TransitInfo };
  trails: { args: { bbox: BBox }; result: TrailsGeoJSON };
  /** Car parks and stations near a point; with `remote`, only if the point itself is away from any road. */
  starts: { args: { near: LatLon; remote?: boolean }; result: StartPoint[] };
  /** Start downloading the paths a search from here would need. */
  warm: { args: { start: LatLon; meters: number }; result: void };
}

export type Request = { [M in keyof Methods]: { id: number; method: M; args: Methods[M]['args'] } }[keyof Methods];

export type Reply =
  | { id: number; kind: 'progress'; message: string }
  /** Part of the answer, sent ahead of the rest. */
  | { id: number; kind: 'first'; result: unknown }
  | { id: number; kind: 'done'; result: unknown }
  | { id: number; kind: 'error'; message: string };
