import type { ServiceSummary, TransitInfo } from '../../engine/transit';
import { fmtClock, fmtDay, fmtHeadway } from '../format';
import { kindsOf, RideIcon } from './RideIcon';

interface Props {
  info: TransitInfo | null | undefined;
  /** ISO time the walker expects to need the ride (end of walk, or departure when riding out first). */
  readyAt: string;
  /** "back" = ride home after the walk; "out" = ride out before walking back. */
  direction: 'back' | 'out';
  loading?: boolean;
  /** It is a run that the ride goes with. */
  run?: boolean;
}

function Service({ s, readyAt, direction, main, partial, run }: { s: ServiceSummary; readyAt: string; direction: 'back' | 'out'; main: boolean; partial: boolean; run?: boolean }) {
  const ready = Date.parse(readyAt);
  const j = s.journeys;
  const walk = j[0].walkBefore;
  // Leave time to reach the stop.
  const usable = j.filter((x) => Date.parse(x.firstRide) >= ready + walk * 60000);
  const next = usable.slice(0, 4);
  const last = j[j.length - 1];
  const missed = usable.length === 0;
  const tight = !missed && usable.length === 1 && j.length > 1;
  return (
    <div class={`service ${main ? 'service-main' : ''}`}>
      <div class="service-head">
        <span class="service-badge">
          {kindsOf(s)
            .filter((k, i, all) => all.indexOf(k) === i)
            .map((k) => (
              <RideIcon key={k} kind={k} />
            ))}{' '}
          {s.label}
        </span>
        <span class="service-freq">
          {s.headway ? fmtHeadway(s.headway) : j.length === 1 ? 'one a day' : `${j.length} a day`} · {s.typicalMinutes} min
        </span>
      </div>
      <div class="service-stops">
        From <b>{s.boardAt}</b>
        {walk > 1 ? ` (${walk} min walk)` : ''} to <b>{s.alightAt}</b>
        {j[0].walkAfter > 1 ? ` (then ${j[0].walkAfter} min walk)` : ''}
        {s.changes ? ` · ${s.changes} change` : ''}
      </div>
      {missed && partial ? (
        <div class="warn">No departures were found after {fmtClock(readyAt)} — check with the operator.</div>
      ) : missed ? (
        <div class="warn">
          The last one leaves at {fmtClock(last.firstRide)} — before you would {direction === 'back' ? 'finish' : 'set off'} (about{' '}
          {fmtClock(readyAt)}). Start earlier or choose another {run ? 'run' : 'walk'}.
        </div>
      ) : (
        <div class="service-times">
          <span class="muted">{direction === 'back' ? `After you finish (about ${fmtClock(readyAt)})` : `From ${fmtClock(readyAt)}`}:</span>{' '}
          {next.map((x) => (
            <span class="time-chip" key={x.firstRide}>
              {fmtClock(x.firstRide)}
            </span>
          ))}
          {!partial && <span class="muted"> · last {fmtClock(last.firstRide)}</span>}
        </div>
      )}
      {tight && !partial && <div class="warn">Only one departure left after that — don't miss it.</div>}
    </div>
  );
}

export function TransitBox({ info, readyAt, direction, loading, run }: Props) {
  if (loading) return <div class="transit"><div class="muted">Reading timetables…</div></div>;
  if (info === undefined) return null;
  if (info === null) {
    return (
      <div class="transit">
        <div class="warn">Timetable information is unavailable right now. Check locally before relying on a ride {direction === 'back' ? 'back' : 'out'}.</div>
      </div>
    );
  }
  if (!info.services.length) {
    return (
      <div class="transit">
        <div class="warn">No bus or train was found for this trip on {fmtDay(info.day)}.</div>
      </div>
    );
  }
  return (
    <div class="transit">
      {info.services.map((s, i) => (
        <Service key={s.label + s.boardAt} s={s} readyAt={readyAt} direction={direction} main={i === 0} partial={!!info.partial} run={run} />
      ))}
      <div class="fineprint">
        Timetable for {fmtDay(info.day)}, from{' '}
        <a href="https://transitous.org/sources/" target="_blank" rel="noopener">
          Transitous open data
        </a>
        . Services change — check with the operator before you travel.
      </div>
    </div>
  );
}
