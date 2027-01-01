/**
 * A route on paper: for those who would sooner carry a sheet than a phone, and
 * for a pocket when the phone's battery has gone.
 *
 * It opens as a preview of the sheet with one big button, so that printing is a
 * tap in its own right (phones refuse to print without one) and so that whoever
 * asked can see what they will get. The print stylesheet (styles.css) then
 * hides everything but the sheet.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { gradeOf, hardestStretch } from '../../engine/elevation';
import type { RouteResult } from '../../engine/planner';
import type { TransitInfo } from '../../engine/transit';
import { cautionsOf } from '../cautions';
import { GRADE_LABEL, GRADE_LABEL_RUN, fmtClimb, fmtClock, fmtDist, fmtDuration, fmtShort, type Units } from '../format';
import { writtenDirections } from '../guide';
import { trim } from '../about';
import { storiesToHand } from '../story';
import { voicesFor, type Heard } from '../voices';
import { ElevationChart } from './ElevationChart';
import { TransitBox } from './TransitBox';

export interface PrintJob {
  /** The route as it is being looked at: turned round, or ride first, if that was chosen. */
  route: RouteResult;
  /** ISO times of setting off and of finishing. */
  depart: string;
  finish: string;
  /** The ride that goes with it, if there is one. */
  ride?: { info: TransitInfo | null | undefined; readyAt: string; direction: 'back' | 'out' };
}

interface Props {
  job: PrintJob;
  units: Units;
  /** A picture of the map with the route on it; null if one cannot be had. */
  picture: () => Promise<string | null>;
  onClose: () => void;
}

/** The places worth a line on paper: named, and somewhere a walker would look out for. */
export function placesToPrint(r: RouteResult, most = 14): { name: string; at: number; what: string }[] {
  const WHAT: Record<string, string> = { pub: 'pub', cafe: 'café', restaurant: 'restaurant', toilets: 'toilets', tap: 'drinking water', shop: 'shop', viewpoint: 'viewpoint', peak: 'summit', waterfall: 'waterfall', station: 'station', parking: 'car park', place: 'village' };
  const what = (h: RouteResult['highlights'][number]) => {
    const w = h.kind === 'place' ? (h.place === 'hamlet' || h.place === 'village' ? h.place : '') : (WHAT[h.kind] ?? '');
    return w && !h.name!.toLowerCase().includes(w) ? w : '';
  };
  // (A station and a lake can share a name: each is listed, once.)
  const seen = new Set<string>();
  return r.highlights
    .filter((h) => h.name && !seen.has(`${h.kind} ${h.name}`) && (seen.add(`${h.kind} ${h.name}`), true))
    .slice(0, most)
    .map((h) => ({ name: h.name!, at: h.at, what: what(h) }));
}

