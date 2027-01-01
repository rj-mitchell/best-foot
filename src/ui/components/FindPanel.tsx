import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import type { HillWish, Like, RouteResult, StopWish } from '../../engine/planner';
import { fmtClimb, fmtDist, fmtDuration, kinds, toLocalInput, type Units } from '../format';
import type { Surface } from '../../engine/profile';
import { PACES, RUN_DISTANCES, hoursOf, kmOf, runPaces, type Settings } from '../state';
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
  /** The walker's count of listed summits, shown below the walks done. */
  summits?: ComponentChildren;
  /** The hill lists are to hand, so a summit new to the walker can be asked for. */
  canBag?: boolean;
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

const SURFACES: [Surface, string][] = [
  ['any', 'Either'],
  ['trail', 'Trails'],
  ['road', 'Roads'],
];
const SURFACE_NOTE: Record<Surface, string> = {
  any: 'Whatever makes the best run: paths where they are good, quiet streets where they are not.',
  trail: 'Paths and tracks, as little tarmac as possible.',
  road: 'Tarmac and firm paths: pavements, quiet streets, cycleways. Mud and field paths are avoided.',
};

const LIKES: [Like, string][] = [
  ['water', 'By water'],
  ['summit', 'A summit'],
  ['woods', 'Woodland'],
  ['history', 'History'],
];

