import { cautionsOf, reportLink } from '../cautions';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { inScotland, type LatLon } from '../../engine/geo';
import { openAt, weekOf } from '../../engine/hours';
import type { RouteResult } from '../../engine/planner';
import type { TransitInfo } from '../../engine/transit';
import type { PrintJob } from './PrintView';
import { isRefreshment, type Poi } from '../../engine/types';
import { factsOf, hasMore, knownArticle, readAbout, readAboutInTurn, saysNothing, servesOf, typeOf, type Article, type Photo } from '../about';
import { siteHours } from '../sitehours';
import { leadOrder, readStoryInTurn } from '../story';
import { STARS_MEAN, prizeOf, starsOf } from '../../engine/pub-past';
import { hillFor, labelOf, listOf, topOf } from '../../engine/hills';
import { Pictures } from './Pictures';
import { PlacePhoto } from './PlacePhoto';
import { WalkStory } from './WalkStory';
import { call } from '../api';
import type { DoneWalk } from '../done';
import type { KeptMap } from '../offline';
import { daylight } from '../daylight';
import { cumulative, pointAt } from '../follow';
import { ukDayOf } from '../../engine/transit';
import { rideAdvice } from '../../engine/why';
import { fmtClimb, fmtClock, fmtDist, fmtDuration, fmtPace, fmtShort, fmtWhen, toLocalInput, type Units } from '../format';
import { downloadGpx, downloadTcx } from '../gpx';
import { writtenDirections } from '../guide';
import { POI_ICON, POI_LABEL } from '../icons';
import { reverseRoute } from '../reverse';
import { ElevationChart } from './ElevationChart';
import { GradeBadge, KindBar, SHAPE_LABEL, offRoadPct } from './RouteCard';
import { TransitBox } from './TransitBox';
import { DoneBefore } from './Walked';
import { Tides } from './Tides';
import { Weather } from './Weather';
import { RideIcon } from './RideIcon';

