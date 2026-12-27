import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import type { HillWish, Like, RouteResult, StopWish } from '../../engine/planner';
import { fmtClimb, fmtDist, fmtDuration, toLocalInput, type Units } from '../format';
import { PACES, type Settings } from '../state';
import type { SavedWalk } from '../saved';
import { RouteCard } from './RouteCard';
import { StartPicker } from './StartPicker';

export interface FindState {
  status: 'idle' | 'loading' | 'done' | 'error';
  message: string;
  routes: RouteResult[];
  notes: string[];
  /** Some walks are showing and more are still being worked out. */
  more?: boolean;
}

interface Props {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  /** Local datetime-input value; empty means "now". */
  depart: string;
  setDepart: (v: string) => void;
  find: FindState;
  selected: string | null;
  colourOf: (id: string) => string;
  near: () => LatLon | null;
  /** ISO time used for the search on show. */
  searchDepart: string;
  saved: SavedWalk[];
  /** A walk being followed when the app was last closed, if recent. */
  last: RouteResult | null;
  onOpenSaved: (route: RouteResult) => void;
  /** Shown under the saved walks. */
  after?: ComponentChildren;
  onSearch: () => void;
  onEdit: () => void;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}

const STOPS: [StopWish, string][] = [
  ['none', 'Any'],
  ['pub', 'Pub'],
  ['cafe', 'Café'],
  ['either', 'Either'],
];

/** Nine tomorrow morning, as a datetime input has it. */
const tomorrowMorning = (): string => {
  const now = new Date();
  return toLocalInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0));
};

const LIKES: [Like, string][] = [
  ['water', 'By water'],
  ['summit', 'A summit'],
  ['woods', 'Woodland'],
  ['history', 'History'],
];

