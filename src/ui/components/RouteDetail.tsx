import { useEffect, useMemo, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import { openAt } from '../../engine/hours';
import type { RouteResult } from '../../engine/planner';
import type { TransitInfo } from '../../engine/transit';
import { isRefreshment, type Poi } from '../../engine/types';
import { factsOf, hasMore, knownArticle, readAbout, servesOf, typeOf, type Article } from '../about';
import { call } from '../api';
import type { DoneWalk } from '../done';
import type { KeptMap } from '../offline';
import { daylight } from '../daylight';
import { cumulative, pointAt } from '../follow';
import { fmtClimb, fmtClock, fmtDist, fmtDuration, fmtShort, type Units } from '../format';
import { downloadGpx } from '../gpx';
import { writtenDirections } from '../guide';
import { POI_ICON, POI_LABEL } from '../icons';
import { reverseRoute } from '../reverse';
import { ElevationChart } from './ElevationChart';
import { GradeBadge, KindBar, SHAPE_LABEL, offRoadPct } from './RouteCard';
import { TransitBox } from './TransitBox';
import { DoneBefore } from './Walked';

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
  /** For a saved walk: how much of its map is on the device, or 'busy' while it downloads. */
  kept?: KeptMap | 'busy';
  onKeepMap: (route: RouteResult) => void;
  /** Send the walk to someone as a link. */
  onShare: (route: RouteResult) => void;
  /** The last time this walk was done, if it has been. */
  done?: DoneWalk;
}

