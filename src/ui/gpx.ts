/** GPX export so routes can be loaded into other apps and GPS devices. */
import type { RouteResult } from '../engine/planner';

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function toGpx(route: RouteResult): string {
  const pts: string[] = [];
  for (let i = 0; i < route.coords.length; i += 2) {
    pts.push(`<trkpt lat="${route.coords[i].toFixed(6)}" lon="${route.coords[i + 1].toFixed(6)}"/>`);
  }
  const wpts = route.highlights
    .filter((h) => h.name)
    .map((h) => `<wpt lat="${h.lat.toFixed(6)}" lon="${h.lon.toFixed(6)}"><name>${esc(h.name!)}</name><type>${h.kind}</type></wpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Trails" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(route.title)}</name><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright></metadata>
${wpts.join('\n')}
<trk><name>${esc(route.title)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>`;
}

export function downloadGpx(route: RouteResult): void {
  const blob = new Blob([toGpx(route)], { type: 'application/gpx+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${route.title.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'route'}.gpx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
