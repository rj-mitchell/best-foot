/** The map: base layers, the trail overlay, and drawing of routes and markers. */
import { NO_ACCESS_LAND, type AccessLand } from './access';
import {
  AttributionControl,
  Map as MlMap,
  Marker,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { BBox, LatLon } from '../engine/geo';
import { starsOf } from '../engine/pub-past';
import { HILLS, labelOf } from '../engine/hills';
import type { RouteResult } from '../engine/planner';
import type { TrailsGeoJSON } from '../worker/protocol';
import { ROUTE_COLOURS } from './colours';
import { POI_ICON } from './icons';
import { rideKind, rideSvg } from './transport';

setWorkerUrl(workerUrl);

export type BaseMap = 'outdoor' | 'topo' | 'osm';

export { ROUTE_COLOURS };

const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
/** How long the map's credits stay open when the app starts, before folding behind the "i". */
const CREDITS_SHOWN_MS = 5000;
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

function rasterStyle(tiles: string[], attribution: string, maxzoom: number): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: { base: { type: 'raster', tiles, tileSize: 256, maxzoom, attribution } },
    layers: [{ id: 'base', type: 'raster', source: 'base' }],
  };
}

const STYLES: Record<BaseMap, string | StyleSpecification> = {
  outdoor: 'https://tiles.openfreemap.org/styles/liberty',
  topo: rasterStyle(
    ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
    `Map data: ${OSM_ATTR}, SRTM | Map style: © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)`,
    17,
  ),
  osm: rasterStyle(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], OSM_ATTR, 19),
};

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

type Line = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: 'LineString'; coordinates: [number, number][] } };

function lineOf(coords: number[], properties: Record<string, unknown>): Line {
  const coordinates: [number, number][] = [];
  for (let i = 0; i < coords.length; i += 2) coordinates.push([coords[i + 1], coords[i]]);
  return { type: 'Feature', properties, geometry: { type: 'LineString', coordinates } };
}

function pin(className: string, label = '', drawing = ''): HTMLElement {
  const el = document.createElement('div');
  el.className = `pin ${className}`;
  // A drawing is one of the app's own symbols, never text from elsewhere.
  if (drawing) el.innerHTML = drawing;
  else el.textContent = label;
  return el;
}

/** The marks for listed summits: the lists people set out to finish, the lesser lists, and the Marilyns. */
const HILL_MARKS: Record<string, string> = { 'hill-1': '#9a3412', 'hill-2': '#a16207', 'hill-3': '#6b7280' };

/** A small filled triangle with a white edge, as a picture the map can place. */
function hillMark(fill: string): ImageData {
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 4, size - 5);
  ctx.lineTo(4, size - 5);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

export interface MapEvents {
  /** A tap on the map that did not hit a route. */
  onTap(p: LatLon): void;
  onRouteTap(id: string): void;
  /** A tap on a listed summit's mark: its number in the hills database. */
  onHillTap?(id: number): void;
  /** The view settled; `bbox` is what is visible. */
  onMove(bbox: BBox, zoom: number): void;
  onWaypointDrag(index: number, p: LatLon): void;
}

export class MapView {
  readonly map: MlMap;
  private base: BaseMap;
  private trails: TrailsGeoJSON | typeof EMPTY = EMPTY;
  private showTrails = true;
  private showWaymarked = true;
  private showAccess = false;
  private showHills = true;
  private hills: { type: 'FeatureCollection'; features: unknown[] } = { type: 'FeatureCollection', features: [] };
  private access: AccessLand = NO_ACCESS_LAND;
  private routes: { route: RouteResult; colour: string }[] = [];
  private selected: string | null = null;
  private markers: Marker[] = [];
  private waypointMarkers: Marker[] = [];
  private startMarker: Marker | null = null;
  private meMarker: Marker | null = null;
  private probeMarker: Marker | null = null;
  private focusMarker: Marker | null = null;
  private ready = false;