/** The walk as a written list of turns, for anyone who would sooner read it than be told. */
function Directions({ route, units, onFocus }: { route: RouteResult; units: Units; onFocus: (p: LatLon, label: string) => void }) {
  const steps = useMemo(() => writtenDirections(route), [route]);
  const cum = useMemo(() => cumulative(route.coords), [route]);
  if (steps.length < 3) return null;
  const turns = steps.filter((s) => !s.passing).length - 2;
  return (
    <section>
      <details class="dirs">
        <summary>
          <h3>Written directions</h3>
          <span class="muted small">
            {turns} turn{turns === 1 ? '' : 's'}
          </span>
        </summary>
        <ol class="dirs-list">
          {steps.map((s, i) => (
            <li key={i} class={s.passing ? 'dirs-pass' : ''}>
              <button class="dirs-step" onClick={() => onFocus(pointAt(route.coords, cum, (s.at * cum[cum.length - 1]) / (route.length || 1)), s.text)} title="Show on the map">
                <span class="dirs-at">{i === 0 ? 'Start' : fmtShort(s.at, units)}</span>
                <span class="dirs-text">
                  {s.text}
                  {i > 0 && !s.passing && s.at - steps[i - 1].at >= 20 && <span class="muted small"> · after {fmtShort(s.at - (steps.slice(0, i).reverse().find((p) => !p.passing)?.at ?? 0), units)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p class="muted small">Turns are worked out from the map: a junction missing from it is missing here. Tap a step to see it on the map.</p>
      </details>
    </section>
  );
}

/** The longer story of a place: the map's own note, any inscription, and the start of its Wikipedia article. */
function PlaceAbout({ place }: { place: Poi }) {
  const [article, setArticle] = useState<Article | null | undefined>(() => knownArticle(place));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (article !== undefined) return;
    let live = true;
    readAbout(place)
      .then((a) => live && setArticle(a))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [place.id]);
  const note = place.info?.description;
  const inscription = place.info?.inscription;
  return (
    <div class="place-about small">
      {note && <p>{note}</p>}
      {inscription && <p class="place-quote">“{inscription}”</p>}
      {article && (
        <p>
          {article.text}{' '}
          <a href={article.url} target="_blank" rel="noopener noreferrer">
            {article.source === 'Wikipedia' ? 'More on Wikipedia' : 'Wikidata'}
          </a>
        </p>
      )}
      {article === undefined && !failed && <p class="muted">Looking it up…</p>}
      {article === undefined && failed && <p class="muted">Couldn’t look this up just now. It needs a connection; try again in a minute.</p>}
      {article === null && !note && !inscription && <p class="muted">Nothing more is recorded about this one.</p>}
    </div>
  );
}

/** One place on or near the walk: tap the name to see it on the map. */
function PlaceRow({ place, where, arrive, best, units, onFocus }: { place: Poi; where: string; arrive: Date; best?: boolean; units: Units; onFocus: (p: LatLon, label: string) => void }) {
  const [more, setMore] = useState(false);
  const name = place.name ?? POI_LABEL[place.kind] ?? 'Place';
  const stop = isRefreshment(place.kind) || place.kind === 'shop';
  const open = stop ? openAt(place.hours, arrive) : null;
  const facts: string[] = [];
  if (place.food !== undefined) facts.push(place.food ? 'food served' : 'no food');
  if (place.dogs !== undefined) facts.push(place.dogs ? 'dogs welcome' : 'no dogs');
  if (place.outdoor) facts.push('outdoor seating');
  const type = stop ? null : typeOf(place);
  const about = stop ? [] : factsOf(place, units);
  const serves = stop ? servesOf(place) : [];
  const phone = place.info?.phone;
  return (
    <li>
      <span class="along-at">{where}</span>
      <span class="along-icon" aria-hidden="true">{POI_ICON[place.kind] ?? '•'}</span>
      <div>
        <button class="along-name" onClick={() => onFocus(place, name)} title="Show on the map">
          {name}
          {place.kind === 'peak' && place.ele ? <span class="muted"> · {Math.round(place.ele)} m</span> : null}
          {place.name && POI_LABEL[place.kind] ? <span class="muted"> · {POI_LABEL[place.kind]!.toLowerCase()}</span> : null}
          {type && place.kind !== 'peak' && place.kind !== 'place' && !name.toLowerCase().includes(type.toLowerCase()) ? (
            <span class="muted"> · {type.toLowerCase()}</span>
          ) : null}
        </button>
        {best && <span class="badge badge-stop">Good place for a break</span>}
        {about.length > 0 && <div class="small muted along-facts">{about.join(' · ')}</div>}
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
            {phone && /^[+\d][\d\s()-]{6,}$/.test(phone) && (
              <>
                <span class="muted"> · </span>
                <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>call</a>
              </>
            )}
          </div>
        )}
        {stop && place.kind !== 'shop' && (
          <div class="small muted along-facts">{serves.length ? serves.join(' · ') : 'What it serves isn’t on the map.'}</div>
        )}
        {(hasMore(place) || place.info?.description) && (
          <>
            <button class="along-more" onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? 'Less' : 'About'}
            </button>
            {more && <PlaceAbout place={place} />}
          </>
        )}
      </div>
    </li>
  );
}

/** How much of a walk is beside water, in woods and so on, as one line. */
export function sceneryLine(route: RouteResult, units: Units, min = 0.06): string[] {
  const sc = route.scenic;
  if (!sc) return [];
  const L = route.length || 1;
  const parts: [number, string][] = [
    [sc.coast, 'on the coast'],
    [sc.water, 'beside water'],
    [sc.wood, 'in woodland'],
    [sc.open, 'in open country or parkland'],
    [sc.high ?? 0, 'on high ground, well above the valley'],
  ];
  const lines = parts.filter(([m]) => m / L >= min && m >= 300).map(([m, label]) => `${fmtDist(m, units, 1)} ${label}`);
  // Say which river or lake, on the first line that is about water.
  const names = (route.waters ?? []).map((w) => (/^river\b/i.test(w.name) ? `the ${w.name}` : w.name));
  const wet = lines.findIndex((l) => l.endsWith('on the coast') || l.endsWith('beside water'));
  if (names.length && wet >= 0) lines[wet] += `: ${names.join(', ')}`;
  return lines;
}

export function RouteDetail({ route, colour, units, paceKmh, depart, backLabel, onBack, onFollow, onShow, onProbe, onFocus, saved, onToggleSave, kept, onKeepMap, onShare, done }: Props) {
  const oneWay = route.shape === 'linear';
  const custom = route.shape === 'custom';
  const customOneWay = custom && Math.hypot(route.start.lat - route.end.lat, route.start.lon - route.end.lon) > 0.002;
  const [rideFirst, setRideFirst] = useState(false);
  // A circuit can be walked either way round; the one suggested is only the app's best guess.
  const circuit = route.shape === 'loop' || route.shape === 'lollipop';
  const [turned, setTurned] = useState(false);
  const [outInfo, setOutInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [customInfo, setCustomInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const shown = useMemo(() => (rideFirst || turned ? reverseRoute(route, paceKmh) : route), [route, rideFirst, turned, paceKmh]);
  const cum = useMemo(() => cumulative(shown.coords), [shown]);
  useEffect(() => onShow(shown), [shown]);
  useEffect(() => {
    setRideFirst(false);
    setTurned(false);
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
        {route.easier && <span class="badge badge-easier">Gentlest</span>}
        {(shown.paid ?? 0) > 150 && <span class="badge badge-hard">Entry fee</span>}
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

      {done && <DoneBefore d={done} />}
      <div class="actions actions-two">
        <button class="btn btn-primary" onClick={() => onFollow(shown)}>
          Start walking
        </button>
        <button class="btn" onClick={() => onToggleSave(turned ? shown : route)} aria-pressed={saved}>
          {saved ? '★ Saved' : '☆ Save'}
        </button>
        <button class="btn" onClick={() => onShare(shown)}>
          Share
        </button>
        <button class="btn" onClick={() => downloadGpx(shown)}>
          GPX
        </button>
        {circuit && (
          <button class="btn btn-turn" onClick={() => setTurned(!turned)} aria-pressed={turned} title="Walk it the other way round">
            ⇄ Reverse
          </button>
        )}
      </div>
      {circuit && (turned || route.direction) && (
        <div class="muted small way-line">
          {turned ? 'Reversed: this is the other way round from the one suggested.' : `Suggested this way round so that ${route.direction}.`}
        </div>
      )}

      {saved && kept !== undefined && (
        <div class="muted small offline-line">
          {kept === 'busy' ? (
            'Downloading the map for use without signal…'
          ) : kept.have >= kept.want ? (
            '✓ Map and route kept on this device: works without signal.'
          ) : (
            <>
              The map for this walk isn’t {kept.have > 0 ? 'all ' : ''}on this device yet.{' '}
              <button class="along-more" onClick={() => onKeepMap(route)}>
                Download it
              </button>
            </>
          )}
        </div>
      )}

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
        {(shown.paid ?? 0) > 30 && (
          <div class="warn">
            {fmtShort(shown.paid!, units)} is on paths open to paying visitors only: expect an entry charge, and check it is open
            before you set off.
          </div>
        )}
      </section>

      {(sceneryLine(shown, units).length > 0 || (shown.scenic?.grim ?? 0) > 300) && (
        <section>
          <h3>Scenery</h3>
          {sceneryLine(shown, units).length > 0 && (
            <ul class="plain">
              {sceneryLine(shown, units).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
          {(shown.scenic?.grim ?? 0) > 300 && (
            <div class="muted small">
              About {fmtShort(shown.scenic!.grim, units)} is by industry, car parks or within earshot of a busy road
              {(shown.scenic!.loud ?? 0) > 150 ? ` (${fmtShort(shown.scenic!.loud, units)} of it right beside one)` : ''} — the route keeps this as short as it can.
            </div>
          )}
        </section>
      )}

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

      <Directions route={shown} units={units} onFocus={onFocus} />

      {notable.length > 0 && (
        <section>
          <h3>Along the way</h3>
          <ul class="along">
            {notable.map((h) => (
              <PlaceRow key={h.id} place={h} where={fmtDist(h.at, units, 1)} arrive={arriveAt(h.at)} best={h.id === shown.refreshment?.id} units={units} onFocus={onFocus} />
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
              <PlaceRow key={p.id} place={p} where={fmtShort(Math.max(10, p.dist), units)} arrive={arriveAt(L)} units={units} onFocus={onFocus} />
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
