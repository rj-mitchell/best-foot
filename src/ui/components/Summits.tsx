import { useMemo, useState } from 'preact/hooks';
import { fastDist, type LatLon } from '../../engine/geo';
import { HILLS, labelOf, type Hill } from '../../engine/hills';
import { fmtHeight, type Units } from '../format';
import { followToggled, isDone, nth, ordinal, tallies, toggled, type Summits as Store } from '../summits';

interface Props {
  summits: Store;
  units: Units;
  /** Where the walker is starting from, if they have said: the nearest hills come first. */
  near: LatLon | null;
  onChange: (next: Store) => void;
  onShow: (hill: Hill) => void;
}

/** How far through each hill list the walker is; one opens to tick its summits off by hand. */
export function SummitLists({ summits, units, near, onChange, onShow }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [find, setFind] = useState('');
  const rows = useMemo(() => tallies(summits), [summits]);
  const list = rows.find((t) => t.list.code === open)?.list;
  const hills = useMemo(() => {
    if (!list) return [];
    const mine = HILLS.filter((h) => h.lists & list.bit);
    const q = find.trim().toLowerCase();
    const shown = q ? mine.filter((h) => h.name.toLowerCase().includes(q)) : mine;
    return near ? shown.map((h) => ({ h, d: fastDist(near.lat, near.lon, h.lat, h.lon) })).sort((a, b) => a.d - b.d).map((x) => x.h) : [...shown].sort((a, b) => b.m - a.m);
  }, [list, find, near?.lat, near?.lon]);
  if (!rows.length) return null;
  const shown = all || find ? hills.slice(0, 400) : hills.slice(0, 30);
  return (
    <section class="saved summits">
      <h2 class="panel-title">Summits</h2>
      <p class="hint">
        Hills people collect by the list. A summit is ticked when you keep a walk that went over it; tick the ones you had done before by hand. It all stays on this
        device.
      </p>
      {rows.map((t) => (
        <div key={t.list.code} class="walked-item">
          <button
            class={`saved-row summit-row ${t.counted ? '' : 'is-off'}`}
            onClick={() => {
              setOpen(open === t.list.code ? null : t.list.code);
              setAll(false);
              setFind('');
            }}
            aria-expanded={open === t.list.code}
          >
            <b>{t.list.plural}</b>
            <span class="muted small">{t.counted ? `${t.done} of ${t.total}` : 'not counted'}</span>
            <span class="summit-bar" aria-hidden="true">
              <span style={{ width: `${(100 * t.done) / t.total}%` }} />
            </span>
          </button>
          {open === t.list.code && (
            <div class="walked-more">
              <p class="small muted">
                A {t.list.name} is {t.list.gloss}.
              </p>
              <label class="small summit-count">
                <input type="checkbox" checked={t.counted} onChange={() => onChange(followToggled(summits, t.list.code))} /> Count these, and offer me ones I have not done
              </label>
              {t.total > 30 && <input class="input" type="search" placeholder={`Find a ${t.list.name}`} value={find} onInput={(e) => setFind((e.target as HTMLInputElement).value)} />}
              <ul class="summit-list">
                {shown.map((h) => {
                  const done = isDone(summits, h.id);
                  return (
                    <li key={h.id}>
                      <label>
                        <input type="checkbox" checked={done} onChange={() => onChange(toggled(summits, h.id, 1))} />
                        <span>{h.name}</span>
                      </label>
                      <span class="muted small">{fmtHeight(h.m, units)}</span>
                      <button class="summit-map small" onClick={() => onShow(h)} title="Show on the map">
                        Map
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!shown.length && <p class="muted small">None of that name.</p>}
              {hills.length > shown.length && (
                <button class="btn btn-quiet" onClick={() => setAll(true)}>
                  {all || find ? `${hills.length - shown.length} more: narrow it down by name` : `Show more of the ${hills.length}`}
                </button>
              )}
              <p class="muted small">{near ? 'Nearest to your start first.' : 'Highest first.'}</p>
            </div>
          )}
        </div>
      ))}
      <p class="muted small">
        Lists from{' '}
        <a href="https://www.hills-database.co.uk/" target="_blank" rel="noopener noreferrer">
          The Database of British and Irish Hills
        </a>{' '}
        (CC BY 4.0).
      </p>
    </section>
  );
}

/** "Skiddaw, your 8th Wainwright": what a finished walk added to the count. */
export function SummitsReached({ tops, summits }: { tops: Hill[]; summits: Store }) {
  if (!tops.length) return null;
  // Counted as they will stand once this walk is kept.
  let after = summits;
  const lines = tops.map((h) => {
    const list = labelOf(h.lists);
    const fresh = !isDone(after, h.id);
    if (fresh) after = toggled(after, h.id);
    return { h, list, fresh, n: list && fresh ? nth(after, list) : 0 };
  });
  return (
    <div class="summits-reached">
      <div class="small muted">Summits on the way</div>
      <ul>
        {lines.map(({ h, list, fresh, n }) => (
          <li key={h.id}>
            <b>{h.name}</b>
            {list && <span>{fresh ? `, your ${ordinal(n)} ${list.name}` : `, a ${list.name} you had done before`}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
