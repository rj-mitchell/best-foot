import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { inUK, type BBox, type LatLon } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { call } from './api';
import { FindPanel, type FindState } from './components/FindPanel';
import { FollowBar } from './components/FollowBar';
import { PlanPanel } from './components/PlanPanel';
import { RouteDetail } from './components/RouteDetail';
import { describePoint } from './geocode';
import { MapView, ROUTE_COLOURS, type BaseMap } from './map';
import { loadSettings, saveSettings, type Settings } from './state';

type SheetSize = 'peek' | 'half' | 'full';
type Tab = 'find' | 'plan';
const PLAN_COLOUR = ROUTE_COLOURS[1];
const UK_VIEW = { center: { lat: 54.4, lon: -3.2 }, zoom: 5 };

const isWide = () => window.matchMedia('(min-width: 900px)').matches;

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [tab, setTab] = useState<Tab>('find');
  const [depart, setDepart] = useState('');
  const [searchDepart, setSearchDepart] = useState(() => new Date().toISOString());
  const [find, setFind] = useState<FindState>({ status: 'idle', message: '', routes: [], notes: [] });
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [shown, setShown] = useState<RouteResult | null>(null);
  const [waypoints, setWaypoints] = useState<LatLon[]>([]);
  const [plan, setPlan] = useState<{ route: RouteResult | null; status: 'idle' | 'loading' | 'error'; message: string }>({
    route: null,
    status: 'idle',
    message: '',
  });
  const [following, setFollowing] = useState<RouteResult | null>(null);
  const [sheet, setSheet] = useState<SheetSize>('half');
  const [layersOpen, setLayersOpen] = useState(false);
  const [trailNote, setTrailNote] = useState('');
  const [toast, setToast] = useState('');

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapView | null>(null);
  const searchSeq = useRef(0);
  const planSeq = useRef(0);
  const trailSeq = useRef(0);
  const trailTimer = useRef<number | undefined>(undefined);

  const update = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });

  // Handlers registered once with the map read the latest state through this ref.
  const live = useRef({ tab, find, settings, following, detail });
  live.current = { tab, find, settings, following, detail };

  /* ---------- map setup ---------- */
  useEffect(() => {
    const s = live.current.settings;
    const view = s.start ? { center: s.start, zoom: 12.5 } : UK_VIEW;
    const mv = new MapView(mapEl.current!, s.base, view, {
      onTap: (p) => {
        const st = live.current;
        if (st.following || st.detail) return;
        if (!inUK(p)) return flash('Trails only covers the UK for now.');
        if (st.tab === 'plan') return setWaypoints((w) => [...w, p]);
        if (st.find.status === 'idle' || st.find.status === 'error') {
          update({ start: { ...p, label: 'Dropped pin' } });
          void describePoint(p).then((label) => {
            const cur = live.current.settings.start;
            if (label && cur && cur.lat === p.lat && cur.lon === p.lon) update({ start: { ...p, label } });
          });
        }
      },
      onRouteTap: (id) => {
        if (live.current.tab === 'find' && !live.current.following && !live.current.detail) {
          setSelected(id);
          setSheet((sz) => (sz === 'peek' ? 'half' : sz));
        }
      },
      onMove: (bbox, zoom) => loadTrails(bbox, zoom),
      onWaypointDrag: (i, p) => setWaypoints((w) => w.map((x, j) => (j === i ? p : x))),
    });
    mv.setTrailsVisible(s.showTrails);
    mv.setWaymarkedVisible(s.showWaymarked);
    mapRef.current = mv;
    if (!s.start) {
      // Frame Great Britain in the part of the map the panel leaves visible.
      const pad = isWide() ? { top: 30, bottom: 30, left: 450, right: 30 } : { top: 20, left: 10, right: 10, bottom: Math.round(window.innerHeight * 0.52) };
      mv.map.fitBounds([-7.8, 49.9, 1.9, 58.8], { padding: pad, duration: 0 });
    }
    return () => mv.map.remove();
  }, []);

  // Show a newly chosen starting point.
  const startKey = settings.start ? `${settings.start.lat},${settings.start.lon}` : '';
  const firstStart = useRef(true);
  useEffect(() => {
    if (firstStart.current) {
      firstStart.current = false;
      return;
    }
    if (settings.start && find.status !== 'done') mapRef.current?.flyTo(settings.start, 13);
  }, [startKey]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 3500);
  };

  /** Load the path overlay for what the map is showing (once zoomed in enough). */
  const loadTrails = (bbox: BBox, zoom: number) => {
    window.clearTimeout(trailTimer.current);
    if (!live.current.settings.showTrails) return setTrailNote('');
    if (zoom < 12.2) return setTrailNote(zoom > 10.8 ? 'Zoom in to see paths' : '');
    trailTimer.current = window.setTimeout(async () => {
      const seq = ++trailSeq.current;
      setTrailNote('Loading paths…');
      try {
        const data = await call('trails', { bbox });
        if (seq !== trailSeq.current) return;
        mapRef.current?.setTrails(data);
        setTrailNote('');
      } catch {
        if (seq === trailSeq.current) setTrailNote('Paths unavailable here just now');
      }
    }, 900);
  };

  /* ---------- keep the map in step with state ---------- */
  useEffect(() => {
    mapRef.current?.setBase(settings.base);
  }, [settings.base]);
  useEffect(() => {
    mapRef.current?.setTrailsVisible(settings.showTrails);
    mapRef.current?.setWaymarkedVisible(settings.showWaymarked);
  }, [settings.showTrails, settings.showWaymarked]);

  const colourOf = (id: string) => {
    const i = find.routes.findIndex((r) => r.id === id);
    return i >= 0 ? ROUTE_COLOURS[i % ROUTE_COLOURS.length] : PLAN_COLOUR;
  };

  const detailRoute = useMemo(() => {
    if (!detail) return null;
    return find.routes.find((r) => r.id === detail) ?? (plan.route?.id === detail ? plan.route : null);
  }, [detail, find.routes, plan.route]);

  useEffect(() => {
    const mv = mapRef.current;
    if (!mv) return;
    if (following) {
      mv.setRoutes([{ route: following, colour: colourOf(following.id) }], following.id);
    } else if (detailRoute) {
      const r = shown && shown.id === detailRoute.id ? shown : detailRoute;
      mv.setRoutes([{ route: r, colour: colourOf(r.id) }], r.id);
    } else if (tab === 'plan') {
      mv.setRoutes(plan.route ? [{ route: plan.route, colour: PLAN_COLOUR }] : [], plan.route?.id ?? null);
    } else {
      mv.setRoutes(
        find.status === 'done' ? find.routes.map((r, i) => ({ route: r, colour: ROUTE_COLOURS[i % ROUTE_COLOURS.length] })) : [],
        selected,
      );
    }
    mv.setStart(tab === 'find' && !following && !detailRoute && find.status !== 'done' ? settings.start : null);
    mv.setWaypoints(tab === 'plan' && !following && !detailRoute ? waypoints : []);
  }, [tab, find, selected, detailRoute, shown, plan.route, waypoints, following, settings.start]);

  // Tell the map how much of it the panel covers, so routes are framed in what's visible.
  useEffect(() => {
    const mv = mapRef.current;
    if (!mv) return;
    if (isWide()) mv.padding = { top: 50, bottom: 50, left: 460, right: 50 };
    else {
      const h = window.innerHeight;
      mv.padding = { top: following ? 110 : 60, left: 30, right: 30, bottom: following ? 40 : sheet === 'peek' ? 150 : Math.round(h * 0.5) + 20 };
    }
  }, [sheet, following]);

  /* ---------- finding walks ---------- */
  const search = async () => {
    if (!settings.start) return;
    const seq = ++searchSeq.current;
    const when = depart ? new Date(depart) : new Date();
    const departIso = (isNaN(when.getTime()) ? new Date() : when).toISOString();
    setSearchDepart(departIso);
    setSelected(null);
    setDetail(null);
    setFind({ status: 'loading', message: 'Getting started…', routes: [], notes: [] });
    try {
      const res = await call(
        'suggest',
        {
          start: { lat: settings.start.lat, lon: settings.start.lon },
          target:
            settings.targetKind === 'time'
              ? { kind: 'time', minutes: settings.hours * 60 }
              : { kind: 'distance', meters: settings.km * 1000 },
          loops: settings.loops,
          linear: settings.linear,
          paceKmh: settings.paceKmh,
          depart: departIso,
        },
        (message) => {
          if (seq === searchSeq.current) setFind((f) => ({ ...f, message }));
        },
      );
      if (seq !== searchSeq.current) return;
      setFind({ status: 'done', message: '', routes: res.routes, notes: res.notes });
      setSelected(res.routes[0]?.id ?? null);
      if (res.routes.length) mapRef.current?.fitRoutes(res.routes);
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setFind({ status: 'error', message: e instanceof Error ? e.message : 'Something went wrong.', routes: [], notes: [] });
    }
  };

  const select = (id: string) => {
    setSelected(id);
    const r = find.routes.find((x) => x.id === id);
    if (r) mapRef.current?.fitRoutes([r]);
  };

  const openDetail = (id: string) => {
    setShown(null);
    setDetail(id);
    setSheet('half');
    const r = find.routes.find((x) => x.id === id) ?? plan.route;
    if (r) mapRef.current?.fitRoutes([r]);
  };

  /* ---------- planning a route by hand ---------- */
  useEffect(() => {
    if (waypoints.length < 2) {
      planSeq.current++;
      setPlan({ route: null, status: 'idle', message: '' });
      return;
    }
    const seq = ++planSeq.current;
    setPlan((p) => ({ ...p, status: 'loading', message: 'Finding the way…' }));
    call('route', { waypoints, paceKmh: settings.paceKmh }, (message) => {
      if (seq === planSeq.current) setPlan((p) => ({ ...p, message }));
    })
      .then((route) => {
        if (seq === planSeq.current) setPlan({ route, status: 'idle', message: '' });
      })
      .catch((e: Error) => {
        if (seq === planSeq.current) setPlan({ route: null, status: 'error', message: e.message });
      });
  }, [waypoints, settings.paceKmh]);

  const locateMe = () => {
    if (!navigator.geolocation) return flash('This device does not share its location.');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        mapRef.current?.setMe(p);
        mapRef.current?.flyTo(p, 14);
      },
      () => flash('Could not get your location.'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  /* ---------- the sheet's drag handle ---------- */
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const onHandleDown = (e: PointerEvent) => {
    drag.current = { y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onHandleUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dy = e.clientY - d.y;
    const order: SheetSize[] = ['peek', 'half', 'full'];
    const i = order.indexOf(sheet);
    if (Math.abs(dy) < 12) setSheet(order[(i + 1) % 3]);
    else setSheet(order[Math.max(0, Math.min(2, i + (dy < 0 ? 1 : -1)))]);
  };

  const units = settings.units;
  const inDetail = !!detailRoute && !following;

  return (
    <div class={`app ${following ? 'is-following' : ''}`} style={{ '--sheet-h': following ? '0px' : sheet === 'peek' ? '132px' : '52dvh' }}>
      <div key="map" ref={mapEl} class="map" />

      <div key="buttons" class="map-buttons">
        <button class="fab" onClick={() => setLayersOpen(!layersOpen)} aria-expanded={layersOpen} aria-label="Map layers" title="Map layers">
          ◧
        </button>
        <button class="fab" onClick={locateMe} aria-label="Show my location" title="Show my location">
          ⌖
        </button>
      </div>

      {layersOpen && (
        <div key="layers" class="layers" role="dialog" aria-label="Map layers">
          <div class="layers-title">Map</div>
          {(
            [
              ['outdoor', 'Outdoor'],
              ['topo', 'Contours (OpenTopoMap)'],
              ['osm', 'Street (OpenStreetMap)'],
            ] as [BaseMap, string][]
          ).map(([id, label]) => (
            <label key={id} class="radio">
              <input type="radio" name="base" checked={settings.base === id} onChange={() => update({ base: id })} /> {label}
            </label>
          ))}
          <div class="layers-title">Show</div>
          <label class="radio">
            <input type="checkbox" checked={settings.showTrails} onChange={(e) => update({ showTrails: (e.target as HTMLInputElement).checked })} /> Paths
            and rights of way
          </label>
          <label class="radio">
            <input
              type="checkbox"
              checked={settings.showWaymarked}
              onChange={(e) => update({ showWaymarked: (e.target as HTMLInputElement).checked })}
            />{' '}
            Long-distance trails (zoomed out)
          </label>
          <ul class="legend legend-map">
            <li><span class="lk lk-footpath" /> Public footpath</li>
            <li><span class="lk lk-bridleway" /> Bridleway or byway</li>
            <li><span class="lk lk-path" /> Other path</li>
            <li><span class="lk lk-track" /> Track</li>
            <li><span class="lk lk-named" /> Waymarked trail</li>
          </ul>
          <button class="btn btn-quiet" onClick={() => setLayersOpen(false)}>
            Done
          </button>
        </div>
      )}

      {trailNote && !following && sheet !== 'full' && <div key="note" class="map-note">{trailNote}</div>}
      {toast && <div key="toast" class="toast" role="alert">{toast}</div>}

      {following && (
        <FollowBar
          key="follow"
          route={following}
          units={units}
          onPosition={(p, centre) => {
            mapRef.current?.setMe(p);
            if (p && centre) mapRef.current?.flyTo(p, Math.max(15, mapRef.current.map.getZoom()));
          }}
          onStop={() => setFollowing(null)}
        />
      )}

      {!following && (
        <div key="sheet" class={`sheet sheet-${sheet}`}>
          <div class="sheet-handle" onPointerDown={onHandleDown} onPointerUp={onHandleUp} role="button" aria-label="Resize panel" tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSheet(sheet === 'full' ? 'peek' : sheet === 'half' ? 'full' : 'half'); }}>
            <span />
          </div>
          {!inDetail && (
            <div key="tabs" class="tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'find'} class={tab === 'find' ? 'on' : ''} onClick={() => setTab('find')}>
                Find a walk
              </button>
              <button role="tab" aria-selected={tab === 'plan'} class={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>
                Plan a route
              </button>
            </div>
          )}
          <div key="body" class="sheet-body">
            {inDetail ? (
              <RouteDetail
                key="detail"
                route={detailRoute!}
                colour={colourOf(detailRoute!.id)}
                units={units}
                paceKmh={settings.paceKmh}
                depart={tab === 'plan' ? new Date().toISOString() : searchDepart}
                onBack={() => {
                  setDetail(null);
                  setShown(null);
                  mapRef.current?.setProbe(null);
                }}
                onFollow={(r) => {
                  setFollowing(r);
                  mapRef.current?.fitRoutes([r]);
                }}
                onShow={setShown}
                onProbe={(p) => mapRef.current?.setProbe(p)}
              />
            ) : tab === 'find' ? (
              <FindPanel
                key="find"
                settings={settings}
                update={update}
                depart={depart}
                setDepart={setDepart}
                find={find}
                selected={selected}
                near={() => (mapRef.current && mapRef.current.map.getZoom() > 8 ? mapRef.current.center() : null)}
                onSearch={search}
                onEdit={() => {
                  searchSeq.current++;
                  setFind({ status: 'idle', message: '', routes: [], notes: [] });
                  setSelected(null);
                }}
                onSelect={select}
                onOpen={openDetail}
              />
            ) : (
              <PlanPanel
                key="plan"
                waypoints={waypoints}
                route={plan.route}
                status={plan.status}
                message={plan.message}
                units={units}
                onUndo={() => setWaypoints((w) => w.slice(0, -1))}
                onClear={() => setWaypoints([])}
                onCloseLoop={() => setWaypoints((w) => [...w, w[0]])}
                onOpen={() => plan.route && openDetail(plan.route.id)}
              />
            )}
            {!inDetail && (
              <footer class="about">
                Paths from{' '}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
                  OpenStreetMap
                </a>
                , timetables from{' '}
                <a href="https://transitous.org/sources/" target="_blank" rel="noopener">
                  Transitous
                </a>
                , base map by{' '}
                <a href="https://openfreemap.org" target="_blank" rel="noopener">
                  OpenFreeMap
                </a>
                . UK only for now.
              </footer>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
