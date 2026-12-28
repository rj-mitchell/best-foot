import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import type { RouteResult } from '../../engine/planner';
import { addFix, newTrack, resumeTrack, storeTrack, type Track } from '../done';
import { cumulative, locate, type Progress } from '../follow';
import { fmtDist, fmtDuration, fmtPace, fmtShort, type Units } from '../format';
import { buzz, Guide, hazardNear, nextTurn, OFF, speak } from '../guide';

interface Props {
  route: RouteResult;
  units: Units;
  /** Speak the turns and warnings aloud. */
  voice: boolean;
  onVoice: (on: boolean) => void;
  onPosition: (p: LatLon | null, follow: boolean) => void;
  /** Called with what was recorded of the walk. */
  onStop: (track: Track) => void;
}

/** Time on the move as a stopwatch shows it: "17:20", "1:02:05". */
const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
};

const arrow = (angle: number, back?: boolean) => (back ? '↶' : angle <= -120 ? '↲' : angle <= -55 ? '←' : angle < 0 ? '↖' : angle >= 120 ? '↳' : angle >= 55 ? '→' : '↗');

/** Live progress along the chosen route, from the device's GPS, with the next turn and a record of the way walked. */
export function FollowBar({ route, units, voice, onVoice, onPosition, onStop }: Props) {
  const cum = useMemo(() => cumulative(route.coords), [route]);
  const run = route.mode === 'run';
  // The walk's length and its turns are measured along the paths; progress is measured along the
  // drawn line, which comes out a fraction of a per cent different. One is scaled to the other,
  // or by the end of a long walk the turns would be called tens of metres out.
  const scale = route.length / (cum[cum.length - 1] || route.length || 1);
  const [prog, setProg] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [centre, setCentre] = useState(true);
  const [pocket, setPocket] = useState(false);
  const [walked, setWalked] = useState(0);
  const last = useRef<Progress | null>(null);
  const centreRef = useRef(true);
  centreRef.current = centre;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const track = useRef<Track>(newTrack(route, Date.now()));

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('This device does not share its location.');
      return;
    }
    const guide = new Guide(route.turns, route.length, units, run, route.hazards);
    // Pick up a walk that was being recorded when the app was closed.
    track.current = resumeTrack(route, Date.now()) ?? newTrack(route, Date.now());
    setWalked(track.current.walked);
    let kept = 0;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const accuracy = pos.coords.accuracy ?? 20;
        const found = locate(route.coords, cum, p, last.current);
        // Only trust progress while reasonably close to the route.
        if (found.off < 150) last.current = found;
        const pr = { ...found, along: found.along * scale };
        setProg(pr);
        setError(null);
        onPosition(p, centreRef.current);
        if (addFix(track.current, p.lat, p.lon, accuracy, Date.now())) {
          setWalked(track.current.walked);
          if (++kept % 8 === 0) storeTrack(track.current);
        }
        const said = guide.update(pr, accuracy, Date.now() / 1000);
        if (said) {
          if (said.alert) buzz([220, 120, 220]);
          if (voiceRef.current) speak(said.text);
        }
      },
      (err) => setError(err.code === err.PERMISSION_DENIED ? 'Location permission was refused.' : 'Waiting for a GPS fix…'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
    // Keep the screen on while walking, where the browser allows it. (The lock is dropped when
    // the app is hidden, so it is asked for again each time it comes back.)
    let lock: { release: () => Promise<void> } | null = null;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const hold = () => {
      if (document.visibilityState === 'visible') wl?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => {
      navigator.geolocation.clearWatch(id);
      document.removeEventListener('visibilitychange', hold);
      void lock?.release().catch(() => undefined);
      storeTrack(track.current);
      onPosition(null, false);
    };
  }, [route]);

  const total = route.length;
  const left = prog ? Math.max(0, total - prog.along) : total;
  const minsLeft = route.minutes * (left / (total || 1));
  const off = prog && prog.off > OFF ? prog.off : 0;
  const done = prog && left < 40 && prog.off < 60;
  const next = prog && !off && !done ? nextTurn(route.turns, prog.along, run) : null;
  // For a run: how far has been covered, in how long, and so at what pace.
  const took = (track.current.latest - track.current.started) / 1000;
  const paceLine = run && walked > 200 && took > 30 ? `${fmtDist(walked, units, 2)} in ${clock(took)} · ${fmtPace(took / (walked / 1000), units)}` : '';
  const headline = error
    ? error
    : !prog
      ? 'Finding your position…'
      : done
        ? `You've arrived. Well ${run ? 'run' : 'walked'}!`
        : off
          ? `Off the route by ${fmtShort(off, units)}`
          : `${fmtDist(left, units)} to go · about ${fmtDuration(minsLeft, run)}`;
  const danger = prog && !off && !done ? hazardNear(route.hazards, prog.along, units) : null;
  const turnLine = next ? `${next.dist < 20 ? 'Now' : `In ${fmtShort(next.dist, units)}`}: ${next.phrase.charAt(0).toLowerCase()}${next.phrase.slice(1)}` : '';

  // Pocket mode: the screen stays on but goes dark and ignores touches until it is held.
  const holdTimer = useRef<number | undefined>(undefined);
  const startHold = () => {
    holdTimer.current = window.setTimeout(() => setPocket(false), 900);
  };
  const endHold = () => window.clearTimeout(holdTimer.current);

  return (
    <>
      <div class={`follow ${off ? 'follow-off' : ''}`} role="status">
        <div class="follow-main">
          <b>{headline}</b>
          {next ? (
            <div class="follow-turn">
              <span aria-hidden="true">{arrow(next.turn.angle, next.turn.back)}</span> {turnLine}
              {next.then ? `, ${next.then}` : ''}
            </div>
          ) : (
            <div class="follow-sub">{paceLine || route.title}</div>
          )}
          {next && paceLine && <div class="follow-sub">{paceLine}</div>}
          {danger && <div class="follow-danger">{danger}</div>}
          <div class="follow-track" aria-hidden="true">
            <span style={{ width: `${Math.round(((total - left) / (total || 1)) * 100)}%` }} />
          </div>
        </div>
        <div class="follow-buttons">
          <button
            class="btn btn-quiet"
            onClick={() => {
              onVoice(!voice);
              // Speaking here, on a tap, is also what lets the phone speak later on its own.
              if (!voice) speak('Voice guidance on.');
              else window.speechSynthesis?.cancel();
            }}
            aria-pressed={voice}
            title="Speak the turns aloud"
          >
            {voice ? '🔊 Voice' : '🔇 Voice'}
          </button>
          <button class="btn btn-quiet" onClick={() => setCentre(!centre)} aria-pressed={centre} title="Keep the map centred on me">
            {centre ? 'Centred' : 'Centre'}
          </button>
          <button class="btn btn-quiet" onClick={() => setPocket(true)} title="Darken the screen and ignore touches, for a pocket">
            Pocket
          </button>
          <button class="btn" onClick={() => onStop(track.current)}>
            {done ? 'Finish' : 'Stop'}
          </button>
        </div>
      </div>
      {pocket && (
        <div class="pocket" onPointerDown={startHold} onPointerUp={endHold} onPointerCancel={endHold} onPointerLeave={endHold} role="button" aria-label="Screen locked. Hold to unlock.">
          <div class="pocket-in">
            <b>{headline}</b>
            {turnLine && <div>{turnLine}</div>}
            <div class="pocket-walked">{paceLine || `${fmtDist(walked, units)} ${run ? 'run' : 'walked'}`}</div>
            <div class="pocket-hint">Hold anywhere to unlock</div>
          </div>
        </div>
      )}
    </>
  );
}
