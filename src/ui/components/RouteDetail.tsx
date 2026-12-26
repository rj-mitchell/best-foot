import { useEffect, useMemo, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import { openAt } from '../../engine/hours';
import type { RouteResult } from '../../engine/planner';
import type { TransitInfo } from '../../engine/transit';
import { isRefreshment, type Poi } from '../../engine/types';
import { call } from '../api';
import { daylight } from '../daylight';
import { cumulative, pointAt } from '../follow';
import { fmtClimb, fmtClock, fmtDist, fmtDuration, fmtShort, type Units } from '../format';
import { downloadGpx } from '../gpx';
import { POI_ICON, POI_LABEL } from '../icons';
import { reverseRoute } from '../reverse';
import { ElevationChart } from './ElevationChart';
import { GradeBadge, KindBar, SHAPE_LABEL, offRoadPct } from './RouteCard';
import { TransitBox } from './TransitBox';

interface Props {
  route: RouteResult;
  colour: string;
  units: Units;
  paceKmh: number;
  /** ISO time the walker sets off. */
  depart: string;
  backLabel: string;
  onBack: () => void;
  onFollow: (route: RouteResult) => void;
  /** Tell the map which version of the route (as found, or reversed) is on show. */
  onShow: (route: RouteResult) => void;
  onProbe: (p: LatLon | null) => void;
  /** Show a place from the list on the map. */
  onFocus: (p: LatLon, label: string) => void;
  saved: boolean;
  onToggleSave: (route: RouteResult) => void;
}

/** One place on or near the walk: tap the name to see it on the map. */
function PlaceRow({ place, where, arrive, best, onFocus }: { place: Poi; where: string; arrive: Date; best?: boolean; onFocus: (p: LatLon, label: string) => void }) {
  const name = place.name ?? POI_LABEL[place.kind] ?? 'Place';
  const stop = isRefreshment(place.kind) || place.kind === 'shop';
  const open = stop ? openAt(place.hours, arrive) : null;
  const facts: string[] = [];
  if (place.food !== undefined) facts.push(place.food ? 'food served' : 'no food');
  if (place.dogs !== undefined) facts.push(place.dogs ? 'dogs welcome' : 'no dogs');
  if (place.outdoor) facts.push('outdoor seating');
  return (
    <li>
      <span class="along-at">{where}</span>
      <span class="along-icon" aria-hidden="true">{POI_ICON[place.kind] ?? '•'}</span>
      <div>
        <button class="along-name" onClick={() => onFocus(place, name)} title="Show on the map">
          {name}
          {place.kind === 'peak' && place.ele ? <span class="muted"> · {Math.round(place.ele)} m</span> : null}
          {place.name && POI_LABEL[place.kind] ? <span class="muted"> · {POI_LABEL[place.kind]!.toLowerCase()}</span> : null}
        </button>
        {best && <span class="badge badge-stop">Good place for a break</span>}
        {stop && (
          <div class="small along-facts">
            {open ? (
              <span class={open.open ? 'is-open' : 'is-closed'}>
                {open.open ? 'Open' : 'Closed'} around {fmtClock(arrive)}
                {open.open ? (open.until ? `, until ${open.until === '00:00' ? 'midnight' : open.until}` : ', all day') : open.opens ? `, opens ${open.opens}` : ''}
              </span>
            ) : (
              <span class="muted">{place.hours ? `Hours: ${place.hours}` : 'Opening hours not on the map'}</span>
            )}
            {facts.map((f) => (
              <span class="muted" key={f}> · {f}</span>
            ))}
            {place.web && (
              <>
                <span class="muted"> · </span>
                <a href={place.web} target="_blank" rel="noopener noreferrer">
                  website
                </a>
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function RouteDetail({ route, colour, units, paceKmh, depart, backLabel, onBack, onFollow, onShow, onProbe, onFocus, saved, onToggleSave }: Props) {
  const oneWay = route.shape === 'linear';
  const custom = route.shape === 'custom';
  const customOneWay = custom && Math.hypot(route.start.lat - route.end.lat, route.start.lon - route.end.lon) > 0.002;
  const [rideFirst, setRideFirst] = useState(false);
  const [outInfo, setOutInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [customInfo, setCustomInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const shown = useMemo(() => (rideFirst ? reverseRoute(route, paceKmh) : route), [route, rideFirst, paceKmh]);
  const cum = useMemo(() => cumulative(shown.coords), [shown]);
  useEffect(() => onShow(shown), [shown]);
  useEffect(() => {
    setRideFirst(false);
    setOutInfo(undefined);
    setCustomInfo(undefined);
  }, [route.id]);

  const finish = new Date(Date.parse(depart) + shown.minutes * 60000).toISOString();

  const chooseRideFirst = async (on: boolean) => {
    setRideFirst(on);
    if (on && outInfo === undefined) {
      setLoading(true);
      try {
        setOutInfo(await call('transit', { from: route.start, to: route.end, when: depart }));
      } catch {
        setOutInfo(null);
      }
      setLoading(false);
    }
  };

  const findRideBack = async () => {
    setLoading(true);
    try {
      setCustomInfo(await call('transit', { from: route.end, to: route.start, when: finish }));
    } catch {
      setCustomInfo(null);
    }
    setLoading(false);
  };

  // A saved one-way walk has no timetable stored with it: read today's.
  const needsBack = oneWay && route.transit === undefined;
  useEffect(() => {
    if (needsBack) void findRideBack();
  }, [route.id]);

  const L = shown.length || 1;
  const light = daylight(shown.start, depart, shown.minutes);
  const arriveAt = (m: number) => new Date(Date.parse(depart) + (shown.minutes * 60000 * m) / L);
  const notable = shown.highlights.filter((h) => h.kind !== 'toilets' && h.kind !== 'parking');
  const facilities = shown.highlights.filter((h) => h.kind === 'toilets' || h.kind === 'parking');

  return (
    <div class="detail" style={{ '--route': colour }}>
      <button class="btn btn-quiet back" onClick={onBack}>
        ‹ {backLabel}
      </button>
      <div class="card-top">
        <span class="swatch" aria-hidden="true" />
        <span class={`badge badge-${route.shape}`}>{SHAPE_LABEL[route.shape]}</span>
        <GradeBadge route={shown} />
        {shown.demanding > 200 && <span class="badge badge-hard">Rough ground</span>}
      </div>
      <h2 class="detail-title">{route.title}</h2>

      <div class="stat-row">
        <div class="stat">
          <b>{fmtDist(shown.length, units)}</b>
          <span>distance</span>
        </div>
        <div class="stat">
          <b>{fmtDuration(shown.minutes)}</b>
          <span>walking</span>
        </div>
        <div class="stat">
          <b>{fmtClimb(shown.ascent, units)}</b>
          <span>climb</span>
        </div>
        <div class="stat">
          <b>{offRoadPct(shown)}%</b>
          <span>off-road</span>
        </div>
      </div>

      <div class="actions">
        <button class="btn btn-primary" onClick={() => onFollow(shown)}>
          Start walking
        </button>
        <button class="btn" onClick={() => onToggleSave(route)} aria-pressed={saved}>
          {saved ? '★ Saved' : '☆ Save'}
        </button>
        <button class="btn" onClick={() => downloadGpx(shown)}>
          GPX
        </button>
      </div>

      {light?.afterDark && (
        <div class="warn">
          Setting off at {fmtClock(depart)} you would finish about {fmtClock(finish)} — after sunset ({fmtClock(light.sunset)}). Start
          earlier, pick a shorter walk, or take a torch.
        </div>
      )}
      {light?.tight && (
        <div class="note">
          Sunset is at {fmtClock(light.sunset)} and you would finish about {fmtClock(finish)}: not much daylight to spare.
        </div>
      )}

      {oneWay && (
        <section>
          <h3>Getting {rideFirst ? 'there' : 'back'}</h3>
          <div class="segmented" role="group" aria-label="Order of walk and ride">
            <button class={!rideFirst ? 'on' : ''} onClick={() => chooseRideFirst(false)} aria-pressed={!rideFirst}>
              Walk first
            </button>
            <button class={rideFirst ? 'on' : ''} onClick={() => chooseRideFirst(true)} aria-pressed={rideFirst}>
              Ride first
            </button>
          </div>
          <div class="muted small seg-note">
            {rideFirst ? 'Take the ride out, then walk back to where you started.' : 'Walk out, then take the ride back to where you started.'}
          </div>
          {rideFirst ? (
            <TransitBox info={outInfo} loading={loading} readyAt={depart} direction="out" />
          ) : (
            <TransitBox info={needsBack ? customInfo : route.transit} loading={needsBack && loading} readyAt={finish} direction="back" />
          )}
        </section>
      )}

      {customOneWay && (
        <section>
          <h3>Getting back</h3>
          {customInfo === undefined && !loading ? (
            <button class="btn" onClick={findRideBack}>
              Find a bus or train back to the start
            </button>
          ) : (
            <TransitBox info={customInfo} loading={loading} readyAt={finish} direction="back" />
          )}
        </section>
      )}

      {shown.profile && (
        <section>
          <h3>Climb</h3>
          <ElevationChart
            profile={shown.profile}
            units={units}
            colour={colour}
            onProbe={(d) => onProbe(d == null ? null : pointAt(shown.coords, cum, d))}
          />
          <div class="muted small">
            {fmtClimb(shown.ascent, units)} up, {fmtClimb(shown.descent, units)} down. Setting off at {fmtClock(depart)} you would
            finish about {fmtClock(finish)}, not counting stops{light && !light.afterDark ? ` (sunset ${fmtClock(light.sunset)})` : ''}.
          </div>
        </section>
      )}

      <section>
        <h3>Underfoot</h3>
        <KindBar route={shown} />
        <ul class="legend">
          {shown.byKind.path > 0 && <li><span class="key k-path" /> Paths {fmtDist(shown.byKind.path, units)}</li>}
          {shown.byKind.track > 0 && <li><span class="key k-track" /> Tracks {fmtDist(shown.byKind.track, units)}</li>}
          {shown.byKind.lane > 0 && <li><span class="key k-lane" /> Quiet lanes and streets {fmtDist(shown.byKind.lane, units)}</li>}
          {shown.byKind.road > 0 && <li><span class="key k-road" /> Busier roads {fmtDist(shown.byKind.road, units)}</li>}
        </ul>
        {shown.repeated / L > 0.08 && (
          <div class="muted small">{fmtDist(shown.repeated, units)} is walked twice (out and back along the same path).</div>
        )}
        {shown.unverified > 150 && (
          <div class="warn">
            {fmtShort(shown.unverified, units)} is on tracks with no public right of way recorded on the map. They may be private —
            check on the ground.
          </div>
        )}
        {shown.demanding > 200 && (
          <div class="warn">{fmtShort(shown.demanding, units)} is mapped as steep or scrambly mountain ground.</div>
        )}
      </section>

      {shown.trails.length > 0 && (
        <section>
          <h3>Waymarked trails followed</h3>
          <ul class="plain">
            {shown.trails.map((t) => (
              <li key={t.name}>
                {t.name} <span class="muted">· {fmtDist(t.length, units)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {notable.length > 0 && (
        <section>
          <h3>Along the way</h3>
          <ul class="along">
            {notable.map((h) => (
              <PlaceRow key={h.id} place={h} where={fmtDist(h.at, units, 1)} arrive={arriveAt(h.at)} best={h.id === shown.refreshment?.id} onFocus={onFocus} />
            ))}
          </ul>
          {facilities.length > 0 && (
            <div class="muted small">
              {facilities.some((f) => f.kind === 'parking') ? 'Car park' : ''}
              {facilities.some((f) => f.kind === 'parking') && facilities.some((f) => f.kind === 'toilets') ? ' and ' : ''}
              {facilities.some((f) => f.kind === 'toilets') ? 'public toilets' : ''} on the route.
            </div>
          )}
        </section>
      )}

      {shown.atFinish && shown.atFinish.length > 0 && (
        <section>
          <h3>At the finish</h3>
          <ul class="along">
            {shown.atFinish.map((p) => (
              <PlaceRow key={p.id} place={p} where={fmtShort(Math.max(10, p.dist), units)} arrive={arriveAt(L)} onFocus={onFocus} />
            ))}
          </ul>
        </section>
      )}

      <div class="fineprint">
        Route drawn from OpenStreetMap data, which can be wrong or out of date. Follow signs and local closures, and carry a proper
        map in the hills.
      </div>
    </div>
  );
}
