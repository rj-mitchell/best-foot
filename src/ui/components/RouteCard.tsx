import type { RouteResult } from '../../engine/planner';
import { gradeOf, hardestStretch } from '../../engine/elevation';
import { daylight } from '../daylight';
import { GRADE_LABEL, fmtClimb, fmtClock, fmtDist, fmtDuration, fmtHeadway, type Units } from '../format';
import { POI_ICON } from '../icons';
import { kindsOf, RideIcon } from './RideIcon';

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

/** The scenery worth mentioning on a card: at most two, biggest first. */
function sceneryShort(route: RouteResult, units: Units): string[] {
  const sc = route.scenic;
  if (!sc) return [];
  const L = route.length || 1;
  const parts: [number, string][] = [
    [sc.coast, 'coast'],
    [sc.water, 'by water'],
    [sc.wood, 'woodland'],
    // High ground and open country are mostly the same ground: say whichever there is more of.
    (sc.high ?? 0) > sc.open ? [sc.high ?? 0, 'high ground'] : [sc.open, 'open country'],
  ];
  return parts
    .filter(([m]) => m / L >= 0.1 && m >= 400)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 2)
    .map(([m, label]) => `${fmtDist(m, units, 1)} ${label}`);
}

interface Props {
  route: RouteResult;
  colour: string;
  units: Units;
  selected: boolean;
  /** ISO time the walker sets off, for daylight. */
  depart?: string;
  onSelect: () => void;
  onOpen: () => void;
}

export function GradeBadge({ route }: { route: RouteResult }) {
  const grade = gradeOf(route.length, route.ascent, route.profile ? hardestStretch(route.profile.dist, route.profile.ele) : 0, route.demanding);
  return (
    <span class={`badge badge-grade-${grade}`} title="Graded by how steeply it climbs and by its hardest stretch, not by its length">
      {GRADE_LABEL[grade]}
    </span>
  );
}

export function RouteCard({ route, colour, units, selected, depart, onSelect, onOpen }: Props) {
  const svc = route.transit?.services[0];
  const stop = route.refreshment;
  const light = depart ? daylight(route.start, depart, route.minutes) : null;
  const scenery = sceneryShort(route, units);
  return (
    <li class={`card ${selected ? 'card-selected' : ''}`} style={{ '--route': colour }}>
      <button class="card-main" onClick={selected ? onOpen : onSelect} aria-pressed={selected}>
        <div class="card-top">
          <span class="swatch" aria-hidden="true" />
          <span class={`badge badge-${route.shape}`}>{SHAPE_LABEL[route.shape]}</span>
          <GradeBadge route={route} />
          {route.demanding > 200 && <span class="badge badge-hard">Rough ground</span>}
          {route.easier && <span class="badge badge-easier">Gentlest</span>}
          {(route.paid ?? 0) > 150 && <span class="badge badge-hard">Entry fee</span>}
        </div>
        <div class="card-title">{route.title}</div>
        <div class="card-stats">
          <b>{fmtDist(route.length, units)}</b>
          <span>{fmtDuration(route.minutes)}</span>
          <span>↑ {fmtClimb(route.ascent, units)}</span>
          <span>{offRoadPct(route)}% off-road</span>
        </div>
        <KindBar route={route} />
        {scenery.length > 0 && <div class="card-scenery">{scenery.join(' · ')}</div>}
        {stop && (
          <div class="card-transit">
            <span aria-hidden="true">{POI_ICON[stop.kind]}</span> {stop.name} at {fmtDist(stop.at, units, 1)}
          </div>
        )}
        {light?.afterDark && (
          <div class="card-transit card-dark">
            <span aria-hidden="true">🌙</span> Finishes after dark (sunset {fmtClock(light.sunset)})
          </div>
        )}
        {svc && (
          <div class="card-transit">
            <RideIcon kind={kindsOf(svc)[0]} /> {svc.label} back from {svc.boardAt}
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
