import { useEffect, useMemo, useState } from 'preact/hooks';
import type { RouteResult } from '../../engine/planner';
import type { LatLon } from '../../engine/geo';
import { fmtDist, type Units } from '../format';
import { knownStory, onceEach, readStoryInTurn, subjectsOf, type Story, type Subject } from '../story';
import { squash } from '../about';
import { areaFor, loreFor, type InArea, type Lore } from '../lore';
import { voicesFor, type Heard } from '../voices';
import { PlacePhoto } from './PlacePhoto';

/** What somebody wrote of a place, in their words, and where the rest of it can be read. */
/** Something known of a place on the walk: how the right to be there was come by (or lost), or where it has been seen. */
function Known({ l, bare }: { l: Lore; bare?: boolean }) {
  return (
    <p class="lore">
      {!(bare && l.kind === 'screen') && <b>{l.kind === 'screen' ? 'On screen.' : `${l.heading}.`} </b>}
      {l.note}{' '}
      <a href={l.url} target="_blank" rel="noopener noreferrer" class="small">
        Source
      </a>
    </p>
  );
}

function Said({ v, naming }: { v: Heard; naming: boolean }) {
  return (
    <blockquote class={v.quote.includes('\n') ? 'verse' : ''}>
      {v.quote}
      <footer>
        {v.author}
        {naming ? ` on ${v.place}` : ''},{' '}
        <a href={v.url} target="_blank" rel="noopener noreferrer">
          <cite>{v.work}</cite>
        </a>
        , {v.year}
      </footer>
    </blockquote>
  );
}

/** Where on the walk the thing is, or how much of the walk is spent on it. */
function whereOf(s: Subject, units: Units, run: boolean): string {
  if (s.what === 'area') return (s.length ?? 0) >= 0.9 ? `all of the ${run ? 'run' : 'walk'}` : `part of the ${run ? 'run' : 'walk'}`;
  if (s.what === 'place') return `${fmtDist(s.at, units, 1)} in`;
  const far = fmtDist(s.length ?? 0, units, 1);
  return s.what === 'land' ? `${far} of the ${run ? 'run' : 'walk'}` : `followed for ${far}`;
}

/**
 * The story of a walk: the country it crosses, the river or old road it follows and the places it
 * is for, each with what it is and the part of its past most worth telling. Looked up a piece at
 * a time when the walk is opened, and kept, so that it is there without a signal on the day.
 */