  constructor(container: HTMLElement, base: BaseMap, view: { center: LatLon; zoom: number }, private events: MapEvents) {
    this.base = base;
    this.map = new MlMap({
      container,
      style: STYLES[base],
      center: [view.center.lon, view.center.lat],
      zoom: view.zoom,
      minZoom: 5,
      maxZoom: 18,
      maxBounds: [-13, 48.5, 5, 62],
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    // The credits fold away behind the "i". Left alone, the map opens them over itself
    // until it is first moved, and again as each layer's credit arrives.
    const credits = container.querySelector('.maplibregl-ctrl-attrib');
    if (credits) {
      let asked = false;
      // …but not at once: whose map this is should be there to read when the app opens, without
      // anyone having to ask. They show for the first few seconds and then fold away.
      let shown = false;
      credits.classList.add('maplibregl-compact-show');
      credits.setAttribute('open', '');
      setTimeout(() => {
        shown = true;
        fold();
      }, CREDITS_SHOWN_MS);
      credits.addEventListener('click', () => (asked = true), true);
      const fold = () => {
        if (asked || !shown) return;
        // Only when there is something to undo: taking away a class that is not there still counts
        // as a change, and would bring this straight back round again for ever.
        if (credits.hasAttribute('open')) credits.removeAttribute('open');
        if (credits.classList.contains('maplibregl-compact-show')) credits.classList.remove('maplibregl-compact-show');
      };
      new MutationObserver(fold).observe(credits, { attributes: true, attributeFilter: ['open', 'class'] });
    }
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');
    this.map.on('style.load', () => {
      this.ready = true;
      this.addOverlays();
    });
    this.map.on('moveend', () => this.emitMove());
    this.map.on('click', (e) => {
      const hits = this.ready
        ? this.map.queryRenderedFeatures(
            [
              [e.point.x - 8, e.point.y - 8],
              [e.point.x + 8, e.point.y + 8],
            ],
            { layers: ['routes-other', 'routes-selected'].filter((l) => this.map.getLayer(l)) },
          )
        : [];
      const other = hits.find((h) => h.properties.id !== this.selected) ?? hits[0];
      const hill = other ? null : this.ready && this.map.getLayer('summits') ? this.map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: ['summits'] })[0] : null;
      if (hill && this.events.onHillTap) return this.events.onHillTap(Number(hill.properties.id));
      if (other) this.events.onRouteTap(String(other.properties.id));
      else this.events.onTap({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
  }

  private emitMove(): void {
    const b = this.map.getBounds();
    this.events.onMove({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, this.map.getZoom());
  }

  /** (Re)create our sources and layers on top of whichever base style is loaded. */
  private addOverlays(): void {
    const map = this.map;
    const layers = map.getStyle().layers ?? [];

    if (this.base === 'outdoor' && !map.getSource('dem')) {
      // Hill shading under the roads and labels gives the vector map some shape.
      map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], tileSize: 256, maxzoom: 14, encoding: 'terrarium', attribution: 'Elevation: Mapzen / AWS Terrain Tiles' });
      const before = layers.find((l) => l.type === 'line' && 'source-layer' in l && l['source-layer'] === 'transportation')?.id;
      map.addLayer(
        { id: 'hills', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.32, 'hillshade-shadow-color': '#5a5448', 'hillshade-accent-color': '#7a705f' } },
        before,
      );
    }

    map.addSource('waymarked', {
      type: 'raster',
      tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 17,
      attribution: 'Trail overlay: <a href="https://hiking.waymarkedtrails.org" target="_blank" rel="noopener">Waymarked Trails</a> (CC-BY-SA)',
    });
    map.addLayer({ id: 'waymarked', type: 'raster', source: 'waymarked', maxzoom: 12.5, paint: { 'raster-opacity': 0.85 }, layout: { visibility: this.showWaymarked ? 'visible' : 'none' } });

    // Open access land, as a wash of colour under the paths.
    map.addSource('access', {
      type: 'geojson',
      data: this.access as never,
      attribution: 'Access land: © Natural England, contains OS data © Crown copyright',
    });
    const seen = { visibility: this.showAccess ? ('visible' as const) : ('none' as const) };
    map.addLayer({ id: 'access-fill', type: 'fill', source: 'access', minzoom: 10, layout: seen, paint: { 'fill-color': '#f0a500', 'fill-opacity': 0.2 } });
    map.addLayer({ id: 'access-edge', type: 'line', source: 'access', minzoom: 10, layout: seen, paint: { 'line-color': '#c98500', 'line-opacity': 0.55, 'line-width': 1 } });

    map.addSource('trails', { type: 'geojson', data: this.trails as never });
    const vis = { visibility: this.showTrails ? ('visible' as const) : ('none' as const) };
    map.addLayer({
      id: 'trails-named',
      type: 'line',
      source: 'trails',
      filter: ['has', 't'],
      minzoom: 11,
      layout: { ...vis, 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#b5179e', 'line-opacity': 0.22, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 9] },
    });
    map.addLayer({
      id: 'trails-track',
      type: 'line',
      source: 'trails',
      filter: ['==', ['get', 'c'], 'track'],
      minzoom: 12,
      layout: vis,
      paint: { 'line-color': '#7a5a2e', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2], 'line-dasharray': [5, 2] },
    });
    map.addLayer({
      id: 'trails-path',
      type: 'line',
      source: 'trails',
      filter: ['==', ['get', 'c'], 'path'],
      minzoom: 12,
      layout: vis,
      paint: { 'line-color': '#5b4a3a', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 16, 2], 'line-dasharray': [2, 2] },
    });
    map.addLayer({
      id: 'trails-footpath',
      type: 'line',
      source: 'trails',
      filter: ['==', ['get', 'c'], 'footpath'],
      minzoom: 11.5,
      layout: vis,
      paint: { 'line-color': '#0b7a3e', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.1, 16, 2.6], 'line-dasharray': [2.5, 1.6] },
    });
    map.addLayer({
      id: 'trails-bridleway',
      type: 'line',
      source: 'trails',
      filter: ['==', ['get', 'c'], 'bridleway'],
      minzoom: 11.5,
      layout: vis,
      paint: { 'line-color': '#0b7a3e', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.1, 16, 2.6], 'line-dasharray': [6, 2] },
    });
    map.addLayer({
      id: 'trails-label',
      type: 'symbol',
      source: 'trails',
      filter: ['has', 't'],
      minzoom: 13,
      layout: { ...vis, 'symbol-placement': 'line', 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'symbol-spacing': 420, 'text-max-angle': 35 },
      paint: { 'text-color': '#7b1170', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
    });

    map.addSource('routes', { type: 'geojson', data: EMPTY as never });
    map.addLayer({
      id: 'routes-other',
      type: 'line',
      source: 'routes',
      filter: ['!=', ['get', 'sel'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'colour'], 'line-width': 4, 'line-opacity': 0.5 },
    });
    map.addLayer({
      id: 'routes-casing',
      type: 'line',
      source: 'routes',
      filter: ['==', ['get', 'sel'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 },
    });
    map.addLayer({
      id: 'routes-selected',
      type: 'line',
      source: 'routes',
      filter: ['==', ['get', 'sel'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'colour'], 'line-width': 5 },
    });
    map.addLayer({
      id: 'routes-arrows',
      type: 'symbol',
      source: 'routes',
      filter: ['==', ['get', 'sel'], true],
      minzoom: 12,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 110, 'text-field': '›', 'text-font': ['Noto Sans Bold'], 'text-size': 20, 'text-keep-upright': false, 'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': '#ffffff', 'text-halo-color': ['get', 'colour'], 'text-halo-width': 1.2 },
    });

    // Listed summits: a small triangle each, by how well known its list is.
    for (const [name, fill] of Object.entries(HILL_MARKS)) if (!map.hasImage(name)) map.addImage(name, hillMark(fill), { pixelRatio: 2 });
    map.addSource('summits', { type: 'geojson', data: this.hills as never });
    map.addLayer({
      id: 'summits',
      type: 'symbol',
      source: 'summits',
      minzoom: 9.5,
      layout: {
        visibility: this.showHills ? 'visible' : 'none',
        'icon-image': ['concat', 'hill-', ['to-string', ['get', 't']]],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.7, 13, 1],
        'icon-allow-overlap': ['step', ['zoom'], false, 12, true],
        'symbol-sort-key': ['get', 't'],
        'text-field': ['step', ['zoom'], '', 12.5, ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.6],
        'text-optional': true,
      },
      paint: { 'text-color': '#3b2a1a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    });

    map.addSource('highlights', { type: 'geojson', data: EMPTY as never });
    map.addLayer({
      id: 'highlights',
      type: 'symbol',
      source: 'highlights',
      minzoom: 11,
      layout: {
        'text-field': ['concat', ['get', 'icon'], ' ', ['get', 'name']],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-anchor': 'left',
        'text-offset': [0.4, 0],
        'text-optional': false,
        'symbol-sort-key': ['get', 'order'],
      },
      paint: { 'text-color': '#1d2a22', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
    });
    this.drawRoutes();
  }

  setBase(base: BaseMap): void {
    if (base === this.base) return;
    this.base = base;
    this.ready = false;
    this.map.setStyle(STYLES[base]);
  }

  setTrailsVisible(show: boolean): void {
    this.showTrails = show;
    if (!this.ready) return;
    for (const id of ['trails-named', 'trails-track', 'trails-path', 'trails-footpath', 'trails-bridleway', 'trails-label'])
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
  }

  setWaymarkedVisible(show: boolean): void {
    this.showWaymarked = show;
    if (this.ready && this.map.getLayer('waymarked')) this.map.setLayoutProperty('waymarked', 'visibility', show ? 'visible' : 'none');
  }

  setAccessVisible(show: boolean): void {
    this.showAccess = show;
    if (!this.ready) return;
    for (const id of ['access-fill', 'access-edge']) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
  }

  /** Show the listed summits or not: those on the lists whose bits are given (see HILL_LISTS). */
  setHills(show: boolean, lists: number): void {
    this.showHills = show;
    this.hills = {
      type: 'FeatureCollection',
      features: (show ? HILLS : [])
        .filter((h) => h.lists & lists)
        .map((h) => ({
          type: 'Feature',
          // Marked for the best-known of the lists being shown that it is on.
          properties: { id: h.id, name: h.name, t: labelOf(h.lists & lists)?.tier ?? 3 },
          geometry: { type: 'Point', coordinates: [h.lon, h.lat] },
        })),
    };
    if (!this.ready) return;
    (this.map.getSource('summits') as GeoJSONSource | undefined)?.setData(this.hills as never);
    if (this.map.getLayer('summits')) this.map.setLayoutProperty('summits', 'visibility', show ? 'visible' : 'none');
  }

  setAccess(data: AccessLand): void {
    this.access = data;
    (this.map.getSource('access') as GeoJSONSource | undefined)?.setData(data as never);
  }

  /** What is showing now: for an overlay switched on without the map having moved. */
  view(): { bbox: BBox; zoom: number } {
    const b = this.map.getBounds();
    return { bbox: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, zoom: this.map.getZoom() };
  }

  setTrails(data: TrailsGeoJSON): void {
    this.trails = data;
    (this.map.getSource('trails') as GeoJSONSource | undefined)?.setData(data as never);
  }

  /** Show these routes; the selected one is drawn on top with its markers. */
  setRoutes(routes: { route: RouteResult; colour: string }[], selected: string | null): void {
    this.routes = routes;
    this.selected = selected;
    this.drawRoutes();
  }

  private drawRoutes(): void {
    for (const m of this.markers) m.remove();
    this.markers = [];
    const sel = this.routes.find((r) => r.route.id === this.selected)?.route;
    if (this.ready) {
      const features = this.routes.map(({ route: r, colour }) =>
        lineOf(r.coords, { id: r.id, colour, sel: r.id === this.selected }),
      );
      // Draw the selected route last so it sits on top.
      features.sort((a, b) => Number(a.properties.sel) - Number(b.properties.sel));
      (this.map.getSource('routes') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features } as never);
      // Area features and villages are already named on the base map.
      const hl = (sel?.highlights ?? [])
        .filter((h) => h.name && h.kind !== 'water' && h.kind !== 'wood' && h.kind !== 'place' && h.kind !== 'parking' && h.kind !== 'toilets')
        .map((h, i) => ({
          type: 'Feature' as const,
          properties: { name: starsOf(h) ? `${h.name} ${'★'.repeat(starsOf(h))}` : h.name, icon: POI_ICON[h.kind], order: h.id === sel?.refreshment?.id ? -1 : h.kind === 'peak' ? 0 : i + 1 },
          geometry: { type: 'Point' as const, coordinates: [h.lon, h.lat] },
        }));
      (this.map.getSource('highlights') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: hl } as never);
    }
    if (!sel) return;
    const oneWay = sel.shape === 'linear' || (sel.shape === 'custom' && (sel.start.lat !== sel.end.lat || sel.start.lon !== sel.end.lon));
    if (sel.shape !== 'custom') {
      this.markers.push(new Marker({ element: pin('pin-start', oneWay ? 'A' : '') }).setLngLat([sel.start.lon, sel.start.lat]).addTo(this.map));
    }
    if (oneWay && sel.shape !== 'custom') {
      this.markers.push(new Marker({ element: pin('pin-end', 'B') }).setLngLat([sel.end.lon, sel.end.lat]).addTo(this.map));
    }
    const svc = sel.transit?.services[0];
    if (svc) {
      // Where the ride is boarded, marked with what it is: a bus, a train, a tram…
      this.markers.push(new Marker({ element: pin('pin-stop', '', rideSvg(rideKind(svc.journeys[0]?.rides[0]?.mode))) }).setLngLat([svc.boardPos.lon, svc.boardPos.lat]).addTo(this.map));
    }
  }

  /** The chosen starting point, shown before any routes exist. */
  setStart(p: LatLon | null): void {
    this.startMarker?.remove();
    this.startMarker = null;
    if (p) this.startMarker = new Marker({ element: pin('pin-start') }).setLngLat([p.lon, p.lat]).addTo(this.map);
  }

  /** Numbered, draggable points for the route planner. */
  setWaypoints(points: LatLon[]): void {
    for (const m of this.waypointMarkers) m.remove();
    this.waypointMarkers = points.map((p, i) => {
      const m = new Marker({ element: pin('pin-way', String(i + 1)), draggable: true }).setLngLat([p.lon, p.lat]).addTo(this.map);
      m.on('dragend', () => {
        const ll = m.getLngLat();
        this.events.onWaypointDrag(i, { lat: ll.lat, lon: ll.lng });
      });
      return m;
    });
  }

  /** The walker's live position. */
  setMe(p: LatLon | null): void {
    if (!p) {
      this.meMarker?.remove();
      this.meMarker = null;
      return;
    }
    if (!this.meMarker) this.meMarker = new Marker({ element: pin('pin-me') }).setLngLat([p.lon, p.lat]).addTo(this.map);
    else this.meMarker.setLngLat([p.lon, p.lat]);
  }

  /** A dot that follows the pointer along the elevation chart. */
  setProbe(p: LatLon | null): void {
    if (!p) {
      this.probeMarker?.remove();
      this.probeMarker = null;
      return;
    }
    if (!this.probeMarker) this.probeMarker = new Marker({ element: pin('pin-probe') }).setLngLat([p.lon, p.lat]).addTo(this.map);
    else this.probeMarker.setLngLat([p.lon, p.lat]);
  }

  /** Point out one place (from the "along the way" list) with a labelled marker, and go to it. */
  setFocus(p: LatLon | null, label = ''): void {
    this.focusMarker?.remove();
    this.focusMarker = null;
    if (!p) return;
    const el = document.createElement('div');
    el.className = 'pin-focus';
    el.textContent = label;
    this.focusMarker = new Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat([p.lon, p.lat]).addTo(this.map);
    this.flyTo(p, Math.max(this.map.getZoom(), 15.5));
  }

  /**
   * A picture of the map with this route on it, for printing. The whole of the map is used, not
   * only the part the panel leaves showing (nobody is looking at it: the sheet's preview is on
   * top), then cut down to the route with a margin, and the start and finish lettered on it (the
   * pins on screen are not part of the map's own drawing). Null if the browser will not give one.
   */
  snapshot(route: RouteResult): Promise<string | null> {
    return new Promise((resolve) => {
      const map = this.map;
      const before = map.getPadding();
      const restore = () => {
        map.setPadding(before);
        this.fitRoutes([route], 0);
      };
      let done = false;
      const take = () => {
        if (done) return;
        done = true;
        // The drawing can only be read in the moment it is made.
        map.once('render', () => {
          try {
            const c = map.getCanvas();
            const scale = c.width / (c.clientWidth || c.width);
            // The route's own rectangle on the screen, with room round it…
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (let i = 0; i < route.coords.length; i += 2) {
              const p = map.project([route.coords[i + 1], route.coords[i]]);
              x0 = Math.min(x0, p.x);
              x1 = Math.max(x1, p.x);
              y0 = Math.min(y0, p.y);
              y1 = Math.max(y1, p.y);
            }
            const M = 44;
            let w = x1 - x0 + 2 * M;
            let h = y1 - y0 + 2 * M;
            // …and not a ribbon: a long thin route still gets a map with some country either side.
            w = Math.max(w, h * 0.7);
            h = Math.max(h, w * 0.6);
            const cx = (x0 + x1) / 2;
            const cy = (y0 + y1) / 2;
            const W = c.clientWidth || c.width;
            const H = c.clientHeight || c.height;
            w = Math.min(w, W);
            h = Math.min(h, H);
            const left = Math.max(0, Math.min(W - w, cx - w / 2));
            const top = Math.max(0, Math.min(H - h, cy - h / 2));
            const out = document.createElement('canvas');
            out.width = Math.round(w * scale);
            out.height = Math.round(h * scale);
            const g = out.getContext('2d')!;
            g.drawImage(c, Math.round(left * scale), Math.round(top * scale), out.width, out.height, 0, 0, out.width, out.height);
            const closed = Math.hypot(route.start.lat - route.end.lat, route.start.lon - route.end.lon) < 0.0015;
            const letter = (p: LatLon, text: string, fill: string) => {
              const at = map.project([p.lon, p.lat]);
              const px = (at.x - left) * scale;
              const py = (at.y - top) * scale;
              g.beginPath();
              g.arc(px, py, 13 * scale, 0, 2 * Math.PI);
              g.fillStyle = fill;
              g.fill();
              g.lineWidth = 2.5 * scale;
              g.strokeStyle = '#fff';
              g.stroke();
              g.fillStyle = '#fff';
              g.font = `700 ${15 * scale}px system-ui, sans-serif`;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillText(text, px, py + scale);
            };
            if (!closed) letter(route.end, 'B', '#1d3f8f');
            letter(route.start, 'A', '#1f6b45');
            resolve(out.toDataURL('image/jpeg', 0.88));
          } catch {
            resolve(null);
          }
          restore();
        });
        map.triggerRepaint();
      };
      // Frame the route in the whole map, wait for its squares to arrive (but not for ever), then take it.
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      this.fitRoutes([route], 0);
      map.once('idle', take);
      setTimeout(take, 7000);
    });
  }

  /** Space taken by the panel, so routes are framed in the visible part of the map. */
  set padding(p: { top: number; bottom: number; left: number; right: number }) {
    // Kept on the map itself, so every later move is centred in the part the panel leaves visible.
    this.map.setPadding(p);
  }

  fitRoutes(routes: RouteResult[], duration = 600): void {
    if (!routes.length) return;
    let s = 90, n = -90, w = 180, e = -180;
    for (const r of routes) {
      for (let i = 0; i < r.coords.length; i += 2) {
        const lat = r.coords[i];
        const lon = r.coords[i + 1];
        if (lat < s) s = lat;
        if (lat > n) n = lat;
        if (lon < w) w = lon;
        if (lon > e) e = lon;
      }
    }
    const bounds: LngLatBoundsLike = [w, s, e, n];
    this.map.fitBounds(bounds, { padding: 28, maxZoom: 16, duration });
  }

  flyTo(p: LatLon, zoom?: number): void {
    this.map.easeTo({ center: [p.lon, p.lat], zoom: zoom ?? Math.max(this.map.getZoom(), 13), duration: 600 });
  }

  center(): LatLon {
    const c = this.map.getCenter();
    return { lat: c.lat, lon: c.lng };
  }

  resize(): void {
    this.map.resize();
  }
}
