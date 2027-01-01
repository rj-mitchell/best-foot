import { useEffect, useRef, useState } from 'preact/hooks';
import type { LatLon } from '../../engine/geo';
import type { RouteResult } from '../../engine/planner';
import { fmtDist, type Units } from '../format';
import { knownPictures, picturesAlong, type Picture } from '../pictures';

/** One photograph in the strip. It goes quietly if it will not load. */
function Shot({ p, units, onFocus }: { p: Picture; units: Units; onFocus: (p: LatLon, label: string) => void }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <figure class="shot">
      <button class="shot-img" onClick={() => onFocus({ lat: p.lat, lon: p.lon }, p.title)} title="Show where on the map">
        <img src={p.src} width={p.w} height={p.h} alt={p.title} loading="lazy" onError={() => setGone(true)} />
      </button>
      <figcaption>
        <span class="shot-title">
          {p.title} <span class="muted">· about {fmtDist(p.at, units, 1)} in</span>
        </span>
        <a class="muted" href={p.page} target="_blank" rel="noopener noreferrer">
          Photo: {p.credit || 'Wikimedia Commons'}
        </a>
      </figcaption>
    </figure>
  );
}

/**
 * What the walk looks like: photographs taken close to its line, in the order they are come to.
 * They are not asked for until the strip is scrolled near, so a walk that is only glanced at asks for nothing.
 */
export function Pictures({ route, units, run, onFocus }: { route: RouteResult; units: Units; run: boolean; onFocus: (p: LatLon, label: string) => void }) {
  const [pics, setPics] = useState<Picture[] | null>(() => knownPictures(route) ?? null);
  const [failed, setFailed] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const known = knownPictures(route) ?? null;
    setPics(known);
    setFailed(false);
    if (known) return;
    const fetchThem = () =>
      picturesAlong(route)
        .then((p) => live && setPics(p))
        .catch(() => live && setFailed(true));
    const el = mark.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      void fetchThem();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          seen.disconnect();
          void fetchThem();
        }
      },
      { rootMargin: '300px' },
    );
    seen.observe(el);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [route.id, route.coords.length, route.coords[0], route.coords[1]]);

  // Nothing found, or nothing to be had: the page is simply without them.
  if (failed || (pics && pics.length < 2)) return null;
  // (Turned round, the same pictures are met in the other order.)
  const shown = pics ? [...pics].sort((a, b) => a.at - b.at) : [];
  return (
    <section class="shots" ref={mark}>
      {pics && (
        <>
          <h3>Along the way, in pictures</h3>
          <div class="shots-strip">
            {shown.map((p) => (
              <Shot p={p} units={units} onFocus={onFocus} key={p.page} />
            ))}
          </div>
          <p class="muted small">
            Taken near the line of the {run ? 'run' : 'walk'} by the people credited, and found on Wikimedia Commons: not all on the path itself, and not in
            today's weather.
          </p>
        </>
      )}
    </section>
  );
}