interface Props {
  route: RouteResult;
  colour: string;
  units: Units;
  paceKmh: number;
  /** ISO time the walker sets off. */
  depart: string;
  /** Open the safety notice. */
  onSafety: () => void;
  /** Show the route as a sheet to print. */
  onPrint: (job: PrintJob) => void;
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
  const steps = useMemo(() => writtenDirections(route, units), [route, units]);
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

/**
 * A picture for the top of the walk's page: of what the walk is for (the downs it crosses, the
 * tarn it goes round, the crag it is named after) where that has one, which is the same picture
 * its story would show further down; failing that, of a place on it. A village it passes
 * through comes last.
 */
function LeadPhoto({ route, onPhoto }: { route: RouteResult; onPhoto?: (src: string | null) => void }) {
  const [shown, setShown] = useState<{ photo: Photo; name: string } | null>(null);
  useEffect(() => {
    let live = true;
    setShown(null);
    onPhoto?.(null);
    const title = route.title.toLowerCase();
    const places = route.highlights
      .filter((h) => h.name && !isRefreshment(h.kind) && (h.info?.wikipedia || h.info?.wikidata || hasMore(h)))
      .map((h, i) => ({ h, rank: (title.includes(h.name!.toLowerCase()) ? 0 : 10) + (h.info?.wikipedia ? 0 : 5) + (h.kind === 'place' && h.place !== 'locality' ? 20 : 0) + i / 100 }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 3);
    void (async () => {
      for (const s of leadOrder(route).slice(0, 4)) {
        try {
          const story = await readStoryInTurn(s);
          if (!live) return;
          if (story?.image) {
            onPhoto?.(story.image.src);
            return setShown({ photo: story.image, name: s.name });
          }
        } catch {
          // Could not be looked up: the next may be one that can.
        }
      }
      for (const { h } of places) {
        try {
          const a = await readAbout(h);
          if (!live) return;
          if (a?.image) {
            onPhoto?.(a.image.src);
            return setShown({ photo: a.image, name: h.name! });
          }
        } catch {
          // Could not be looked up: the next place may be one that can.
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [route.id]);
  return shown ? <PlacePhoto photo={shown.photo} name={shown.name} lead /> : null;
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
      {article?.image && <PlacePhoto photo={article.image} name={place.name ?? ''} />}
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
  // "About" is offered only where there is something to read: the map's own note or inscription, an
  // article the map links to, or one found by looking (which is done quietly, before offering).
  const written = !!((place.info?.description && !saysNothing(place.info.description)) || place.info?.inscription);
  const [found, setFound] = useState<Article | null | undefined>(() => knownArticle(place));
  useEffect(() => {
    setFound(knownArticle(place));
    if (written || knownArticle(place) !== undefined || !hasMore(place)) return;
    let live = true;
    readAboutInTurn(place)
      .then((a) => live && setFound(a))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [place.id]);
  const offerAbout = written || !!found || (found === undefined && !!place.info?.wikipedia);
  const name = place.name ?? POI_LABEL[place.kind] ?? 'Place';
  const stop = isRefreshment(place.kind) || place.kind === 'shop';
  // Where the map has no hours, the place's own website may: it is asked quietly.
  const [fromSite, setFromSite] = useState<string | null>(null);
  useEffect(() => {
    setFromSite(null);
    if (!stop || place.hours || !place.web) return;
    let live = true;
    void siteHours(place.web).then((h) => live && setFromSite(h));
    return () => {
      live = false;
    };
  }, [place.id]);
  const hours = place.hours ?? fromSite ?? undefined;
  const open = stop ? openAt(hours, arrive) : null;
  const week = stop && open ? weekOf(hours, arrive) : null;
  const [allHours, setAllHours] = useState(false);
  // Where the place is on OpenStreetMap, for anyone who knows its hours and would add them.
  const osm = /^[nwr]\d+$/.test(place.id) ? `https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[place.id[0] as 'n' | 'w' | 'r']}/${place.id.slice(1)}` : null;
  const facts: string[] = [];
  if (place.food !== undefined) facts.push(place.food ? 'food served' : 'no food');
  if (place.dogs !== undefined) facts.push(place.dogs ? 'dogs welcome' : 'no dogs');
  if (place.outdoor) facts.push('outdoor seating');
  const type = stop ? null : typeOf(place);
  // What a hill is known for among those who climb them comes first.
  const onList = stop ? null : labelOf(hillFor(place)?.lists ?? 0);
  const known = stop ? null : (topOf(place) ?? (onList ? `a ${onList.name}: ${onList.gloss}` : listOf(place) ? `a ${listOf(place)}` : null));
  const about = stop ? [] : [...(known ? [known] : []), ...factsOf(place, units)];
  const serves = stop ? servesOf(place) : [];
  const stars = starsOf(place);
  const prize = prizeOf(place);
  // Of a pub: that the building is listed, and how old it is.
  const past = stop && place.kind !== 'shop' ? factsOf(place, units).filter((f) => / listed$|^dates from /.test(f)) : [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const phone = place.info?.phone;
  return (
    <li>
      <span class="along-at">{where}</span>
      <span class="along-icon" aria-hidden="true">{place.kind === 'station' ? <RideIcon kind="train" /> : (POI_ICON[place.kind] ?? '•')}</span>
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
              <span class="muted">
                {hours ? `Hours: ${hours}` : 'Opening hours not on the map'}
                {!hours && osm && (
                  <>
                    {' ('}
                    <a href={osm} target="_blank" rel="noopener noreferrer" title="Add this place's hours to OpenStreetMap, and they will show here for everyone">
                      add them
                    </a>
                    )
                  </>
                )}
              </span>
            )}
            {open && !place.hours && <span class="muted"> (its website says)</span>}
            {week && (
              <>
                <span class="muted"> · </span>
                <button class="along-hours" onClick={() => setAllHours(!allHours)} aria-expanded={allHours}>
                  {allHours ? 'hide hours' : 'all hours'}
                </button>
              </>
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
        {week && allHours && (
          <div class="small muted along-week">
            {week.lines.map((l) => (
              <div key={l.days}>
                <span>{l.days}</span> {l.times}
              </div>
            ))}
            <div class="along-week-note">
              {!place.hours ? 'As its own website gives them.' : week.seasonal ? 'This month’s hours, as OpenStreetMap has them.' : 'As OpenStreetMap has them.'} Worth a call if it matters.
            </div>
          </div>
        )}
        {stars > 0 && (
          <div class="small along-facts along-stars">
            <span aria-hidden="true">{'★'.repeat(stars)}</span> A historic pub interior of {STARS_MEAN[stars]}: {['', 'one star', 'two stars', 'three stars'][stars]} on{' '}
            <a href={`https://camra.org.uk/pubs/${place.info!.camra_id}`} target="_blank" rel="noopener noreferrer">
              CAMRA's heritage list
            </a>
            .
          </div>
        )}
        {prize && (
          <div class="small along-facts along-stars">
            <span aria-hidden="true">🏆</span> CAMRA's National Pub of the Year {prize}.
          </div>
        )}
        {past.length > 0 && <div class="small muted along-facts">{cap(past.join(' · '))}</div>}
        {stop && place.kind !== 'shop' && (
          <div class="small muted along-facts">
            {serves.length ? serves.join(' · ') : 'What it serves isn’t on the map.'}
            {place.name && (!place.hours || !serves.length) && (
              <>
                {' '}
                <a href={`https://www.google.com/maps/search/${encodeURIComponent(place.name)}/@${place.lat.toFixed(5)},${place.lon.toFixed(5)},17z`} target="_blank" rel="noopener noreferrer">
                  Look it up on Google Maps
                </a>
              </>
            )}
          </div>
        )}
        {offerAbout && (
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

/**
 * When the walk would be done: now (or the time searched for), tomorrow morning, the weekend, or
 * any time. The forecast, the daylight, what will be open and the ride home all follow from it.
 */
function SetOff({ usual, chosen, onChange }: { usual: string; chosen: string | null; onChange: (iso: string | null) => void }) {
  const [picking, setPicking] = useState(false);
  const now = new Date();
  const morning = (daysOn: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysOn, 9, 0);
  const presets: { label: string; at: Date }[] = [{ label: 'Tomorrow 09:00', at: morning(1) }];
  // The coming Saturday and Sunday, where tomorrow is not already one of them.
  for (const dow of [6, 0]) {
    const on = (dow - now.getDay() + 7) % 7;
    if (on > 1) presets.push({ label: `${dow === 6 ? 'Sat' : 'Sun'} 09:00`, at: morning(on) });
  }
  presets.sort((a, b) => a.at.getTime() - b.at.getTime());
  const same = (a: string | null, b: Date) => a !== null && Math.abs(Date.parse(a) - b.getTime()) < 60000;
  const preset = presets.some((p) => same(chosen, p.at));
  return (
    <div class="setoff">
      <div class="setoff-head">
        <span class="muted small">Setting off</span> <b>{fmtWhen(chosen ?? usual, now)}</b>
      </div>
      <div class="setoff-row" role="group" aria-label="When you would set off">
        <button class={`pill ${chosen === null ? 'on' : ''}`} onClick={() => (setPicking(false), onChange(null))} aria-pressed={chosen === null}>
          {fmtWhen(usual, now)}
        </button>
        {presets.map((p) => (
          <button key={p.label} class={`pill ${same(chosen, p.at) ? 'on' : ''}`} onClick={() => (setPicking(false), onChange(p.at.toISOString()))} aria-pressed={same(chosen, p.at)}>
            {p.label}
          </button>
        ))}
        <button class={`pill ${picking || (chosen !== null && !preset) ? 'on' : ''}`} onClick={() => setPicking(!picking)} aria-expanded={picking}>
          Other…
        </button>
      </div>
      {picking && (
        <input
          type="datetime-local"
          class="input setoff-input"
          aria-label="Date and time you would set off"
          value={toLocalInput(new Date(chosen ?? usual))}
          min={toLocalInput(now)}
          onInput={(e) => {
            const t = new Date((e.target as HTMLInputElement).value);
            if (!isNaN(t.getTime())) onChange(t.toISOString());
          }}
        />
      )}
    </div>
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

export function RouteDetail({ route, colour, units, paceKmh, depart: usual, backLabel, onBack, onFollow, onShow, onProbe, onFocus, saved, onToggleSave, kept, onKeepMap, onShare, done, onSafety, onPrint }: Props) {
  const oneWay = route.shape === 'linear';
  const custom = route.shape === 'custom';
  const customOneWay = custom && Math.hypot(route.start.lat - route.end.lat, route.start.lon - route.end.lon) > 0.002;
  const [rideFirst, setRideFirst] = useState(false);
  // A circuit can be walked either way round; the one suggested is only the app's best guess.
  const run = route.mode === 'run';
  const circuit = route.shape === 'loop' || route.shape === 'lollipop';
  const [turned, setTurned] = useState(false);
  /** The photograph at the top of the page, so that the story below does not show it again. */
  const [leadSrc, setLeadSrc] = useState<string | null>(null);
  // When the walker means to go, if not at the time the walk was found for.
  // A one-way walk found by tomorrow morning's timetable starts out planned for then.
  const planned = route.planFor && Date.parse(route.planFor) > Date.now() ? route.planFor : null;
  const [when, setWhen] = useState<string | null>(planned);
  const depart = when ?? usual;
  const [outInfo, setOutInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [customInfo, setCustomInfo] = useState<TransitInfo | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const shown = useMemo(() => (rideFirst || turned ? reverseRoute(route, paceKmh) : route), [route, rideFirst, turned, paceKmh]);
  const cum = useMemo(() => cumulative(shown.coords), [shown]);
  useEffect(() => onShow(shown), [shown]);
  useEffect(() => {
    setRideFirst(false);
    setTurned(false);
    setWhen(planned);
    setOutInfo(undefined);
    setCustomInfo(undefined);
  }, [route.id]);

  const finish = new Date(Date.parse(depart) + shown.minutes * 60000).toISOString();

  const chooseRideFirst = async (on: boolean, afresh = false) => {
    setRideFirst(on);
    if (on && (afresh || outInfo === undefined)) {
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

  // The timetable found with the walk is for the day it was searched for. A saved one-way walk has
  // none stored with it, and another day has another timetable: read the one for the day in hand.
  const day = ukDayOf(new Date(finish));
  const needsBack = oneWay && (!route.transit || route.transit.day !== day);
  // The ride as the page shows it, for the printed sheet.
  const rideToPrint: PrintJob['ride'] = oneWay
    ? rideFirst
      ? { info: outInfo, readyAt: depart, direction: 'out' }
      : { info: needsBack ? customInfo : route.transit, readyAt: finish, direction: 'back' }
    : customOneWay && customInfo !== undefined
      ? { info: customInfo, readyAt: finish, direction: 'back' }
      : undefined;
  // Which end to take the ride at, going by the timetable for the day and when the walk would end.
  const advice = useMemo(
    () => (oneWay && !(needsBack && loading) ? rideAdvice(route, needsBack ? customInfo : route.transit, new Date(Date.parse(depart) + route.minutes * 60000).toISOString(), fmtClock) : null),
    [route, oneWay, needsBack, loading, customInfo, depart],
  );
  useEffect(() => {
    setCustomInfo(undefined);
    if (needsBack) void findRideBack();
  }, [route.id, day]);
  // Riding out first, the ride out is on the new day too. (Not when it is the walk that has changed.)
  const dayOf = useRef(route.id);
  useEffect(() => {
    if (dayOf.current === route.id && rideFirst) void chooseRideFirst(true, true);
    dayOf.current = route.id;
  }, [route.id, day]);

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
          <b>{fmtDuration(shown.minutes, run)}</b>
          <span>{run ? 'running' : 'walking'}</span>
        </div>
        <div class="stat">
          <b>{fmtClimb(shown.ascent, units)}</b>
          <span>climb</span>
        </div>
        {run ? (
          <div class="stat" title="Your pace on the flat, slowed for the climbing">
            <b>{fmtPace((shown.minutes * 60) / (L / 1000), units).replace(/ \/.*/, '')}</b>
            <span>min/{units === 'mi' ? 'mile' : 'km'}</span>
          </div>
        ) : (
          <div class="stat">
            <b>{offRoadPct(shown)}%</b>
            <span>off-road</span>
          </div>
        )}
      </div>

      {cautionsOf(shown, new Date(depart), units).map((c) => (
        <div key={c.key} class="warn caution">
          <b>
            <span aria-hidden="true">{c.icon}</span> {c.short}.
          </b>{' '}
          {c.text}
          {c.link && (
            <>
              {' '}
              <a href={c.link.href} target="_blank" rel="noopener noreferrer">
                {c.link.label}
              </a>
            </>
          )}
        </div>
      ))}

      {route.why && (
        <div class="why">
          <h3>Why this {run ? 'run' : 'walk'}?</h3>
          <p>{route.why}</p>
        </div>
      )}
      {circuit && (
        <div class="why">
          <h3>Why this way round?</h3>
          <p>
            {turned
              ? `You have reversed it. ${route.direction ? `It was suggested the other way so that ${route.direction}.` : 'It is the same ground either way, with nothing to tell the two apart.'}`
              : route.direction
                ? `So that ${route.direction}.`
                : 'It is the same ground either way, with nothing to tell the two apart: Reverse turns it about.'}
          </p>
        </div>
      )}
      {advice && (
        <div class="why">
          <h3>Ride first or {run ? 'run' : 'walk'} first?</h3>
          <p>{advice.text}</p>
          {advice.rideFirst !== rideFirst && (
            <button class="pill" onClick={() => chooseRideFirst(advice.rideFirst)}>
              {advice.rideFirst ? 'Show it ride first' : `Show it ${run ? 'run' : 'walk'} first`}
            </button>
          )}
        </div>
      )}

      {done && <DoneBefore d={done} />}
      <div class="actions actions-two">
        <button class="btn btn-primary" onClick={() => onFollow(shown)}>
          Start {run ? 'running' : 'walking'}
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
        <button class="btn" onClick={() => onPrint({ route: shown, depart, finish, ride: rideToPrint })}>
          Print
        </button>
        {circuit && (
          <button class="btn btn-turn" onClick={() => setTurned(!turned)} aria-pressed={turned} title={run ? 'Run it the other way round' : 'Walk it the other way round'}>
            ⇄ Reverse
          </button>
        )}
      </div>

      <div class="muted small watch-line">
        For a watch: the GPX file carries every turn as a waypoint, and{' '}
        <button class="linkish" onClick={() => downloadTcx(shown)}>
          this TCX course
        </button>{' '}
        carries them as course points, which Garmin, Coros and Wahoo read as turn prompts.
      </div>

      {saved && kept !== undefined && (
        <div class="muted small offline-line">
          {kept === 'busy' ? (
            'Downloading the map for use without signal…'
          ) : kept.have >= kept.want ? (
            '✓ Map and route kept on this device: works without signal.'
          ) : (
            <>
              The map for this {run ? 'run' : 'walk'} isn’t {kept.have > 0 ? 'all ' : ''}on this device yet.{' '}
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
          earlier, pick a shorter {run ? 'run' : 'walk'}, or take a torch.
        </div>
      )}
      {light?.tight && (
        <div class="note">
          Sunset is at {fmtClock(light.sunset)} and you would finish about {fmtClock(finish)}: not much daylight to spare.
        </div>
      )}

      <SetOff usual={usual} chosen={when} onChange={setWhen} />

      <LeadPhoto route={route} onPhoto={setLeadSrc} />

      <Weather route={shown} depart={depart} units={units} />

      <Tides route={shown} depart={depart} />

      {oneWay && (
        <section>
          <h3>Getting {rideFirst ? 'there' : 'back'}</h3>
          <div class="segmented" role="group" aria-label={run ? 'Order of run and ride' : 'Order of walk and ride'}>
            <button class={!rideFirst ? 'on' : ''} onClick={() => chooseRideFirst(false)} aria-pressed={!rideFirst}>
              {run ? 'Run' : 'Walk'} first
            </button>
            <button class={rideFirst ? 'on' : ''} onClick={() => chooseRideFirst(true)} aria-pressed={rideFirst}>
              Ride first
            </button>
          </div>
          <div class="muted small seg-note">
            {rideFirst ? `Take the ride out, then ${run ? 'run' : 'walk'} back to where you started.` : `${run ? 'Run' : 'Walk'} out, then take the ride back to where you started.`}
          </div>
          {rideFirst ? (
            <TransitBox info={outInfo} loading={loading} readyAt={depart} direction="out" run={run} />
          ) : (
            <TransitBox info={needsBack ? customInfo : route.transit} loading={needsBack && loading} readyAt={finish} direction="back" run={run} />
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
            <TransitBox info={customInfo} loading={loading} readyAt={finish} direction="back" run={run} />
          )}
        </section>
      )}

      <WalkStory route={shown} units={units} run={run} skipPhoto={leadSrc} onFocus={onFocus} />

      <Pictures route={shown} units={units} run={run} onFocus={onFocus} />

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
        {inScotland(shown.start) && (
          <div class="muted small">
            In Scotland you may go on foot over most land, path or no path, as long as you do it responsibly (the{' '}
            <a href="https://www.outdooraccess-scotland.scot" target="_blank" rel="noopener noreferrer">
              Scottish Outdoor Access Code
            </a>
            ).
          </div>
        )}
        {run && shown.ground && (
          <div class="muted small">
            {[
              [shown.ground.hard, 'sealed (tarmac, paving)'],
              [shown.ground.firm, 'firm (made-up paths, good tracks)'],
              [shown.ground.soft, 'soft (earth, grass)'],
              [shown.ground.rough, 'rough (mud, sand, rock)'],
            ]
              .filter(([m]) => (m as number) > 0.03 * L)
              .map(([m, what]) => `${fmtDist(m as number, units, 1)} ${what}`)
              .join(' · ')}
            . Where the map does not say what a path is made of, it is taken to be earth.
          </div>
        )}
        {((shown.stiles ?? 0) > 0 || (shown.gates ?? 0) > 0 || (shown.steps ?? 0) >= 30) && (
          <div class="muted small">
            {[
              shown.stiles ? `${shown.stiles} stile${shown.stiles === 1 ? '' : 's'}` : '',
              shown.gates ? `${shown.gates} kissing gate${shown.gates === 1 ? '' : 's'}` : '',
              (shown.steps ?? 0) >= 30 ? `${fmtShort(shown.steps!, units)} of steps` : '',
            ]
              .filter(Boolean)
              .join(', ')}{' '}
            on the way, as far as the map records them.
          </div>
        )}
        {shown.lit !== undefined && (
          <div class="muted small">
            {fmtDist(shown.lit, units, 1)} of it is recorded as lit. Lighting is on the map for a minority of streets, so the rest is not known to be dark:
            where the map does not say, the route keeps to streets among houses.
          </div>
        )}
        {shown.laps ? (
          <div class="muted small">
            {shown.laps} laps of a {fmtDist(L / shown.laps, units, 1)} circuit.
          </div>
        ) : (
          shown.repeated / L > 0.08 && <div class="muted small">{fmtDist(shown.repeated, units)} is {run ? 'run' : 'walked'} twice (out and back along the same path).</div>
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
        Worked out by computer from OpenStreetMap, which can be wrong or out of date, and not checked on the ground. Follow signs and
        local closures, and carry a proper map in the hills.{' '}
        <button class="linkish" onClick={onSafety}>
          Before you set out
        </button>
        {' · '}
        <a href={reportLink(route)} target="_blank" rel="noopener">
          Path wrong or missing? Tell OpenStreetMap
        </a>
      </div>
    </div>
  );
}
