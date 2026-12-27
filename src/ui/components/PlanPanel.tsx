import type { LatLon } from '../../engine/geo';
import type { RouteResult } from '../../engine/planner';
import { fmtClimb, fmtDist, fmtDuration, type Units } from '../format';
import { KindBar, offRoadPct } from './RouteCard';

interface Props {
  waypoints: LatLon[];
  route: RouteResult | null;
  status: 'idle' | 'loading' | 'error';
  message: string;
  units: Units;
  onUndo: () => void;
  onClear: () => void;
  onCloseLoop: () => void;
  onOpen: () => void;
  /** Follow a walk from a GPX file made elsewhere. */
  onImport: (file: File) => void;
}

export function PlanPanel({ waypoints, route, status, message, units, onUndo, onClear, onCloseLoop, onOpen, onImport }: Props) {
  const n = waypoints.length;
  const closed = n > 2 && waypoints[0].lat === waypoints[n - 1].lat && waypoints[0].lon === waypoints[n - 1].lon;
  return (
    <div class="panel">
      <h2 class="panel-title">Plan your own route</h2>
      <p class="hint">
        {n === 0
          ? 'Tap the map where you want to start, then tap again for each place you want to pass through. The route follows paths and trails between your points.'
          : n === 1
            ? 'Now tap the next place you want to walk to.'
            : 'Keep tapping to extend the route. Drag a numbered point to move it.'}
      </p>
      {status === 'loading' && (
        <div class="loading" role="status">
          <span class="spinner" aria-hidden="true" />
          <b>{message || 'Finding the way…'}</b>
        </div>
      )}
      {status === 'error' && <div class="warn">{message}</div>}
      {route && status !== 'loading' && (
        <div class="card card-selected" style={{ '--route': '#1565c0' }}>
          <div class="card-main static">
            <div class="card-title">{route.title}</div>
            <div class="card-stats">
              <b>{fmtDist(route.length, units)}</b>
              <span>{fmtDuration(route.minutes)}</span>
              <span>↑ {fmtClimb(route.ascent, units)}</span>
              <span>{offRoadPct(route)}% off-road</span>
            </div>
            <KindBar route={route} />
          </div>
          <button class="btn btn-primary card-open" onClick={onOpen}>
            Details, ride back and directions
          </button>
        </div>
      )}
      {n === 0 && status !== 'loading' && (
        <label class="btn gpx-open">
          Or open a GPX file
          <input
            type="file"
            accept=".gpx,application/gpx+xml,application/xml,text/xml"
            onChange={(e) => {
              const input = e.target as HTMLInputElement;
              if (input.files?.[0]) onImport(input.files[0]);
              input.value = '';
            }}
          />
        </label>
      )}
      {n > 0 && (
        <div class="actions">
          <button class="btn" onClick={onUndo}>
            Undo last point
          </button>
          {n > 1 && !closed && (
            <button class="btn" onClick={onCloseLoop}>
              Back to start
            </button>
          )}
          <button class="btn" onClick={onClear}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
