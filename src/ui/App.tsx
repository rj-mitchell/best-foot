import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { inBritishIsles, type BBox, type LatLon } from '../engine/geo';
import type { RouteResult } from '../engine/planner';
import { call } from './api';
import { FindPanel, type FindState } from './components/FindPanel';
import { FollowBar } from './components/FollowBar';
import { InstallHint } from './components/InstallHint';
import { Notices, markNoticeSeen, noticeSeen, type NoticePage } from './components/Notices';
import { PrintView, type PrintJob } from './components/PrintView';
import { PlanPanel } from './components/PlanPanel';
import { RouteDetail } from './components/RouteDetail';
import { DoneList, FinishSheet } from './components/Walked';
import { addDone, doneBefore, finish, loadDone, removeDone, storeTrack, updateDone, type DoneWalk, type Track } from './done';
import { fmtDist, fmtHeight } from './format';
import { accessLand } from './access';
import { download, trackGpx } from './gpx';
import { readGpx, readShareLink, shareLink, type SharedWalk } from './share';
import { describePoint } from './geocode';
import { ROUTE_COLOURS } from './colours';
import type { BaseMap, MapView } from './map';
import { canKeepMaps, keepMap, mapKept, pruneMaps, type KeptMap } from './offline';
import { keepAbout } from './about';
import { HILLS, HILL_LISTS, labelOf } from '../engine/hills';
import { hillsReady } from '../engine/hills-ready';
import { newerVersion, takeNewVersion } from './fresh';
import { keepStories } from './story';
import { addSaved, forgetLast, keyOf, loadLast, loadSaved, rememberLast, removeSaved, type SavedWalk } from './saved';
import { goingOf, hoursOf, kmOf, loadSettings, paceOf, saveSettings, type Settings } from './state';

type SheetSize = 'peek' | 'half' | 'full';
type Tab = 'find' | 'plan';
const PLAN_COLOUR = ROUTE_COLOURS[1];
const UK_VIEW = { center: { lat: 54.4, lon: -3.2 }, zoom: 5 };

const isWide = () => window.matchMedia('(min-width: 900px)').matches;

/** How much of each edge of the map the panel, the map credits above it and the controls cover. */
function panelPadding(sheet: SheetSize, following: boolean) {
  if (isWide()) return { top: 40, bottom: 40, left: 440, right: 40 };
  const h = window.innerHeight;
  return { top: following ? 200 : 40, left: 10, right: 10, bottom: following ? 30 : (sheet === 'peek' ? 140 : Math.round(h * 0.52)) + 70 };
}

