/**
 * Open access land in England: the mountain, moor, heath, down and common
 * land that the Countryside and Rights of Way Act 2000 opens to walkers, paths
 * or no paths. From Natural England's own published map of it (Open
 * Government Licence), asked for a view at a time.
 *
 * Wales keeps its own map, which is not read here, and Scotland needs none:
 * there the right is to most land.
 */
import type { BBox } from '../engine/geo';

const SERVICE = 'https://services.arcgis.com/JJzESW51TqeY9uat/arcgis/rest/services/CRoW_Act_2000_Access_Layer/FeatureServer/0/query';

export interface AccessLand {
  type: 'FeatureCollection';
  features: unknown[];
}

export const NO_ACCESS_LAND: AccessLand = { type: 'FeatureCollection', features: [] };

/** Whether one box lies wholly inside another. */
const within = (a: BBox, b: BBox) => a.south >= b.south && a.north <= b.north && a.west >= b.west && a.east <= b.east;

let last: { box: BBox; zoom: number; data: AccessLand } | null = null;

/**
 * The access land in view. Asks for somewhat more than is showing, and does
 * not ask again while the view stays inside what it has.
 */
export async function accessLand(view: BBox, zoom: number, fetchFn: typeof fetch = fetch): Promise<AccessLand> {
  if (last && within(view, last.box) && zoom <= last.zoom + 2.5) return last.data;
  const padLat = (view.north - view.south) * 0.4;
  const padLon = (view.east - view.west) * 0.4;
  const box: BBox = { south: view.south - padLat, north: view.north + padLat, west: view.west - padLon, east: view.east + padLon };
  // Outlines no finer than the screen can show: about three pixels' worth.
  const fine = Math.max(0.00003, Math.min(0.001, (360 / (256 * 2 ** zoom)) * 3));
  const q = new URLSearchParams({
    where: '1=1',
    geometry: `${box.west.toFixed(4)},${box.south.toFixed(4)},${box.east.toFixed(4)},${box.north.toFixed(4)}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'OBJECTID',
    outSR: '4326',
    geometryPrecision: '5',
    maxAllowableOffset: fine.toFixed(5),
    f: 'geojson',
  });
  const res = await fetchFn(`${SERVICE}?${q}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as { features?: unknown[]; error?: unknown };
  if (!Array.isArray(j.features)) throw new Error('No access land data');
  const data: AccessLand = { type: 'FeatureCollection', features: j.features };
  last = { box, zoom, data };
  return data;
}