export function PrintView({ job, units, picture, onClose }: Props) {
  const { route, depart, finish, ride } = job;
  const run = route.mode === 'run';
  const [map, setMap] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void picture().then(
      (p) => live && setMap(p),
      () => live && setMap(null),
    );
    return () => {
      live = false;
    };
  }, [route]);

  const steps = useMemo(() => writtenDirections(route, units), [route, units]);
  /** How far a step is from the turn before it (things passed in between do not count). */
  const gap = (i: number) => steps[i].at - (steps.slice(0, i).reverse().find((p) => !p.passing)?.at ?? 0);
  const places = useMemo(() => placesToPrint(route), [route]);
  // What has been read of the walk's story, and the best of what was written of it: a paragraph each, for the bus.
  const stories = useMemo(() => storiesToHand(route).slice(0, 3), [route]);
  const [heard, setHeard] = useState<Heard[]>([]);
  useEffect(() => {
    let live = true;
    void voicesFor(route).then((h) => live && setHeard(h.slice(0, 1)));
    return () => {
      live = false;
    };
  }, [route]);
  const cautions = cautionsOf(route, new Date(depart), units);
  const grade = gradeOf(route.length, route.ascent, route.profile ? hardestStretch(route.profile.dist, route.profile.ele) : 0, route.demanding, run);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(depart));
  const hasRide = ride && ride.info !== undefined;

  return (
    <div class="print-view" role="dialog" aria-modal="true" aria-label="Print this route">
      <div class="print-bar">
        <button class="btn btn-primary print-go" onClick={() => window.print()} disabled={map === undefined}>
          {map === undefined ? 'Getting the map ready…' : '🖨 Print this route'}
        </button>
        <button class="btn" onClick={onClose}>
          Close
        </button>
        <p class="print-tip">This is how the sheet will look. If your phone offers no printer, choose “Save as PDF” and print it from a computer.</p>
      </div>

      <article class="print-sheet">
        <header>
          <div class="print-brand">Best Foot</div>
          <h1>{route.title || (run ? 'A run' : 'A walk')}</h1>
          <p class="print-facts">
            <b>{fmtDist(route.length, units)}</b> · about <b>{fmtDuration(route.minutes, run)}</b> · {fmtClimb(route.ascent, units)} of climb ·{' '}
            {(run ? GRADE_LABEL_RUN : GRADE_LABEL)[grade]}
          </p>
          <p class="print-when">
            Planned for {day}: set off {fmtClock(depart)}, finish about {fmtClock(finish)}.
          </p>
        </header>

        {cautions.map((c) => (
          <p class="print-caution" key={c.key}>
            <b>{c.short}.</b> {c.text}
          </p>
        ))}

        {map && (
          <figure class="print-map">
            <img src={map} alt="Map of the route" />
            <figcaption>A is the start{route.shape === 'linear' || route.shape === 'custom' ? ', B the finish' : ' and finish'}. Map © OpenStreetMap contributors, OpenMapTiles.</figcaption>
          </figure>
        )}

        {route.profile && route.profile.dist.length > 2 && (
          <section class="print-profile">
            <h2>Ups and downs</h2>
            <ElevationChart profile={route.profile} units={units} colour="#222" />
          </section>
        )}

        {hasRide && (
          <section class="print-ride">
            <h2>{ride!.direction === 'back' ? 'The ride back' : 'The ride out'}</h2>
            <TransitBox info={ride!.info} readyAt={ride!.readyAt} direction={ride!.direction} run={run} />
          </section>
        )}

        {steps.length >= 3 && (
          <section class="print-steps">
            <h2>Directions</h2>
            <ol>
              {steps.map((s, i) => (
                <li key={i} class={s.passing ? 'print-pass' : ''}>
                  <span class="print-at">{i === 0 ? 'Start' : fmtShort(s.at, units)}</span>
                  <span>
                    {/* Compass points are not broken across lines at their hyphens. */}
                    {s.text.replace(/(north|south|T)-(east|west|junction)/g, '$1\u2011$2')}
                    {i > 0 && !s.passing && gap(i) >= 20 && <span class="print-after"> · {fmtShort(gap(i), units)} after the last turn</span>}
                  </span>
                </li>
              ))}
            </ol>
            <p class="print-small">
              Distances on the left are from the start. Headings are compass points: the top of the map is north. Lines in italics are things you
              pass, not turns. All of it is worked out from the map: a junction, stile or bridge missing from the map is missing here.
            </p>
          </section>
        )}

        {(stories.length > 0 || heard.length > 0) && (
          <section class="print-story">
            <h2>The story of this {run ? 'run' : 'walk'}</h2>
            {stories.map(({ subject, story }) => (
              <p key={subject.id}>
                <b>{subject.name}.</b> {trim(story.more ? `${trim(story.lead, 200)} ${story.more.text}` : story.lead, 420)}
              </p>
            ))}
            {heard.map((v) => (
              <blockquote key={v.quote} class={v.quote.includes('\n') ? 'verse' : ''}>
                {v.quote}
                <footer>
                  {v.author} on {v.place}, <cite>{v.work}</cite>, {v.year}
                </footer>
              </blockquote>
            ))}
            {stories.length > 0 && <p class="print-small">From Wikipedia (CC BY-SA), shortened.</p>}
          </section>
        )}

        {places.length > 0 && (
          <section class="print-places">
            <h2>On the way</h2>
            <ul>
              {places.map((p) => (
                <li key={`${p.name} ${p.at}`}>
                  <span class="print-at">{fmtShort(p.at, units)}</span>
                  <span>
                    {p.name}
                    {p.what ? ` (${p.what})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer>
          <p>
            <b>Before you set out.</b> This route was worked out by computer from OpenStreetMap, which can be wrong or out of date, and nobody has
            checked it on the ground. Follow signs and local closures, check the weather, tell someone where you are going, and carry a proper map
            in the hills. In an emergency call 999 or 112; in the hills or on the coast ask for the police and then mountain rescue, or the
            coastguard.
          </p>
          <p class="print-small">
            Printed from Best Foot. Paths and places © OpenStreetMap contributors (openstreetmap.org/copyright). Timetables from Transitous open data.
          </p>
        </footer>
      </article>
    </div>
  );
}
