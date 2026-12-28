import { useEffect, useRef, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import { inBritishIsles } from '../../engine/geo';
import type { StartPoint } from '../../engine/planner';
import { call } from '../api';
import { fmtShort, type Units } from '../format';
import { RideIcon } from './RideIcon';
import { describePoint, noMatch, readPostcode, searchPlaces, type Place } from '../geocode';

interface Props {
  start: (LatLon & { label: string }) | null;
  /** Bias search results towards what the map is showing. */
  near: () => LatLon | null;
  units: Units;
  onPick: (p: LatLon & { label: string }) => void;
  onClear: () => void;
}

export function StartPicker({ start, near, units, onPick, onClear }: Props) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Car parks and stations near the chosen start, when the start itself is somewhere a walk cannot begin (a summit, a lake). */
  const [nearby, setNearby] = useState<StartPoint[]>([]);
  const startLat = start?.lat;
  const startLon = start?.lon;

  useEffect(() => {
    setNearby([]);
    if (startLat == null || startLon == null || !inBritishIsles({ lat: startLat, lon: startLon })) return;
    // Wherever the walker is standing, they got there.
    if (start?.label.startsWith('My location')) return;
    let stale = false;
    call('starts', { near: { lat: startLat, lon: startLon }, remote: true })
      .then((found) => {
        if (!stale) setNearby(found.filter((f) => f.distance > 80));
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [startLat, startLon]);

  useEffect(() => {
    const q = text.trim();
    // (Two characters are enough for a postcode district: "M1", "G4".)
    if (q.length < 3 && !(q.length === 2 && readPostcode(q))) {
      setHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const ctl = (abort.current = new AbortController());
      try {
        const res = await searchPlaces(q, near(), ctl.signal);
        if (!ctl.signal.aborted) {
          setHits(res);
          setOpen(true);
          setError(res.length ? null : noMatch(q));
        }
      } catch (e) {
        if (!ctl.signal.aborted) setError('Place search is unavailable — tap the map to choose a start instead.');
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [text]);

  const locate = () => {
    if (!navigator.geolocation) return setError('This device does not share its location.');
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setBusy(false);
        if (!inBritishIsles(p)) return setError('Best Foot only covers Britain and Ireland for now.');
        onPick({ ...p, label: 'My location' });
        const label = await describePoint(p);
        if (label) onPick({ ...p, label: `My location (${label.replace(/^Near /, 'near ')})` });
      },
      (err) => {
        setBusy(false);
        setError(err.code === err.PERMISSION_DENIED ? 'Location permission was refused.' : 'Could not get your location.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  if (start) {
    return (
      <>
        <div class="start-chosen">
          <span class="dot dot-start" aria-hidden="true" />
          <div class="start-label">
            <span class="muted small">Starting from</span>
            <b>{start.label}</b>
          </div>
          <button class="btn btn-quiet" onClick={onClear}>
            Change
          </button>
        </div>
        {nearby.length > 0 && (
          <div class="start-nearby">
            <span class="muted small">That spot is away from any road. Start from a car park or station nearby instead?</span>
            <div class="start-chips">
              {nearby.map((n) => (
                <button
                  key={`${n.lat},${n.lon}`}
                  class="start-chip"
                  onClick={() => onPick({ lat: n.lat, lon: n.lon, label: n.name === 'Car park' ? `Car park near ${start.label.replace(/^Car park near /, '')}` : n.name })}
                >
                  {n.kind === 'station' ? <RideIcon kind="train" /> : <span aria-hidden="true">🅿</span>} {n.name}
                  <span class="muted">
                    {' '}
                    · {fmtShort(n.distance, units)}
                    {n.free === true ? ' · free' : n.free === false ? ' · pay' : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div class="start-picker">
      <div class="search-row">
        <input
          type="search"
          class="input"
          placeholder="Town, village, car park, postcode…"
          aria-label="Search for a starting place"
          value={text}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onFocus={() => setOpen(true)}
          autocomplete="off"
          enterkeyhint="search"
        />
        <button class="btn btn-icon" onClick={locate} disabled={busy} title="Use my location" aria-label="Use my location">
          {busy ? '…' : '⌖'}
        </button>
      </div>
      {open && hits.length > 0 && (
        <ul class="hits" role="listbox">
          {hits.map((h) => (
            <li key={`${h.lat},${h.lon}`}>
              <button
                class="hit"
                onClick={() => {
                  onPick({ lat: h.lat, lon: h.lon, label: h.name });
                  setText('');
                  setHits([]);
                }}
              >
                <b>{h.name}</b>
                {h.detail && <span class="muted"> {h.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error ? <div class="warn">{error}</div> : <div class="hint">…or tap the map to drop a starting point.</div>}
    </div>
  );
}
