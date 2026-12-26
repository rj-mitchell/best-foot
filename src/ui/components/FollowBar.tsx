import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import type { RouteResult } from '../../engine/planner';
import { cumulative, locate, type Progress } from '../follow';
import { fmtDist, fmtDuration, fmtShort, type Units } from '../format';

interface Props {
  route: RouteResult;
  units: Units;
  onPosition: (p: LatLon | null, follow: boolean) => void;
  onStop: () => void;
}

/** Live progress along the chosen route, from the device's GPS. */
export function FollowBar({ route, units, onPosition, onStop }: Props) {
  const cum = useMemo(() => cumulative(route.coords), [route]);
  const [prog, setProg] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [centre, setCentre] = useState(true);
  const last = useRef<Progress | null>(null);
  const centreRef = useRef(true);
  centreRef.current = centre;

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('This device does not share its location.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const pr = locate(route.coords, cum, p, last.current);
        // Only trust progress while reasonably close to the route.
        if (pr.off < 150) last.current = pr;
        setProg(pr);
        setError(null);
        onPosition(p, centreRef.current);
      },
      (err) => setError(err.code === err.PERMISSION_DENIED ? 'Location permission was refused.' : 'Waiting for a GPS fix…'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
    // Keep the screen on while walking, where the browser allows it.
    let lock: { release: () => Promise<void> } | null = null;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    wl?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    return () => {
      navigator.geolocation.clearWatch(id);
      void lock?.release().catch(() => undefined);
      onPosition(null, false);
    };
  }, [route]);

  const total = route.length;
  const left = prog ? Math.max(0, total - prog.along) : total;
  const minsLeft = route.minutes * (left / (total || 1));
  const off = prog && prog.off > 40 ? prog.off : 0;
  const done = prog && left < 40 && prog.off < 60;

  return (
    <div class={`follow ${off ? 'follow-off' : ''}`} role="status">
      <div class="follow-main">
        {error ? (
          <b>{error}</b>
        ) : !prog ? (
          <b>Finding your position…</b>
        ) : done ? (
          <b>You've arrived. Well walked!</b>
        ) : off ? (
          <b>Off the route by {fmtShort(off, units)}</b>
        ) : (
          <b>
            {fmtDist(left, units)} to go · about {fmtDuration(minsLeft)}
          </b>
        )}
        <div class="follow-sub">{route.title}</div>
        <div class="follow-track" aria-hidden="true">
          <span style={{ width: `${Math.round(((total - left) / (total || 1)) * 100)}%` }} />
        </div>
      </div>
      <button class="btn btn-quiet" onClick={() => setCentre(!centre)} aria-pressed={centre} title="Keep the map centred on me">
        {centre ? 'Centred' : 'Centre'}
      </button>
      <button class="btn" onClick={onStop}>
        Stop
      </button>
    </div>
  );
}
