/** Small geodesy helpers. Coordinates are WGS84 degrees; distances are metres. */

export interface LatLon {
  lat: number;
  lon: number;
}

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

const R = 6371008.8;
const RAD = Math.PI / 180;

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Fast flat-earth distance, accurate to well under 1% at the scale of a walk. */
export function fastDist(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = (lon2 - lon1) * RAD * Math.cos(((lat1 + lat2) / 2) * RAD);
  const y = (lat2 - lat1) * RAD;
  return R * Math.sqrt(x * x + y * y);
}

/** Initial bearing from point 1 to point 2, degrees clockwise from north, 0..360. */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x =
    Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
    Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Smallest absolute difference between two bearings, 0..180. */
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function bboxAround(center: LatLon, radiusM: number): BBox {
  const dLat = radiusM / R / RAD;
  const dLon = dLat / Math.cos(center.lat * RAD);
  return {
    south: center.lat - dLat,
    north: center.lat + dLat,
    west: center.lon - dLon,
    east: center.lon + dLon,
  };
}

export function bboxUnion(a: BBox, b: BBox): BBox {
  return {
    south: Math.min(a.south, b.south),
    west: Math.min(a.west, b.west),
    north: Math.max(a.north, b.north),
    east: Math.max(a.east, b.east),
  };
}

export function bboxOfPoints(points: LatLon[], padM = 0): BBox {
  let south = 90,
    north = -90,
    west = 180,
    east = -180;
  for (const p of points) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lon < west) west = p.lon;
    if (p.lon > east) east = p.lon;
  }
  if (!padM) return { south, west, north, east };
  const dLat = padM / R / RAD;
  const dLon = dLat / Math.cos(((south + north) / 2) * RAD);
  return { south: south - dLat, north: north + dLat, west: west - dLon, east: east + dLon };
}

/* ---- slippy-map tiles ---- */

export function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

export function latToTileY(lat: number, z: number): number {
  const r = lat * RAD;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

export function tileXToLon(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}

export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return Math.atan(Math.sinh(n)) / RAD;
}

export interface Tile {
  z: number;
  x: number;
  y: number;
}

export function tileKey(t: Tile): string {
  return `${t.z}/${t.x}/${t.y}`;
}

export function tileBBox(t: Tile): BBox {
  return {
    west: tileXToLon(t.x, t.z),
    east: tileXToLon(t.x + 1, t.z),
    north: tileYToLat(t.y, t.z),
    south: tileYToLat(t.y + 1, t.z),
  };
}

export function tilesForBBox(b: BBox, z: number): Tile[] {
  const x0 = lonToTileX(b.west, z);
  const x1 = lonToTileX(b.east, z);
  const y0 = latToTileY(b.north, z);
  const y1 = latToTileY(b.south, z);
  const out: Tile[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
  return out;
}

/**
 * Rough check that a point is in or near the British Isles: Great Britain,
 * Ireland and the Isle of Man, which is the area the app covers.
 */
export function inBritishIsles(p: LatLon): boolean {
  return p.lat > 49.8 && p.lat < 60.95 && p.lon > -10.8 && p.lon < 1.85;
}

/**
 * Scotland, roughly: the border from the Solway to the Tweed to within a mile or two, and the
 * sea round the rest (lon, lat). Enough to know which law of access applies to a path.
 */
const SCOTLAND: [number, number][] = [
  [-3.055, 54.99], [-3.0, 55.05], [-2.95, 55.07], [-2.82, 55.14], [-2.66, 55.22], [-2.58, 55.28], [-2.478, 55.354],
  [-2.23, 55.43], [-2.17, 55.47], [-2.21, 55.52], [-2.25, 55.57], [-2.32, 55.64], [-2.25, 55.65], [-2.16, 55.72],
  [-2.1, 55.77], [-2.03, 55.81], [0.5, 55.81], [0.5, 61.2], [-9.5, 61.2], [-9.5, 55.55], [-6.0, 55.55], [-6.0, 55.2],
  [-5.33, 54.55], [-4.3, 54.58], [-3.75, 54.72], [-3.5, 54.85], [-3.22, 54.965],
];

/**
 * Whether a point is in Scotland, where the Land Reform Act gives a right of responsible access
 * to most land: a path there needs no recorded right of way to be walked.
 */
export function inScotland(p: LatLon): boolean {
  if (p.lat < 54.55 || p.lat > 61.2) return false;
  let inside = false;
  for (let i = 0, j = SCOTLAND.length - 1; i < SCOTLAND.length; j = i++) {
    const [xi, yi] = SCOTLAND[i];
    const [xj, yj] = SCOTLAND[j];
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Project point P onto segment AB (flat-earth). Returns the parameter t in 0..1,
 * the projected point and its distance from P in metres.
 */
export function projectOnSegment(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): { t: number; lat: number; lon: number; dist: number } {
  const k = Math.cos(pLat * RAD);
  const ax = (aLon - pLon) * k;
  const ay = aLat - pLat;
  const bx = (bLon - pLon) * k;
  const by = bLat - pLat;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -(ax * dx + ay * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const lat = aLat + (bLat - aLat) * t;
  const lon = aLon + (bLon - aLon) * t;
  return { t, lat, lon, dist: fastDist(pLat, pLon, lat, lon) };
}
