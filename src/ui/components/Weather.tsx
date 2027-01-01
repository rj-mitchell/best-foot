import { useEffect, useMemo, useState } from 'preact/hooks';
import type { RouteResult } from '../../engine/planner';
import { cumulative, pointAt } from '../follow';
import { fmtClock, type Units } from '../format';
import { atTime, duringWalk, floods, reachOf, weatherWarnings, type FloodWarning, type WeatherWarning } from '../alerts';
import { forecast, gusts, highPoint, outlook, symbolOf, topLine, withGusts, type Extras, type Hour } from '../weather';

/** The forecast for the hours the walk would take, and for its highest point if that is well above the start. */
export function Weather({ route, depart, units }: { route: RouteResult; depart: string; units: Units }) {
  const [low, setLow] = useState<Hour[] | null | undefined>(undefined);
  const [high, setHigh] = useState<Hour[] | null>(null);
  // Gusts come from a second service, and the forecast is shown without waiting for them.
  const [lowGusts, setLowGusts] = useState<Extras | null>(null);
  const [highGusts, setHighGusts] = useState<Extras | null>(null);
  // What the Met Office and the Environment Agency have issued for where the walk is.
  const [issued, setIssued] = useState<WeatherWarning[]>([]);
  const [flooding, setFlooding] = useState<FloodWarning[]>([]);
  const top = useMemo(() => highPoint(route.profile), [route.id]);
  // Asked again when the hour changes, not with every tick of the clock.
  const hour = Math.floor(Date.parse(depart) / 3600000);

  useEffect(() => {
    let live = true;
    setLow(undefined);
    setHigh(null);
    setLowGusts(null);
    setHighGusts(null);
    gusts(route.start)
      .then((g) => live && setLowGusts(g))
      .catch(() => undefined);
    setIssued([]);
    setFlooding([]);
    const reach = reachOf(route.coords);
    weatherWarnings(reach.at)
      .then((w) => live && setIssued(w))
      .catch(() => undefined);
    floods(reach.at, reach.km)
      .then((f) => live && setFlooding(f))
      .catch(() => undefined);
    forecast(route.start, route.profile?.ele[0])
      .then((h) => live && setLow(h))
      .catch(() => live && setLow(null));
    if (top) {
      const cum = cumulative(route.coords);
      const where = pointAt(route.coords, cum, (top.dist * cum[cum.length - 1]) / (route.length || 1));
      forecast(where, top.ele)
        .then((h) => live && setHigh(h))
        .catch(() => undefined);
      gusts(where)
        .then((g) => live && setHighGusts(g))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [route.id, hour]);

  if (low === undefined) return null;
  const start = Date.parse(depart);
  const o = low && outlook(withGusts(low, lowGusts), start, route.minutes);
  if (!o) {
    return low === null ? (
      <section>
        <h3>Weather</h3>
        <div class="muted small">The forecast needs a connection.</div>
      </section>
    ) : null;
  }
  const up = high && top ? outlook(withGusts(high, highGusts), start, route.minutes) : null;
  const official = duringWalk(issued, start, route.minutes);
  // A flood warning says how things stand now: it is shown for a walk today or tomorrow, not one next week.
  const floodsNow = start - Date.now() < 36 * 3600000 ? flooding : [];
  // What the tops add to the valley's warnings: the same kind of warning said once, the graver place winning.
  const kind = (w: string) => w.split(/[:,(]/)[0];
  const higher = up ? up.warnings.filter((w) => !o.warnings.some((x) => kind(x) === kind(w))) : [];
  // A long walk has more hours than fit across a phone: show every other one.
  const step = Math.ceil(o.hours.length / 8);
  const cells = o.hours.filter((_, i) => i % step === 0);
  return (
    <section>
      <h3>Weather</h3>
      <div class="wx">
        <span class="wx-symbol" aria-hidden="true">
          {o.symbol}
        </span>
        <div>
          <div>{o.line}</div>
          <div>{o.wet}</div>
        </div>
      </div>
      {cells.length > 1 && (
        <ol class="wx-strip" aria-label="Hour by hour">
          {cells.map((h) => (
            <li key={h.t}>
              <span class="muted">{fmtClock(new Date(h.t)).slice(0, 2)}</span>
              <span aria-hidden="true">{symbolOf(h)}</span>
              <b>{Math.round(h.temp)}°</b>
              <span class={`wx-rain ${h.rain / h.span >= 0.15 ? '' : 'wx-none'}`}>{h.rain / h.span >= 0.15 ? `${(h.rain / h.span).toFixed(h.rain / h.span < 1 ? 1 : 0)} mm` : '–'}</span>
              {o.chance != null && <span class={`wx-odds ${(h.chance ?? 0) >= 30 ? '' : 'wx-none'}`}>{h.chance === undefined ? '' : `${Math.round(h.chance / 5) * 5}%`}</span>}
            </li>
          ))}
        </ol>
      )}
      {up && top && up.coldest < o.coldest - 1 && <div class="small wx-top">{topLine(up, top.ele, units)}</div>}
      {official.map((w) => (
        <div class="warn wx-official" key={w.event + w.onset}>
          <b>{w.event}</b> from the Met Office, covering this area: {atTime(w.onset)} to {atTime(w.expires)}.{' '}
          <span class="wx-issued">
            Issued {atTime(w.sent)}.{' '}
            <a href="https://weather.metoffice.gov.uk/warnings-and-advice/uk-warnings" target="_blank" rel="noopener noreferrer">
              What it says
            </a>
            . Time delays between this website and the{' '}
            <a href={w.link} target="_blank" rel="noopener noreferrer">
              www.meteoalarm.org
            </a>{' '}
            website are possible: for the most up-to-date information as published by the Met Office, please refer to www.meteoalarm.org.
          </span>
        </div>
      ))}
      {floodsNow.map((f) => (
        <div class="warn wx-official" key={f.url}>
          <b>{f.severity}</b> from the Environment Agency: {f.area}
          {f.water && !f.area.toLowerCase().includes(f.water.toLowerCase()) ? ` (${f.water})` : ''}. {f.message}{' '}
          <span class="wx-issued">
            {atTime(f.changed) ? `Updated ${atTime(f.changed)}. ` : ''}
            <a href={f.url} target="_blank" rel="noopener noreferrer">
              The latest on it
            </a>
            .
          </span>
        </div>
      ))}
      {o.warnings.length > 0 && (
        <ul class="warn wx-warn">
          {o.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {higher.length > 0 && (
        <ul class="warn wx-warn">
          {higher.map((w) => (
            <li key={w}>Higher up: {w.charAt(0).toLowerCase() + w.slice(1)}</li>
          ))}
        </ul>
      )}
      <div class="muted small">
        Forecast for {fmtClock(depart)} to {fmtClock(new Date(start + route.minutes * 60000))}
        {o.coarse ? ', in broad terms this far ahead' : ''}, from{' '}
        <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">
          MET Norway
        </a>
        {o.gust != null && (
          <>
            , gusts and chance of rain from{' '}
            <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
              Open-Meteo
            </a>
          </>
        )}
        .
      </div>
    </section>
  );
}
