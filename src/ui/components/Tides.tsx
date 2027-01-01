import { useEffect, useState } from 'preact/hooks';
import type { RouteResult } from '../../engine/planner';
import { reachOf } from '../alerts';
import { fmtClock } from '../format';
import { bySea, crossingNote, tideLine, tidesFor, type Tides as TidesAt } from '../tides';

/** High and low water while a walk by the sea is out, worked out on the phone for the nearest tide gauge. */
export function Tides({ route, depart }: { route: RouteResult; depart: string }) {
  const [tides, setTides] = useState<TidesAt | null>(null);
  const sea = bySea(route);
  // Worked out again when the time of setting off moves, not with every tick of the clock.
  const slot = Math.floor(Date.parse(depart) / 600000);

  useEffect(() => {
    setTides(null);
    if (!sea) return;
    let live = true;
    tidesFor(reachOf(route.coords).at, Date.parse(depart), route.minutes)
      .then((t) => live && setTides(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [route.id, slot]);

  if (!sea || !tides || !tides.turns.length) return null;
  const start = Date.parse(depart);
  const end = start + route.minutes * 60000;
  const clock = (ms: number) => fmtClock(new Date(ms));
  const line = tideLine(tides.turns, start, end, clock);
  // When the walk would be on ground the sea covers, by its share of the way.
  const covered = (route.hazards ?? []).filter((h) => h.kind === 'tidal');
  const at = (m: number) => start + (route.minutes * 60000 * m) / Math.max(1, route.length);
  const crossing = covered.length ? crossingNote(tides.turns, at(covered[0].from), at(covered[covered.length - 1].to), clock) : null;
  const km = Math.max(1, Math.round(tides.km));
  return (
    <section>
      <h3>Tides</h3>
      <ol class="tide-turns" aria-label="High and low water">
        {tides.turns.map((x) => (
          <li key={x.t} class={x.t >= start && x.t <= end ? 'tide-during' : ''}>
            <span class="muted">{x.high ? 'High' : 'Low'}</span>
            <b>{clock(x.t)}</b>
            <span class="muted">{x.level.toFixed(1)} m</span>
          </li>
        ))}
      </ol>
      {line && <div>{line}</div>}
      {tides.turns.some((x) => x.big) && <div class="small">A big (spring) tide: it comes higher up the shore, and goes out further.</div>}
      {crossing && <div class={crossing.grave ? 'warn' : 'small tide-crossing'}>{crossing.text}</div>}
      <div class="muted small tide-note">
        Worked out for the tide gauge at {tides.gauge}, {km} km away.{' '}
        {km > 12 ? 'Along the coast the tide can turn up to an hour earlier or later than there, and later still up an estuary. ' : ''}
        Wind and pressure move it too. Heights are above the lowest tide predicted at the gauge.
      </div>
    </section>
  );
}
