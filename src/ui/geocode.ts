/** Place search for choosing a starting point (Britain and Ireland only). */
import { inBritishIsles, type LatLon } from '../engine/geo';
import { TRANSITOUS } from '../engine/transit';

export interface Place extends LatLon {
  name: string;
  /** Extra context, e.g. "Cumberland, England". */
  detail: string;
}

interface GeocodeHit {
  type: string;
  name: string;
  lat: number;
  lon: number;
  country?: string;
  areas?: { name: string; adminLevel: number; default?: boolean }[];
}

/** Type-ahead search (places, addresses and stops). */
export async function searchPlaces(text: string, near: LatLon | null, signal?: AbortSignal): Promise<Place[]> {
  const q = new URLSearchParams({ text });
  if (near) q.set('place', `${near.lat.toFixed(4)},${near.lon.toFixed(4)}`);
  const res = await fetch(`${TRANSITOUS}/v1/geocode?${q}`, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const hits = (await res.json()) as GeocodeHit[];
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    if (!inBritishIsles(h) || (h.country && !['GB', 'IM', 'IE'].includes(h.country))) continue;
    const areas = (h.areas ?? [])
      .filter((a) => a.adminLevel >= 4 && a.name !== h.name)
      .sort((a, b) => b.adminLevel - a.adminLevel)
      .map((a) => a.name);
    const detail = [...new Set(areas)].slice(0, 2).join(', ') + (h.type === 'STOP' ? ' · stop' : '');
    const key = `${h.name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: h.name, detail, lat: h.lat, lon: h.lon });
    if (out.length >= 7) break;
  }
  return out;
}

/** A short label for a point picked on the map or from GPS. */
export async function describePoint(p: LatLon, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${TRANSITOUS}/v1/reverse-geocode?place=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`, { signal });
    if (!res.ok) return null;
    const hits = (await res.json()) as GeocodeHit[];
    const h = hits[0];
    if (!h) return null;
    // The nearest named thing is often a shop; the parish or town is the more useful label.
    const local = (h.areas ?? []).filter((a) => a.adminLevel >= 8).sort((a, b) => b.adminLevel - a.adminLevel)[0]?.name;
    return local ? `Near ${local}` : `Near ${h.name}`;
  } catch {
    return null;
  }
}