export function FindPanel({ settings: s, update, depart, setDepart, find, selected, colourOf, near, searchDepart, saved, last, onOpenSaved, after, onSearch, onEdit, onSelect, onOpen }: Props) {
  const units: Units = s.units;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const byTime = s.targetKind === 'time';
  const targetText = byTime ? fmtDuration(s.hours * 60) : fmtDist(s.km * 1000, units, units === 'mi' ? 1 : s.km % 1 ? 1 : 0);

  if (find.status === 'done' || find.status === 'loading') {
    return (
      <div class="panel">
        <div class="summary">
          <div>
            <b>{targetText}</b> from <b>{s.start?.label ?? 'start'}</b>
          </div>
          <button class="btn btn-quiet" onClick={onEdit}>
            Change
          </button>
        </div>
        {find.status === 'loading' ? (
          <div class="loading" role="status">
            <span class="spinner" aria-hidden="true" />
            <div>
              <b>{find.message || 'Working…'}</b>
              <div class="muted small">The first search in a new area downloads its paths, which can take up to a minute.</div>
            </div>
          </div>
        ) : (
          <>
            {find.routes.length === 0 && !find.more && <div class="empty">No walks found. Try a different distance, or a start nearer to paths.</div>}
            {find.more && (
              <div class="more" role="status">
                <span class="spinner" aria-hidden="true" />
                <span>{find.message || 'Looking for one-way walks…'}</span>
              </div>
            )}
            <ul class="cards">
              {find.routes.map((r) => (
                <RouteCard
                  key={r.id}
                  route={r}
                  colour={colourOf(r.id)}
                  units={units}
                  selected={r.id === selected}
                  depart={searchDepart}
                  onSelect={() => onSelect(r.id)}
                  onOpen={() => onOpen(r.id)}
                />
              ))}
            </ul>
            {find.notes.map((n) => (
              <div class="note" key={n}>
                {n}
              </div>
            ))}
          </>
        )}
      </div>
    );
  }

  const canSearch = !!s.start && (s.loops || s.linear);
  return (
    <div class="panel">
      <h2 class="panel-title">Where from?</h2>
      <StartPicker start={s.start} near={near} units={units} onPick={(p) => update({ start: p })} onClear={() => update({ start: null })} />

      <h2 class="panel-title">How far?</h2>
      <div class="segmented" role="group" aria-label="Choose by distance or time">
        <button class={!byTime ? 'on' : ''} onClick={() => update({ targetKind: 'distance' })} aria-pressed={!byTime}>
          Distance
        </button>
        <button class={byTime ? 'on' : ''} onClick={() => update({ targetKind: 'time' })} aria-pressed={byTime}>
          Time
        </button>
      </div>
      <div class="slider-row">
        {byTime ? (
          <input
            type="range"
            min="0.5"
            max="8"
            step="0.25"
            value={s.hours}
            aria-label="Walking time"
            onInput={(e) => update({ hours: parseFloat((e.target as HTMLInputElement).value) })}
          />
        ) : (
          <input
            type="range"
            min="2"
            max="30"
            step="0.5"
            value={s.km}
            aria-label="Walk distance"
            onInput={(e) => update({ km: parseFloat((e.target as HTMLInputElement).value) })}
          />
        )}
        <output class="slider-value">{targetText}</output>
      </div>

      <h2 class="panel-title">What kind of walk?</h2>
      <div class="chips">
        <label class={`chip ${s.loops ? 'on' : ''}`}>
          <input type="checkbox" checked={s.loops} onChange={(e) => update({ loops: (e.target as HTMLInputElement).checked })} />
          Circular
        </label>
        <label class={`chip ${s.linear ? 'on' : ''}`}>
          <input type="checkbox" checked={s.linear} onChange={(e) => update({ linear: (e.target as HTMLInputElement).checked })} />
          One way, bus or train back
        </label>
      </div>

      <h2 class="panel-title">Stop on the way?</h2>
      <div class="segmented" role="group" aria-label="Stop for a drink or a bite on the way">
        {STOPS.map(([id, label]) => (
          <button key={id} class={s.stop === id ? 'on' : ''} onClick={() => update({ stop: id })} aria-pressed={s.stop === id}>
            {label}
          </button>
        ))}
      </div>
      {s.stop !== 'none' && (
        <div class="muted small seg-note">Walks will be planned to pass {s.stop === 'pub' ? 'a pub' : s.stop === 'cafe' ? 'a café' : 'a pub, café or restaurant'} partway round.</div>
      )}

      <h2 class="panel-title">Setting off</h2>
      <div class="segmented" role="group" aria-label="When you would set off">
        <button class={!depart ? 'on' : ''} onClick={() => setDepart('')} aria-pressed={!depart}>
          Now
        </button>
        <button class={depart ? 'on' : ''} onClick={() => !depart && setDepart(tomorrowMorning())} aria-pressed={!!depart}>
          Another time
        </button>
      </div>
      {depart && (
        <input
          type="datetime-local"
          class="input setoff-input"
          aria-label="Date and time you would set off"
          value={depart}
          min={toLocalInput(new Date())}
          onInput={(e) => setDepart((e.target as HTMLInputElement).value)}
        />
      )}
      <div class="muted small seg-note">For the forecast, the daylight, what will be open, and bus and train times. You can change it on each walk.</div>

      <h2 class="panel-title">Anything in particular?</h2>
      <div class="chips">
        {LIKES.map(([id, label]) => {
          const on = s.likes.includes(id);
          return (
            <label key={id} class={`chip ${on ? 'on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => update({ likes: on ? s.likes.filter((l) => l !== id) : [...s.likes, id] })} />
              {label}
            </label>
          );
        })}
        <label class={`chip ${s.dog ? 'on' : ''}`}>
          <input type="checkbox" checked={s.dog} onChange={(e) => update({ dog: (e.target as HTMLInputElement).checked })} />
          Dog with me
        </label>
      </div>
      {(s.likes.length > 0 || s.dog) && (
        <div class="muted small seg-note">
          {s.likes.length > 0 ? 'Walks with more of what you picked come first. ' : ''}
          {s.dog ? 'Stops that say no dogs are left out, and ones that welcome them preferred.' : ''}
        </div>
      )}

      <details class="options" open={optionsOpen} onToggle={(e) => setOptionsOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Hills, pace and units</summary>
        <label class="field">
          <span>Hills</span>
          <select class="input" value={s.hills} onChange={(e) => update({ hills: (e.target as HTMLSelectElement).value as HillWish })}>
            <option value="any">Don't mind</option>
            <option value="gentle">Flatter walks</option>
            <option value="hilly">Hillier walks</option>
          </select>
        </label>
        <label class="field">
          <span>Pace</span>
          <select class="input" value={String(s.paceKmh)} onChange={(e) => update({ paceKmh: parseFloat((e.target as HTMLSelectElement).value) })}>
            {PACES.map((p) => (
              <option key={p.kmh} value={String(p.kmh)}>
                {p.label} ({units === 'mi' ? `${(p.kmh / 1.609).toFixed(1)} mph` : `${p.kmh} km/h`})
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Units</span>
          <select class="input" value={units} onChange={(e) => update({ units: (e.target as HTMLSelectElement).value as Units })}>
            <option value="km">Kilometres and metres</option>
            <option value="mi">Miles and feet</option>
          </select>
        </label>
      </details>

      {find.status === 'error' && <div class="warn">{find.message}</div>}
      <button class="btn btn-primary btn-big" disabled={!canSearch} onClick={onSearch}>
        Find walks
      </button>
      {!s.start && <div class="hint center">Choose a starting point first.</div>}

      {(last || saved.length > 0) && (
        <section class="saved">
          {last && (
            <>
              <h2 class="panel-title">Carry on</h2>
              <button class="saved-row" onClick={() => onOpenSaved(last)}>
                <b>{last.title}</b>
                <span class="muted small">
                  {fmtDist(last.length, units)} · the walk you were last following
                </span>
              </button>
            </>
          )}
          {saved.length > 0 && <h2 class="panel-title">Saved walks</h2>}
          {saved.map((w) => (
            <button key={w.key} class="saved-row" onClick={() => onOpenSaved(w.route)}>
              <b>{w.route.title}</b>
              <span class="muted small">
                {fmtDist(w.route.length, units)} · {fmtDuration(w.route.minutes)} · ↑ {fmtClimb(w.route.ascent, units)}
              </span>
            </button>
          ))}
        </section>
      )}
      {after}
    </div>
  );
}