export function FindPanel({ settings: s, update, depart, setDepart, find, selected, colourOf, near, searchDepart, saved, last, onOpenSaved, after, summits, canBag, onSearch, onEdit, onSelect, onOpen }: Props) {
  const units: Units = s.units;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const byTime = s.targetKind === 'time';
  const run = s.mode === 'run';
  const km = kmOf(s);
  const hours = hoursOf(s);
  const named = run && !byTime ? RUN_DISTANCES.find((d) => d.km === km) : undefined;
  const targetText = byTime ? fmtDuration(hours * 60, run) : fmtDist(km * 1000, units, units === 'mi' ? 1 : km % 1 ? 1 : 0);
  /** One for a walk, one for a run. */
  const word = run ? 'run' : 'walk';
  const paces = runPaces(units);
  // The pace on the list nearest the one chosen (the list changes with the units).
  const nearestPace = paces.reduce((a, b) => (Math.abs(b.kmh - s.runPaceKmh) < Math.abs(a.kmh - s.runPaceKmh) ? b : a));

  if (find.status === 'done' || find.status === 'loading') {
    return (
      <div class="panel">
        <div class="summary">
          <div>
            <b>{named ? named.label : targetText}</b> {run ? 'run ' : ''}from <b>{s.start?.label ?? 'start'}</b>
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
            {find.routes.length === 0 && !find.more && <div class="empty">No {word}s found. Try a different distance, or a start nearer to paths.</div>}
            {find.more && (
              <div class="more" role="status">
                <span class="spinner" aria-hidden="true" />
                <span>{find.message || `Looking for one-way ${word}s…`}</span>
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
      <div class="segmented mode-switch" role="group" aria-label="A walk or a run">
        <button class={!run ? 'on' : ''} onClick={() => update({ mode: 'walk' })} aria-pressed={!run}>
          Walk
        </button>
        <button class={run ? 'on' : ''} onClick={() => update({ mode: 'run' })} aria-pressed={run}>
          Run
        </button>
      </div>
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
            min={run ? '10' : '30'}
            max={run ? '240' : '480'}
            step={run ? '5' : '15'}
            value={Math.round(hours * 60)}
            aria-label={run ? 'Running time' : 'Walking time'}
            onInput={(e) => {
              const h = parseFloat((e.target as HTMLInputElement).value) / 60;
              update(run ? { runHours: h } : { hours: h });
            }}
          />
        ) : (
          <input
            type="range"
            min="2"
            max={run ? '42' : '30'}
            step="0.5"
            value={km}
            aria-label={run ? 'Run distance' : 'Walk distance'}
            onInput={(e) => {
              const v = parseFloat((e.target as HTMLInputElement).value);
              update(run ? { runKm: v } : { km: v });
            }}
          />
        )}
        <output class="slider-value">{targetText}</output>
      </div>
      {run && !byTime && (
        <div class="chips run-distances">
          {RUN_DISTANCES.map((d) => (
            <button key={d.km} class={`chip ${km === d.km ? 'on' : ''}`} onClick={() => update({ runKm: d.km })} aria-pressed={km === d.km}>
              {d.label}
            </button>
          ))}
        </div>
      )}

      {run && (
        <>
          <h2 class="panel-title">Underfoot?</h2>
          <div class="segmented" role="group" aria-label="What to run on">
            {SURFACES.map(([id, label]) => (
              <button key={id} class={s.surface === id ? 'on' : ''} onClick={() => update({ surface: id })} aria-pressed={s.surface === id}>
                {label}
              </button>
            ))}
          </div>
          <div class="muted small seg-note">{SURFACE_NOTE[s.surface]} Steps, stiles and rough ground are avoided either way.</div>
        </>
      )}

      <h2 class="panel-title">What kind of {word}?</h2>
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

      {!run && (
        <>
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
        </>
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
      <div class="muted small seg-note">For the forecast, the daylight, what will be open, and bus and train times. You can change it on each {word}.</div>

      <h2 class="panel-title">Anything in particular?</h2>
      <div class="chips">
        {[...LIKES, ...(canBag ? [['newTop', 'A new summit'] as [Like, string]] : [])].map(([id, label]) => {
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
        <label class={`chip ${s.lit ? 'on' : ''}`}>
          <input type="checkbox" checked={s.lit} onChange={(e) => update({ lit: (e.target as HTMLInputElement).checked })} />
          Lit streets
        </label>
      </div>
      {(s.likes.length > 0 || s.dog || s.lit) && (
        <div class="muted small seg-note">
          {s.likes.length > 0 ? `${run ? 'Runs' : 'Walks'} with more of what you picked come first. ` : ''}
          {canBag && s.likes.includes('newTop') ? 'A new summit is one on a hill list that you have not ticked off: see Summits, below. ' : ''}
          {s.dog ? `Routes with fewer stiles are preferred${run ? '' : ', stops that say no dogs are left out, and ones that welcome them preferred'}. ` : ''}
          {s.lit ? 'For after dark: keeps to streets and paths with lighting where the map records it, and to streets among houses where it does not say.' : ''}
        </div>
      )}

      <details class="options" open={optionsOpen} onToggle={(e) => setOptionsOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Hills, pace and units</summary>
        <label class="field">
          <span>Hills</span>
          <select class="input" value={s.hills} onChange={(e) => update({ hills: (e.target as HTMLSelectElement).value as HillWish })}>
            <option value="any">Don't mind</option>
            <option value="gentle">Flatter {word}s</option>
            <option value="hilly">Hillier {word}s</option>
          </select>
        </label>
        <label class="field">
          <span>Pace</span>
          {run ? (
            <select class="input" value={String(nearestPace.kmh)} onChange={(e) => update({ runPaceKmh: parseFloat((e.target as HTMLSelectElement).value) })}>
              {paces.map((p) => (
                <option key={p.label} value={String(p.kmh)}>
                  {p.label}
                </option>
              ))}
            </select>
          ) : (
            <select class="input" value={String(s.paceKmh)} onChange={(e) => update({ paceKmh: parseFloat((e.target as HTMLSelectElement).value) })}>
              {PACES.map((p) => (
                <option key={p.kmh} value={String(p.kmh)}>
                  {p.label} ({units === 'mi' ? `${(p.kmh / 1.609).toFixed(1)} mph` : `${p.kmh} km/h`})
                </option>
              ))}
            </select>
          )}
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
        Find {word}s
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
                  {fmtDist(last.length, units)} · the {last.mode === 'run' ? 'run' : 'walk'} you were last following
                </span>
              </button>
            </>
          )}
          {saved.length > 0 && <h2 class="panel-title">Saved {kinds(saved.map((w) => w.route.mode))}</h2>}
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
      {summits}
    </div>
  );
}
