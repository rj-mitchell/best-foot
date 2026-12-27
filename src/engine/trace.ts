/**
 * Laying a line back on the map.
 *
 * A walk that arrives as a bare line (in a shared link, or a GPX file made
 * elsewhere) is put back on the paths the app knows by dropping points along
 * it, close enough together that the way from each to the next is not in
 * doubt, and routing through them.
 */
import { angleDiff, bearing, fastDist, type LatLon } from './geo';

/** The line is followed by way of points this far apart along it. */
const SPACING = 180;

export interface Waypoint extends LatLon {
  /** Metres along the line. */
  along: number;
}

export function waypointsAlong(line: number[], spacing = SPACING): Waypoint[] {
  const out: Waypoint[] = [{ lat: line[0], lon: line[1], along: 0 }];
  let since = 0;
  let along = 0;
  for (let i = 2; i < line.length; i += 2) {
    let a: LatLon = { lat: line[i - 2], lon: line[i - 1] };
    const b: LatLon = { lat: line[i], lon: line[i + 1] };
    let seg = fastDist(a.lat, a.lon, b.lat, b.lon);
    while (since + seg >= spacing) {
      const step = spacing - since;
      const t = step / seg;
      a = { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
      along += step;
      out.push({ ...a, along });
      seg -= step;
      since = 0;
    }
    since += seg;
    along += seg;
    // Where the line doubles back on itself (out to a viewpoint and back), the far end has to be
    // one of the points, or the way from the point before it to the one after would cut it off.
    if (i + 3 < line.length && since > 15) {
      const turn = angleDiff(bearing(line[i - 2], line[i - 1], b.lat, b.lon), bearing(b.lat, b.lon, line[i + 2], line[i + 3]));
      if (turn > 150) {
        out.push({ ...b, along });
        since = 0;
      }
    }
  }
  const n = line.length;
  const end: Waypoint = { lat: line[n - 2], lon: line[n - 1], along };
  // The end itself, in place of a point just put down beside it.
  if (out.length > 1 && along - out[out.length - 1].along < 25) out[out.length - 1] = end;
  else out.push(end);
  return out;
}
