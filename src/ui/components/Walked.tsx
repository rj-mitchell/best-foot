import { useState } from 'preact/hooks';
import type { RouteResult } from '../../engine/planner';
import type { DoneWalk, Track } from '../done';
import type { Hill } from '../../engine/hills';
import { fmtDist, fmtDuration, fmtPace, kinds, type Units } from '../format';
import type { Summits } from '../summits';
import { SummitsReached } from './Summits';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One to five stars, as buttons or (with no `onRate`) just to look at. */
export function Stars({ value, onRate }: { value: number; onRate?: (n: number) => void }) {
  if (!onRate) {
    return value ? (
      <span class="stars-shown" aria-label={`${value} out of 5`}>
        {'★'.repeat(value)}
        <span class="stars-empty">{'★'.repeat(5 - value)}</span>
      </span>
    ) : null;
  }
  return (
    <div class="stars" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} class={n <= value ? 'star on' : 'star'} role="radio" aria-checked={n === value} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onRate(n === value ? 0 : n)}>
          ★
        </button>
      ))}
    </div>
  );
}

const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

interface FinishProps {
  route: RouteResult;
  track: Track;
  units: Units;
  /** The listed summits it went over, and the walker's count before this walk. */
  tops?: Hill[];
  summits?: Summits;
  onKeep: (rating: number, note: string) => void;
  onDiscard: () => void;
  onResume: () => void;
}

/** Shown when a walk is stopped: what was walked, and what the walker made of it. */
export function FinishSheet({ route, track, units, tops, summits, onKeep, onDiscard, onResume }: FinishProps) {
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState('');
  const mins = (track.latest - track.started) / 60000;
  const whole = track.walked > 0.85 * route.length;
  const run = route.mode === 'run';
  return (
    <div class="panel walked">
      <h2 class="panel-title">{run ? (whole ? 'Run finished' : 'Run stopped') : whole ? 'Walk finished' : 'Walk stopped'}</h2>
      <div class="walked-title">{route.title}</div>
      <div class="walked-stats">
        <b>{fmtDist(track.walked, units, run ? 2 : undefined)}</b> {run ? 'run' : 'walked'} in <b>{fmtDuration(mins, run)}</b>
        {run && track.walked > 300 && mins > 0.5 && <span> · {fmtPace((mins * 60) / (track.walked / 1000), units)}</span>}
        {!whole && <span class="muted"> · of {fmtDist(route.length, units)}</span>}
      </div>
      {tops && summits && <SummitsReached tops={tops} summits={summits} />}
      <p class="hint">How was it? This is for your own record: it does not change what is suggested.</p>
      <Stars value={rating} onRate={setRating} />
      <textarea class="input walked-note" rows={2} maxLength={500} placeholder="A note for next time (optional)" value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} />
      <div class="actions">
        <button class="btn btn-primary" onClick={() => onKeep(rating, note)}>
          Keep in my {run ? 'runs' : 'walks'}
        </button>
        <button class="btn" onClick={onResume}>
          Carry on {run ? 'running' : 'walking'}
        </button>
        <button class="btn" onClick={onDiscard}>
          Don't keep
        </button>
      </div>
    </div>
  );
}

interface ListProps {
  done: DoneWalk[];
  units: Units;
  onOpen: (route: RouteResult) => void;
  onChange: (id: string, patch: { rating?: number; note?: string }) => void;
  onRemove: (id: string) => void;
  onTrack: (d: DoneWalk) => void;
}

/** The walks done, newest first; one opens to show its note and what can be done with it. */
export function DoneList({ done, units, onOpen, onChange, onRemove, onTrack }: ListProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  if (!done.length) return null;
  const shown = all ? done : done.slice(0, 5);
  return (
    <section class="saved walked-list">
      <h2 class="panel-title">{cap(kinds(done.map((d) => (d.run ? 'run' : 'walk'))))} you've done</h2>
      {shown.map((d) => (
        <div key={d.id} class="walked-item">
          <button class="saved-row" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>
            <b>{d.title}</b>
            <span class="muted small">
              <Stars value={d.rating} /> {day(d.at)} · {fmtDist(d.walked, units)} in {fmtDuration(d.seconds / 60, d.run)}
            </span>
          </button>
          {open === d.id && (
            <div class="walked-more">
              <Stars value={d.rating} onRate={(n) => onChange(d.id, { rating: n })} />
              <textarea class="input walked-note" rows={2} maxLength={500} placeholder="A note for next time" value={d.note} onChange={(e) => onChange(d.id, { note: (e.target as HTMLTextAreaElement).value })} />
              <div class="actions">
                {d.route && (
                  <button class="btn" onClick={() => onOpen(d.route!)}>
                    Open the {d.run ? 'run' : 'walk'}
                  </button>
                )}
                {d.track && d.track.length >= 4 && (
                  <button class="btn" onClick={() => onTrack(d)}>
                    My track (GPX)
                  </button>
                )}
                <button class="btn" onClick={() => onRemove(d.id)}>
                  Remove
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
      {done.length > 5 && !all && (
        <button class="btn btn-quiet" onClick={() => setAll(true)}>
          Show all {done.length}
        </button>
      )}
    </section>
  );
}

/** "You walked this on 3 Jan 2027 ★★★★": a line for the walk's own page. */
export function DoneBefore({ d }: { d: DoneWalk }) {
  return (
    <div class="muted small walked-before">
      You {d.run ? 'ran' : 'walked'} this on {day(d.at)} <Stars value={d.rating} />
      {d.note && <div class="walked-quote">“{d.note}”</div>}
    </div>
  );
}