export function WalkStory({ route, units, run, skipPhoto, onFocus }: { route: RouteResult; units: Units; run: boolean; skipPhoto?: string | null; onFocus: (p: LatLon, label: string) => void }) {
  // (The same things whichever way round it is walked: only the order changes.)
  const own = useMemo(() => subjectsOf(route), [route.id, route.coords[0], route.coords[1], route.coords.length]);
  const [heard, setHeard] = useState<Heard[]>([]);
  const [lore, setLore] = useState<Lore[]>([]);
  const [area, setArea] = useState<InArea | null>(null);
  useEffect(() => {
    let live = true;
    setHeard([]);
    setLore([]);
    setArea(null);
    void voicesFor(route).then((h) => live && setHeard(h));
    void loreFor(route).then((l) => live && setLore(l));
    void areaFor(route).then((a) => live && setArea(a));
    return () => {
      live = false;
    };
  }, [own]);
  // The national park the walk is in has a story too, told after those of the places in it.
  const subjects = useMemo<Subject[]>(
    () =>
      area?.article && own.length < 6
        ? [...own, { id: `area:${area.article}`, name: area.name.replace(/^the /, 'The '), what: 'area', at: route.length + 1, length: area.share, lat: route.start.lat, lon: route.start.lon, article: area.article }]
        : own,
    [own, area],
  );
  const [stories, setStories] = useState<Record<string, Story | null>>({});
  const [waiting, setWaiting] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    const known: Record<string, Story | null> = {};
    const todo: Subject[] = [];
    for (const s of subjects) {
      const k = knownStory(s);
      if (k === undefined) todo.push(s);
      else known[s.id] = k;
    }
    setStories(known);
    setWaiting(todo.length);
    setAll(false);
    for (const s of todo)
      readStoryInTurn(s)
        .then((story) => live && setStories((have) => ({ ...have, [s.id]: story })))
        // Could not be looked up (no signal, or asked too much): it is simply not told this time.
        .catch(() => undefined)
        .finally(() => live && setWaiting((n) => n - 1));
    return () => {
      live = false;
    };
  }, [subjects]);

  const told = onceEach(subjects.map((s) => ({ s, story: stories[s.id] })).filter((x): x is { s: Subject; story: Story } => !!x.story));
  if (!told.length && !waiting && !heard.length && !lore.length && !area) return null;
  const FIRST = 3;
  const shown = all ? told : told.slice(0, FIRST);
  // Words about a place that is told of here go with it; the rest stand on their own below.
  const about = (s: Subject) => heard.filter((v) => squash(v.place).includes(squash(s.name)) || squash(s.name).includes(squash(v.place)));
  const placed = new Set(shown.flatMap(({ s }) => about(s)));
  const loose = heard.filter((v) => !placed.has(v));
  const known = (s: Subject) => lore.filter((l) => squash(l.place).includes(squash(s.name)) || squash(s.name).includes(squash(l.place)));
  const knownPlaced = new Set(shown.flatMap(({ s }) => known(s)));
  const looseLore = lore.filter((l) => !knownPlaced.has(l));
  return (
    <section class="story">
      <h3>The story of this {run ? 'run' : 'walk'}</h3>
      {area && (
        <p class="story-area">
          {area.share >= 0.9 ? 'In' : 'Partly in'} {area.name}.
        </p>
      )}
      {shown.map(({ s, story }) => (
        <article class="story-card" key={s.id}>
          {story.image && story.image.src !== skipPhoto && <PlacePhoto photo={story.image} name={s.name} />}
          <h4>
            <button class="along-name" onClick={() => onFocus({ lat: s.lat, lon: s.lon }, s.name)} title="Show on the map">
              {s.name}
            </button>
            <span class="muted story-where"> · {whereOf(s, units, run)}</span>
          </h4>
          {story.badges.length > 0 && (
            <div class="story-badges">
              {story.badges.map((b) => (
                <span class="badge badge-note" key={b}>
                  {b}
                </span>
              ))}
            </div>
          )}
          <p>{story.lead}</p>
          {story.more && (
            <p>
              <b>{story.more.heading}.</b> {story.more.text}
            </p>
          )}
          {known(s).map((l) => (
            <Known l={l} key={l.note} />
          ))}
          {about(s).map((v) => (
            <Said v={v} naming={squash(v.place) !== squash(s.name)} key={v.quote} />
          ))}
          <p class="small">
            <a href={story.url} target="_blank" rel="noopener noreferrer">
              More on Wikipedia
            </a>
          </p>
        </article>
      ))}
      {/* Straight after the stories showing, so that the rest open where the button was, not somewhere above it. */}
      {!all && told.length > FIRST && (
        <button class="pill story-more" onClick={() => setAll(true)}>
          {told.length - FIRST === 1 ? 'One more place' : `${told.length - FIRST} more places`} on this {run ? 'run' : 'walk'}
        </button>
      )}
      {!told.length && waiting > 0 && !heard.length && !lore.length && <p class="muted small">Looking up its history…</p>}
      {looseLore.map((l) => (
        <article class="story-card" key={l.note}>
          <h4>
            <button class="along-name" onClick={() => onFocus({ lat: l.lat, lon: l.lon }, l.place)} title="Show on the map">
              {l.place}
            </button>
            <span class="muted story-where"> · {l.kind === 'screen' ? 'on screen' : 'whose ground this is'}</span>
          </h4>
          <Known l={l} bare />
        </article>
      ))}
      {loose.map((v) => (
        <Said v={v} naming key={v.quote} />
      ))}
      {told.length > 0 && <p class="muted small story-source">From Wikipedia, shortened (CC BY-SA); each link has the rest. Photographs from Wikimedia Commons.</p>}
    </section>
  );
}