/** The hill lists chosen, as their bits added up. */
const hillBits = (codes: string[]): number => HILL_LISTS.reduce((a, l) => (codes.includes(l.code) ? a | l.bit : a), 0);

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
  /** The safety, privacy and terms pages: the first is put up once before the app is first used. */
  const [printing, setPrinting] = useState<PrintJob | null>(null);
  const [notice, setNotice] = useState<{ page: NoticePage; first?: boolean } | null>(() => (noticeSeen() ? null : { page: 'safety', first: true }));
  const [saved, setSaved] = useState<SavedWalk[]>(loadSaved);
  const [last, setLast] = useState<RouteResult | null>(loadLast);
  /** Walks that have been walked, and one just stopped that is waiting to be kept or not. */
  const [done, setDone] = useState<DoneWalk[]>(loadDone);
  const [finished, setFinished] = useState<{ route: RouteResult; track: Track } | null>(null);
  // The hill lists come as a file of their own, a moment after the app.
  const [hillsIn, setHillsIn] = useState(HILLS.length > 0);
  useEffect(() => {
    void hillsReady.then((ok) => ok && setHillsIn(true));
  }, []);
  /** A walk being brought in from a link or a file. */
  const [bringing, setBringing] = useState('');
  /** A saved walk opened from the list (it belongs to neither the search results nor the planner). */
  const [extra, setExtra] = useState<RouteResult | null>(null);
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapView | null>(null);
  // The map library is the biggest part of the app, so it is fetched after the rest has started.
  const [mapReady, setMapReady] = useState(false);
  const searchSeq = useRef(0);
  const colours = useRef(new Map<string, number>());
  const planSeq = useRef(0);
  const trailSeq = useRef(0);
  const trailTimer = useRef<number | undefined>(undefined);
  const accessSeq = useRef(0);
  const accessTimer = useRef<number | undefined>(undefined);

  const update = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });

  // Handlers registered once with the map read the latest state through this ref.
  const live = useRef({ tab, find, settings, following, detail, selected });
  live.current = { tab, find, settings, following, detail, selected };

  /* ---------- staying up to date ---------- */
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let looked = Date.now();
    const look = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - looked < 3 * 60_000) return;
      looked = Date.now();
      if (!(await newerVersion())) return;
      const st = live.current;
      // With nothing on screen to lose, the new copy is simply taken; otherwise it is offered.
      const idle = st.tab === 'find' && st.find.status === 'idle' && !st.following && !st.detail;
      if (!(idle && takeNewVersion())) setStale(true);
    };
    document.addEventListener('visibilitychange', look);
    const timer = setInterval(look, 30 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', look);
      clearInterval(timer);
    };
  }, []);

  /* ---------- map setup ---------- */
  useEffect(() => {
    let gone = false;
    let made: MapView | null = null;
    const make = ({ MapView }: typeof import('./map')) => {
      if (gone) return;
      const s = live.current.settings;
      const view = s.start ? { center: s.start, zoom: 12.5 } : UK_VIEW;
      const mv = new MapView(mapEl.current!, s.base, view, {
        onTap: (p) => {
          const st = live.current;
          if (st.following || st.detail) return;
          if (!inBritishIsles(p)) return flash('Best Foot only covers Britain and Ireland for now.');
          if (st.tab === 'plan') return setWaypoints((w) => [...w, p]);
          if (st.find.status === 'idle' || st.find.status === 'error') {
            update({ start: { ...p, label: 'Dropped pin' } });
            void describePoint(p).then((label) => {
              const cur = live.current.settings.start;
              if (label && cur && cur.lat === p.lat && cur.lon === p.lon) update({ start: { ...p, label } });
            });
          }
        },
        onHillTap: (id) => {
          const h = HILLS.find((x) => x.id === id);
          if (!h) return;
          const list = labelOf(h.lists);
          flash(`${h.name}, ${fmtHeight(h.m, live.current.settings.units)}${list ? `: a ${list.name}` : ''}`);
        },
        onRouteTap: (id) => {
          if (live.current.tab === 'find' && !live.current.following && !live.current.detail) {
            setSelected(id);
            setSheet((sz) => (sz === 'peek' ? 'half' : sz));
          }
        },
        onMove: (bbox, zoom) => {
          loadTrails(bbox, zoom);
          loadAccess(bbox, zoom);
        },
        onWaypointDrag: (i, p) => setWaypoints((w) => w.map((x, j) => (j === i ? p : x))),
      });
      mv.setTrailsVisible(s.showTrails);
      mv.setWaymarkedVisible(s.showWaymarked);
      mv.setAccessVisible(s.showAccess);
      mv.setHills(s.showHills, hillBits(s.hillLists));
      mapRef.current = mv;
      mv.padding = panelPadding('half', false);
      // With no starting point yet, frame Great Britain in the part of the map the panel leaves visible.
      if (!s.start) mv.map.fitBounds([-7.8, 49.9, 1.9, 58.8], { padding: 4, duration: 0 });
      made = mv;
      setMapReady(true);
    };
    // Once more if the first try fails, as it can on a train.
    const load = () => import('./map');
    void load()
      .catch(() => new Promise<typeof import('./map')>((ok, no) => setTimeout(() => load().then(ok, no), 3000)))
      .then(make)
      .catch(() => !gone && flash('The map could not be loaded. Check your connection and reload.'));
    return () => {
      gone = true;
      made?.map.remove();
    };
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

  /** Load England's open access land for what the map is showing, when that layer is on. */
  const loadAccess = (bbox: BBox, zoom: number) => {
    window.clearTimeout(accessTimer.current);
    if (!live.current.settings.showAccess || zoom < 10) return;
    accessTimer.current = window.setTimeout(async () => {
      const seq = ++accessSeq.current;
      try {
        const data = await accessLand(bbox, zoom);
        if (seq === accessSeq.current) mapRef.current?.setAccess(data);
      } catch {
        if (seq === accessSeq.current) flash('Access land could not be loaded just now');
      }
    }, 700);
  };

  /* ---------- keep the map in step with state ---------- */
  useEffect(() => {
    mapRef.current?.setBase(settings.base);
  }, [settings.base]);
  useEffect(() => {
    mapRef.current?.setTrailsVisible(settings.showTrails);
    mapRef.current?.setWaymarkedVisible(settings.showWaymarked);
  }, [settings.showTrails, settings.showWaymarked]);
  useEffect(() => {
    const mv = mapRef.current;
    if (!mv) return;
    mv.setAccessVisible(settings.showAccess);
    if (settings.showAccess) {
      const v = mv.view();
      loadAccess(v.bbox, v.zoom);
    }
  }, [settings.showAccess]);
  useEffect(() => {
    mapRef.current?.setHills(settings.showHills, hillBits(settings.hillLists));
  }, [settings.showHills, settings.hillLists.join(), hillsIn]);

  // Each walk keeps the colour it was first shown in, even when more walks arrive and the list reorders.
  for (const r of find.routes) if (!colours.current.has(r.id)) colours.current.set(r.id, colours.current.size);
  const colourOf = (id: string) => {
    const i = colours.current.get(id);
    return i !== undefined && find.routes.some((r) => r.id === id) ? ROUTE_COLOURS[i % ROUTE_COLOURS.length] : PLAN_COLOUR;
  };

  const detailRoute = useMemo(() => {
    if (!detail) return null;
    return (
      find.routes.find((r) => r.id === detail) ?? (plan.route?.id === detail ? plan.route : null) ?? (extra?.id === detail ? extra : null)
    );
  }, [detail, find.routes, plan.route, extra]);
  const fromSearch = !!detailRoute && find.routes.includes(detailRoute);
  // When a saved walk is opened, find out how much of its map is on the device.
  useEffect(() => {
    if (!detailRoute) return;
    const key = keyOf(detailRoute);
    if (!saved.some((s) => s.key === key)) return;
    let live = true;
    void mapKept(detailRoute.coords).then((got) => live && setKept((k) => (k[key] === undefined ? { ...k, [key]: got } : k)));
    return () => {
      live = false;
    };
  }, [detailRoute?.id, saved]);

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
        find.status === 'done' ? find.routes.map((r) => ({ route: r, colour: colourOf(r.id) })) : [],
        selected,
      );
    }
    mv.setStart(tab === 'find' && !following && !detailRoute && find.status !== 'done' ? settings.start : null);
    mv.setWaypoints(tab === 'plan' && !following && !detailRoute ? waypoints : []);
  }, [tab, find, selected, detailRoute, shown, plan.route, waypoints, following, settings.start, mapReady]);

  // Tell the map how much of it the panel covers, so routes are framed in what's visible.
  useEffect(() => {
    if (mapRef.current) mapRef.current.padding = panelPadding(sheet, !!following);
  }, [sheet, following, mapReady]);

  // Walks found, or one opened, before the map arrived: frame them now it has.
  useEffect(() => {
    if (!mapReady) return;
    const st = live.current;
    const open = st.following ?? st.find.routes.find((r) => r.id === st.detail);
    if (open) mapRef.current?.fitRoutes([open]);
    else if (st.find.status === 'done' && st.find.routes.length) mapRef.current?.fitRoutes(st.find.routes);
  }, [mapReady]);

  // Start fetching the paths around the chosen start while the rest of the search is being set up.
  const warmLat = settings.start?.lat;
  const warmLon = settings.start?.lon;
  const warmMeters = settings.targetKind === 'time' ? hoursOf(settings) * paceOf(settings) * 900 : kmOf(settings) * 1000;
  useEffect(() => {
    if (warmLat == null || warmLon == null || !inBritishIsles({ lat: warmLat, lon: warmLon })) return;
    // Not on a connection the person has asked to go easy on.
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = setTimeout(() => void call('warm', { start: { lat: warmLat, lon: warmLon }, meters: warmMeters }).catch(() => undefined), 700);
    return () => clearTimeout(t);
  }, [warmLat, warmLon, warmMeters]);

  /* ---------- finding walks ---------- */
  const search = async () => {
    if (!settings.start) return;
    const seq = ++searchSeq.current;
    const when = depart ? new Date(depart) : new Date();
    const departIso = (isNaN(when.getTime()) ? new Date() : when).toISOString();
    setSearchDepart(departIso);
    setSelected(null);
    setDetail(null);
    colours.current = new Map();
    setFind({ status: 'loading', message: 'Getting started…', routes: [], notes: [] });
    // An old copy of the app cannot read new path data, and a search is when that would show.
    void newerVersion().then((newer) => newer && setStale(true));
    // Circular walks are ready before one-way ones: show them as soon as they are.
    const early: { routes: RouteResult[] | null } = { routes: null };
    try {
      const res = await call(
        'suggest',
        {
          start: { lat: settings.start.lat, lon: settings.start.lon },
          target:
            settings.targetKind === 'time'
              ? { kind: 'time', minutes: hoursOf(settings) * 60 }
              : { kind: 'distance', meters: kmOf(settings) * 1000 },
          loops: settings.loops,
          linear: settings.linear,
          paceKmh: paceOf(settings),
          depart: departIso,
          // (A stop for a drink is a walker's question: it is not asked of a runner.)
          stop: settings.mode === 'run' ? 'none' : settings.stop,
          mode: settings.mode,
          surface: settings.surface,
          lit: settings.lit,
          hills: settings.hills,
          likes: settings.likes,
          dog: settings.dog,
        },
        (message) => {
          if (seq === searchSeq.current) setFind((f) => ({ ...f, message }));
        },
        (soFar) => {
          if (seq !== searchSeq.current || !soFar.routes.length) return;
          early.routes = soFar.routes;
          setFind({ status: 'done', message: settings.mode === 'run' ? 'Looking for one-way runs…' : 'Looking for one-way walks…', routes: soFar.routes, notes: [], more: true });
          setSelected(soFar.routes[0].id);
          mapRef.current?.fitRoutes(soFar.routes);
        },
      );
      if (seq !== searchSeq.current) return;
      const shown = early.routes;
      const now = live.current;
      setFind({ status: 'done', message: '', routes: res.routes, notes: res.notes });
      const kept = now.selected && res.routes.some((r) => r.id === now.selected) ? now.selected : null;
      setSelected(kept ?? res.routes[0]?.id ?? null);
      // Re-frame the map for late arrivals only if the first walks haven't been touched meanwhile.
      const untouched = !shown || (!now.detail && now.selected === shown[0].id && res.routes.length > shown.length);
      if (res.routes.length && untouched) mapRef.current?.fitRoutes(res.routes);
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
    setOpenedAt(new Date().toISOString());
    setSheet('half');
    const r = find.routes.find((x) => x.id === id) ?? plan.route;
    if (r) mapRef.current?.fitRoutes([r]);
  };

  const closeDetail = () => {
    setDetail(null);
    setShown(null);
    setExtra(null);
    mapRef.current?.setProbe(null);
    mapRef.current?.setFocus(null);
  };

  /* ---------- walks from elsewhere: a shared link, a GPX file ---------- */
  const bringIn = (w: SharedWalk, what: string) => {
    setBringing(`Opening ${what}…`);
    call('trace', { line: w.line, paceKmh: paceOf(settings), title: w.title || undefined, shape: w.shape, who: { ...goingOf(settings), ...(w.mode ? { mode: w.mode } : {}) } }, (m) => setBringing(m))
      .then((r) => {
        setBringing('');
        openSaved(r);
      })
      .catch((e: Error) => {
        setBringing('');
        flash(e.message);
      });
  };

  useEffect(() => {
    const open = () => {
      const w = readShareLink(location.hash);
      if (!w) return;
      // The walk is in hand: leave a clean address behind, so a reload does not open it again.
      history.replaceState(null, '', location.pathname + location.search);
      bringIn(w, w.mode === 'run' ? 'the shared run' : 'the shared walk');
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  const importGpx = (file: File) => {
    file
      .text()
      .then((xml) => {
        const w = readGpx(xml);
        if (!w) return flash('That file has no track or route in it.');
        bringIn({ ...w, title: w.title || file.name.replace(/\.gpx$/i, '') }, 'the file');
      })
      .catch(() => flash('That file could not be read.'));
  };

  const share = (r: RouteResult) => {
    const url = shareLink(r, location.origin + location.pathname);
    const text = `${r.title}: a ${fmtDist(r.length, settings.units)} ${r.mode === 'run' ? 'run' : 'walk'}`;
    const nav = navigator as Navigator & { share?: (d: { title: string; text: string; url: string }) => Promise<void> };
    if (nav.share) return void nav.share({ title: r.title, text, url }).catch(() => undefined);
    if (navigator.clipboard) return void navigator.clipboard.writeText(url).then(() => flash('Link copied: paste it into a message.'), () => flash('The link could not be copied.'));
    flash('This browser cannot share or copy links.');
  };

  /* ---------- finishing a walk ---------- */
  const stopFollowing = (track: Track) => {
    const route = following;
    setFollowing(null);
    // A few steps and a change of mind is not a walk worth asking about.
    if (route && track.walked >= 300) {
      setFinished({ route, track });
      setSheet('half');
      return;
    }
    storeTrack(null);
    forgetLast();
    setLast(null);
  };

  const closeFinished = (keep: { rating: number; note: string } | null) => {
    if (finished && keep) {
      const next = addDone(done, finish(finished.route, finished.track, keep.rating, keep.note));
      if (next) setDone(next);
      flash(next ? `Kept in the ${finished.route.mode === 'run' ? 'runs' : 'walks'} you have done.` : 'This device has no room to keep it.');
    }
    storeTrack(null);
    forgetLast();
    setLast(null);
    setFinished(null);
  };

  /* ---------- saved walks ---------- */
  const openSaved = (r: RouteResult) => {
    setExtra(r);
    setShown(null);
    setDetail(r.id);
    setOpenedAt(new Date().toISOString());
    setSheet('half');
    mapRef.current?.fitRoutes([r]);
  };

  const toggleSave = (r: RouteResult) => {
    const key = keyOf(r);
    if (saved.some((s) => s.key === key)) {
      const left = removeSaved(saved, key);
      setSaved(left);
      void pruneMaps(left.map((s) => s.route.coords));
      return flash(`Removed from saved ${r.mode === 'run' ? 'runs' : 'walks'}.`);
    }
    const next = addSaved(saved, r);
    if (!next) return flash('This device would not store it.');
    setSaved(next);
    if (!canKeepMaps() || !navigator.onLine) return flash(navigator.onLine ? 'Saved on this device.' : 'Saved. The map for it can be downloaded when you have a connection.');
    flash('Saved. Downloading the map so it works without signal…');
    void keepOffline(r, true);
  };

  /** How much of each saved walk's map is on the device (by saved key); 'busy' while downloading. */
  const [kept, setKept] = useState<Record<string, KeptMap | 'busy'>>({});
  const keepOffline = async (r: RouteResult, announce: boolean) => {
    const key = keyOf(r);
    setKept((k) => ({ ...k, [key]: 'busy' }));
    // What there is to read about the places on the way, too.
    void keepAbout([...r.highlights, ...(r.atFinish ?? [])]).then(() => keepStories(r));
    try {
      const got = await keepMap(r.coords);
      setKept((k) => ({ ...k, [key]: got }));
      if (announce)
        flash(
          got.have >= got.want
            ? `Saved with its map: this ${r.mode === 'run' ? 'run' : 'walk'} now works without signal.`
            : 'Saved, but only part of the map came down. Open it again with a connection to finish it.',
        );
    } catch {
      setKept((k) => ({ ...k, [key]: { have: 0, want: 1 } }));
      if (announce) flash('Saved, but the map could not be downloaded just now.');
    }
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
    call('route', { waypoints, paceKmh: paceOf(settings), who: goingOf(settings) }, (message) => {
      if (seq === planSeq.current) setPlan((p) => ({ ...p, message }));
    })
      .then((route) => {
        if (seq === planSeq.current) setPlan({ route, status: 'idle', message: '' });
      })
      .catch((e: Error) => {
        if (seq === planSeq.current) setPlan({ route: null, status: 'error', message: e.message });
      });
  }, [waypoints, paceOf(settings), settings.mode, settings.surface, settings.lit, settings.dog]);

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
    <main class={`app ${following ? 'is-following' : ''}`} style={{ '--sheet-h': following ? '0px' : sheet === 'peek' ? '132px' : '52dvh' }}>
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
          <label class="radio">
            <input type="checkbox" checked={settings.showAccess} onChange={(e) => update({ showAccess: (e.target as HTMLInputElement).checked })} /> Open
            access land (England)
          </label>
          {hillsIn && (
            <label class="radio">
              <input type="checkbox" checked={settings.showHills} onChange={(e) => update({ showHills: (e.target as HTMLInputElement).checked })} /> Summits on
              the hill lists
            </label>
          )}
          {hillsIn && settings.showHills && (
            <div class="chips hill-chips" role="group" aria-label="Which hill lists">
              {HILL_LISTS.map((l) => {
                const on = settings.hillLists.includes(l.code);
                return (
                  <label key={l.code} class={on ? 'chip on' : 'chip'} title={`A ${l.name} is ${l.gloss}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => update({ hillLists: on ? settings.hillLists.filter((c) => c !== l.code) : [...settings.hillLists, l.code] })}
                    />
                    {l.plural}
                  </label>
                );
              })}
            </div>
          )}
          <ul class="legend legend-map">
            <li><span class="lk lk-footpath" /> Public footpath</li>
            <li><span class="lk lk-bridleway" /> Bridleway or byway</li>
            <li><span class="lk lk-path" /> Other path</li>
            <li><span class="lk lk-track" /> Track</li>
            <li><span class="lk lk-named" /> Waymarked trail</li>
            {settings.showAccess && <li><span class="lk lk-access" /> Open access land: go anywhere on it on foot</li>}
            {settings.showHills && hillsIn && (
              <li>
                <span class="lk lk-hill" /> A summit on a hill list: tap it for its name
              </li>
            )}
          </ul>
          <button class="btn btn-quiet" onClick={() => setLayersOpen(false)}>
            Done
          </button>
        </div>
      )}

      {trailNote && !following && sheet !== 'full' && <div key="note" class="map-note">{trailNote}</div>}
      {stale && !following && (
        <div key="stale" class="stale-note" role="status">
          <span>A newer version of Best Foot is ready.</span>
          <button class="btn-small" onClick={() => location.reload()}>
            Reload
          </button>
          <button class="stale-close" onClick={() => setStale(false)} aria-label="Not now">
            ×
          </button>
        </div>
      )}
      {toast && <div key="toast" class="toast" role="alert">{toast}</div>}
      {printing && (
        <PrintView
          key="print"
          job={printing}
          units={units}
          picture={() => mapRef.current?.snapshot(printing.route) ?? Promise.resolve(null)}
          onClose={() => setPrinting(null)}
        />
      )}
      {notice && (
        <Notices
          key="notice"
          page={notice.page}
          first={notice.first}
          onPage={(page) => setNotice({ ...notice, page })}
          onClose={() => {
            if (notice.first) markNoticeSeen();
            setNotice(null);
          }}
        />
      )}

      {following && (
        <FollowBar
          key="follow"
          route={following}
          units={units}
          onPosition={(p, centre) => {
            mapRef.current?.setMe(p);
            if (p && centre) mapRef.current?.flyTo(p, Math.max(15, mapRef.current.map.getZoom()));
          }}
          voice={settings.voice}
          onVoice={(voice) => update({ voice })}
          onStop={stopFollowing}
        />
      )}

      {!following && (
        <div key="sheet" class={`sheet sheet-${sheet}`}>
          <div class="sheet-handle" onPointerDown={onHandleDown} onPointerUp={onHandleUp} role="button" aria-label="Resize panel" tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSheet(sheet === 'full' ? 'peek' : sheet === 'half' ? 'full' : 'half'); }}>
            <span />
          </div>
          {!inDetail && !finished && (
            <div key="tabs" class="tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'find'} class={tab === 'find' ? 'on' : ''} onClick={() => setTab('find')}>
                {settings.mode === 'run' ? 'Find a run' : 'Find a walk'}
              </button>
              <button role="tab" aria-selected={tab === 'plan'} class={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>
                Plan a route
              </button>
            </div>
          )}
          <div key="body" class="sheet-body">
            {bringing && (
              <div key="bringing" class="loading" role="status">
                <span class="spinner" aria-hidden="true" />
                <b>{bringing}</b>
              </div>
            )}
            {finished ? (
              <FinishSheet
                key="finished"
                route={finished.route}
                track={finished.track}
                units={units}
                onKeep={(rating, note) => closeFinished({ rating, note })}
                onDiscard={() => closeFinished(null)}
                onResume={() => {
                  setFollowing(finished.route);
                  setFinished(null);
                }}
              />
            ) : inDetail ? (
              <RouteDetail
                key="detail"
                onSafety={() => setNotice({ page: 'safety' })}
                onPrint={setPrinting}
                route={detailRoute!}
                colour={colourOf(detailRoute!.id)}
                units={units}
                paceKmh={detailRoute!.mode === 'run' ? settings.runPaceKmh : settings.paceKmh}
                depart={fromSearch ? searchDepart : openedAt}
                backLabel={fromSearch ? (settings.mode === 'run' ? 'All runs' : 'All walks') : extra ? 'Back' : 'Back to planner'}
                onBack={closeDetail}
                onFollow={(r) => {
                  setFollowing(r);
                  rememberLast(r);
                  mapRef.current?.setFocus(null);
                  mapRef.current?.fitRoutes([r]);
                }}
                onShow={setShown}
                onProbe={(p) => mapRef.current?.setProbe(p)}
                onFocus={(p, label) => {
                  if (sheet === 'full') setSheet('half');
                  mapRef.current?.setFocus(p, label);
                }}
                saved={saved.some((s) => s.key === keyOf(detailRoute!))}
                onToggleSave={toggleSave}
                kept={kept[keyOf(detailRoute!)]}
                onKeepMap={(r) => void keepOffline(r, false)}
                onShare={share}
                done={doneBefore(done, detailRoute!)}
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
                colourOf={colourOf}
                near={() => (mapRef.current && mapRef.current.map.getZoom() > 8 ? mapRef.current.center() : null)}
                searchDepart={searchDepart}
                saved={saved}
                last={last}
                onOpenSaved={openSaved}
                after={
                  find.status === 'idle' && (
                    <DoneList
                      done={done}
                      units={units}
                      onOpen={openSaved}
                      onChange={(id, patch) => setDone(updateDone(done, id, patch))}
                      onRemove={(id) => setDone(removeDone(done, id))}
                      onTrack={(d) => d.track && download(`${d.title} as ${d.run ? 'run' : 'walked'}`, trackGpx(d.title, d.track, d.at))}
                    />
                  )
                }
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
                onImport={importGpx}
              />
            )}
            {!inDetail && !finished && <InstallHint key="install" />}
            {!inDetail && !finished && (
              <footer class="about">
                <div class="about-links">
                  <button class="linkish" onClick={() => setNotice({ page: 'safety' })}>
                    Before you set out
                  </button>
                  <button class="linkish" onClick={() => setNotice({ page: 'privacy' })}>
                    Privacy
                  </button>
                  <button class="linkish" onClick={() => setNotice({ page: 'terms' })}>
                    Terms and credits
                  </button>
                </div>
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
                . Britain and Ireland only for now.
              </footer>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
