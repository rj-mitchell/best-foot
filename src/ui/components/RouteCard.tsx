import type { RouteResult } from '../../engine/planner';
import { fmtClimb, fmtDist, fmtDuration, fmtHeadway, type Units } from '../format';

export const SHAPE_LABEL: Record<RouteResult['shape'], string> = {
  loop: 'Circular',
  lollipop: 'Circular',
  'out-and-back': 'There and back',
  linear: 'One way',
  custom: 'Your route',
};

export function KindBar({ route }: { route: RouteResult }) {
  const L = route.length || 1;
  const parts: [string, number, string][] = [
    ['Paths', route.byKind.path, 'k-path'],
    ['Tracks', route.byKind.track, 'k-track'],
    ['Quiet lanes', route.byKind.lane, 'k-lane'],
    ['Roads', route.byKind.road, 'k-road'],
  ];
  return (
    <div class="kindbar" role="img" aria-label={parts.map(([n, m]) => `${n} ${Math.round((m / L) * 100)}%`).join(', ')}>
      {parts.map(([name, m, cls]) => (m / L > 0.005 ? <span key={name} class={cls} style={{ flexGrow: m }} title={name} /> : null))}
    </div>
  );
}

export function offRoadPct(route: RouteResult): number {
  return Math.round(((route.byKind.path + route.byKind.track) / (route.length || 1)) * 100);
}

interface Props {
  route: RouteResult;
  colour: string;
  units: Units;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}

export function RouteCard({ route, colour, units, selected, onSelect, onOpen }: Props) {
  const svc = route.transit?.services[0];
  return (
    <li class={`card ${selected ? 'card-selected' : ''}`} style={{ '--route': colour }}>
      <button class="card-main" onClick={selected ? onOpen : onSelect} aria-pressed={selected}>
        <div class="card-top">
          <span class="swatch" aria-hidden="true" />
          <span class={`badge badge-${route.shape}`}>{SHAPE_LABEL[route.shape]}</span>
          {route.demanding > 200 && <span class="badge badge-hard">Rough ground</span>}
        </div>
        <div class="card-title">{route.title}</div>
        <div class="card-stats">
          <b>{fmtDist(route.length, units)}</b>
          <span>{fmtDuration(route.minutes)}</span>
          <span>↑ {fmtClimb(route.ascent, units)}</span>
          <span>{offRoadPct(route)}% off-road</span>
        </div>
        <KindBar route={route} />
        {svc && (
          <div class="card-transit">
            <span aria-hidden="true">🚌</span> {svc.label} back from {svc.boardAt}
            {svc.headway ? `, ${fmtHeadway(svc.headway)}` : `, ${svc.journeys.length} a day`}
          </div>
        )}
        {route.shape === 'linear' && route.transit === null && <div class="card-transit">Ride back: timetable unavailable</div>}
      </button>
      {selected && (
        <button class="btn btn-primary card-open" onClick={onOpen}>
          Details and directions
        </button>
      )}
    </li>
  );
}
