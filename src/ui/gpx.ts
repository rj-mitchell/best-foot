/** GPX export so routes can be loaded into other apps and GPS devices. */
import type { RouteResult } from '../engine/planner';
import { TURN, turnPhrase } from '../engine/turns';
import { cumulative, pointAt } from './follow';

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The kinds of point a watch knows how to draw (Garmin's course-point types, which other makers read too). */
type PointType = 'Left' | 'Right' | 'Straight' | 'Summit' | 'Water' | 'Food' | 'Generic';

export interface Cue {
  /** Metres along the route. */
  at: number;
  lat: number;
  lon: number;
  type: PointType;
  /** A few characters, for a watch face: "Left", "Keep right", "Turn back". */
  short: string;
  /** The whole instruction, or the name of the place. */
  text: string;
}

/**
 * Everything on a route worth a prompt on the wrist: each turn, where it happens, and the named
 * places passed. A watch following the line alone shows where the route goes; with these it says
 * "left in 100 m" as well, with no phone out and no screen left on.
 */
export function cuesOf(route: RouteResult): Cue[] {
  const cum = cumulative(route.coords);
  // Turns are measured along the paths and the line along its own length: scale one to the other (see FollowBar).
  const scale = (cum[cum.length - 1] || 1) / (route.length || 1);
  const out: Cue[] = [];
  for (const t of route.turns ?? []) {
    const text = turnPhrase(t);
    if (!text) continue;
    const side = t.angle < 0 ? 'Left' : 'Right';
    const keep = Math.abs(t.angle) < TURN && t.keep ? (t.keep < 0 ? 'Left' : 'Right') : null;
    const p = pointAt(route.coords, cum, t.at * scale);
    out.push({
      at: t.at,
      ...p,
      type: t.back ? 'Generic' : (keep ?? side),
      short: t.back ? 'Turn back' : keep ? `Keep ${keep.toLowerCase()}` : Math.abs(t.angle) >= 120 ? `Sharp ${side.toLowerCase()}` : Math.abs(t.angle) >= 55 ? side : `Bear ${side.toLowerCase()}`,
      text,
    });
  }
  for (const h of route.highlights) {
    if (!h.name && h.kind !== 'tap') continue;
    const type: PointType = h.kind === 'peak' ? 'Summit' : h.kind === 'tap' ? 'Water' : h.kind === 'pub' || h.kind === 'cafe' || h.kind === 'restaurant' || h.kind === 'shop' ? 'Food' : 'Generic';
    out.push({ at: h.at, lat: h.lat, lon: h.lon, type, short: h.name ?? 'Water', text: h.name ?? 'Drinking water' });
  }
  return out.sort((a, b) => a.at - b.at);
}

export function toGpx(route: RouteResult): string {
  const pts: string[] = [];
  for (let i = 0; i < route.coords.length; i += 2) {
    pts.push(`<trkpt lat="${route.coords[i].toFixed(6)}" lon="${route.coords[i + 1].toFixed(6)}"/>`);
  }
  // Turns and places both go in as waypoints, in the order they are met: apps and watches that
  // read waypoints as course points then prompt at each.
  const wpts = cuesOf(route).map(
    (c) => `<wpt lat="${c.lat.toFixed(6)}" lon="${c.lon.toFixed(6)}"><name>${esc(c.type === 'Left' || c.type === 'Right' || c.short === 'Turn back' ? c.text : c.short)}</name><sym>${c.type}</sym><type>${c.type}</type></wpt>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Best Foot" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(route.title)}</name><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>
${wpts.join('\n')}
<trk><name>${esc(route.title)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>`;
}

/**
 * The route as a TCX course: the line, timed at the pace it was planned for, with every turn as a
 * course point. This is the form watches take turn prompts from most reliably.
 */
export function toTcx(route: RouteResult): string {
  const cum = cumulative(route.coords);
  const total = cum[cum.length - 1] || 1;
  const scale = total / (route.length || 1);
  const seconds = Math.max(60, route.minutes * 60);
  const t0 = Date.UTC(2020, 0, 1);
  const time = (d: number) => new Date(t0 + Math.round((d / total) * seconds) * 1000).toISOString().replace('.000Z', 'Z');
  const prof = route.profile;
  const heightAt = (d: number): string => {
    if (!prof || prof.dist.length < 2) return '';
    const x = (d / total) * prof.dist[prof.dist.length - 1];
    let i = 1;
    while (i < prof.dist.length - 1 && prof.dist[i] < x) i++;
    const span = prof.dist[i] - prof.dist[i - 1] || 1;
    const e = prof.ele[i - 1] + (prof.ele[i] - prof.ele[i - 1]) * Math.max(0, Math.min(1, (x - prof.dist[i - 1]) / span));
    return `<AltitudeMeters>${e.toFixed(1)}</AltitudeMeters>`;
  };
  const pos = (lat: number, lon: number) => `<Position><LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${lon.toFixed(6)}</LongitudeDegrees></Position>`;
  const point = (lat: number, lon: number, d: number) => `<Trackpoint><Time>${time(d)}</Time>${pos(lat, lon)}${heightAt(d)}<DistanceMeters>${d.toFixed(1)}</DistanceMeters></Trackpoint>`;
  // A course point is tied to the line by its time, so each gets a point of the line all its own.
  // (Only what is wanted at a glance mid-stride: the turns, water, a summit, somewhere to eat. The
  // GPX file carries every named place as well.)
  const cues = cuesOf(route)
    .filter((c) => c.type !== 'Generic' || c.short === 'Turn back')
    .map((c) => ({ ...c, d: Math.min(total, c.at * scale) }));
  const track: string[] = [];
  let k = 0;
  for (let i = 0; i < cum.length; i++) {
    for (; k < cues.length && cues[k].d < cum[i]; k++) {
      // Places lie beside the line: mark where it passes them.
      const on = pointAt(route.coords, cum, cues[k].d);
      track.push(point(on.lat, on.lon, cues[k].d));
    }
    track.push(point(route.coords[2 * i], route.coords[2 * i + 1], cum[i]));
  }
  const points = cues.map((c) => {
    const on = pointAt(route.coords, cum, c.d);
    return `<CoursePoint><Name>${esc(c.short.slice(0, 10))}</Name><Time>${time(c.d)}</Time>${pos(on.lat, on.lon)}<PointType>${c.type}</PointType><Notes>${esc(c.text)}</Notes></CoursePoint>`;
  });
  const n = route.coords.length;
  const name = esc(route.title.replace(/[^\w -]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 15).trim() || 'Route');
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd">
<Folders><Courses><CourseFolder Name="Courses"><CourseNameRef><Id>${name}</Id></CourseNameRef></CourseFolder></Courses></Folders>
<Courses><Course><Name>${name}</Name>
<Lap><TotalTimeSeconds>${seconds.toFixed(0)}</TotalTimeSeconds><DistanceMeters>${total.toFixed(1)}</DistanceMeters><BeginPosition>${pos(route.coords[0], route.coords[1]).slice(10, -11)}</BeginPosition><EndPosition>${pos(route.coords[n - 2], route.coords[n - 1]).slice(10, -11)}</EndPosition><Intensity>Active</Intensity></Lap>
<Track>
${track.join('\n')}
</Track>
${points.join('\n')}
</Course></Courses>
</TrainingCenterDatabase>`;
}

/** The way someone actually went, as recorded while they walked. */
export function trackGpx(title: string, track: number[], at: number): string {
  const pts: string[] = [];
  for (let i = 0; i < track.length; i += 2) pts.push(`<trkpt lat="${track[i].toFixed(5)}" lon="${track[i + 1].toFixed(5)}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Best Foot" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(title)}</name><time>${new Date(at).toISOString()}</time></metadata>
<trk><name>${esc(title)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>`;
}

export function downloadGpx(route: RouteResult): void {
  download(route.title, toGpx(route));
}

export function downloadTcx(route: RouteResult): void {
  download(route.title, toTcx(route), 'tcx', 'application/vnd.garmin.tcx+xml');
}

export function download(title: string, xml: string, ext = 'gpx', type = 'application/gpx+xml'): void {
  const blob = new Blob([xml], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${title.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'route'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
