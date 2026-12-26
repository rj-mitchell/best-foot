/** Messages between the page and the engine worker. */
import type { BBox, LatLon } from '../engine/geo';
import type { RouteResult, SuggestRequest, SuggestResponse } from '../engine/planner';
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
  route: { args: { waypoints: LatLon[]; paceKmh: number }; result: RouteResult };
  transit: { args: { from: LatLon; to: LatLon; when: string }; result: TransitInfo };
  trails: { args: { bbox: BBox }; result: TrailsGeoJSON };
}

export type Request = { [M in keyof Methods]: { id: number; method: M; args: Methods[M]['args'] } }[keyof Methods];

export type Reply =
  | { id: number; kind: 'progress'; message: string }
  | { id: number; kind: 'done'; result: unknown }
  | { id: number; kind: 'error'; message: string };
