import { useEffect, useRef, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import { inBritishIsles } from '../../engine/geo';
import { describePoint, searchPlaces, type Place } from '../geocode';

interface Props {
  start: (LatLon & { label: string }) | null;
  /** Bias search results towards what the map is showing. */
  near: () => LatLon | null;
  onPick: (p: LatLon & { label: string }) => void;
  onClear: () => void;
}

export function StartPicker({ start, near, onPick, onClear }: Props) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 3) {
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
          setError(res.length ? null : 'No UK places match that.');
        }
      } catch (e) {
        if (!ctl.signal.aborted) setError('Place search is unavailable — tap the map to choose a start instead.');
      }
    }, 280);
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
        if (!inBritishIsles(p)) return setError('Trails only covers Britain and Ireland for now.');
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
