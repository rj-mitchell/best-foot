/**
 * The forecast for the hours a walk would take, from MET Norway's open
 * forecast (api.met.no): free, no key, and it covers Britain and Ireland.
 *
 * It is asked for a place rounded to about a kilometre, which is all the
 * weather needs and all it gets told about where the walk is.
 *
 * MET Norway gives gust speeds and the chance of rain for the Nordic
 * countries only, so those come from a second service, Open-Meteo (free to sites that charge nothing), asked
 * in the same way. The forecast stands without them if they cannot be had.
 */
import type { LatLon } from '../engine/geo';
import type { Units } from './format';

export interface Hour {
  /** When the period starts (ms). */
  t: number;
  /** Hours it covers: 1 for the next couple of days, 6 further ahead. */
  span: number;
  /** Degrees Celsius. */
  temp: number;
  /** What it feels like in the wind. */
  feels: number;
  /** Wind speed in metres a second, and the compass bearing it blows from. */
  wind: number;
  from: number;
  /** Millimetres of rain (or its equivalent in snow) over the period. */
  rain: number;
  /** MET Norway's name for the weather, without its day or night ending: "lightrain", "partlycloudy". */
  sym: string;
  night: boolean;
  /** The strongest gust, in metres a second, where the forecast gives one. */
  gust?: number;
  /** The UV index under a clear sky, where given. */
  uv?: number;
  /** The chance of rain (or snow) in any hour of the period, as a percentage, where known. */
  chance?: number;
}

/** Wind chill (the usual North American and UK formula), for when the forecast gives none. */
function chill(temp: number, wind: number): number {
  const v = wind * 3.6;
  if (temp > 10 || v < 4.8) return temp;
  const p = Math.pow(v, 0.16);
  return 13.12 + 0.6215 * temp - 11.37 * p + 0.3965 * temp * p;
}

/** The periods of a MET Norway "locationforecast" reply. */
export function readForecast(json: any): Hour[] {
  const out: Hour[] = [];
  for (const e of (json?.properties?.timeseries ?? []) as any[]) {
    const now = e?.data?.instant?.details;
    const next = e?.data?.next_1_hours ?? e?.data?.next_6_hours;
    const t = Date.parse(e?.time);
    if (!now || !next || isNaN(t) || typeof now.air_temperature !== 'number') continue;
    const wind = Number(now.wind_speed) || 0;
    const code = String(next.summary?.symbol_code ?? 'cloudy');
    out.push({
      t,
      span: e.data.next_1_hours ? 1 : 6,
      temp: now.air_temperature,
      feels: typeof now.apparent_air_temperature === 'number' ? Math.min(now.apparent_air_temperature, now.air_temperature) : chill(now.air_temperature, wind),
      wind,
      from: Number(now.wind_from_direction) || 0,
      rain: Number(next.details?.precipitation_amount) || 0,
      sym: code.replace(/_(day|night|polartwilight)$/, ''),
      night: code.endsWith('_night'),
      ...(typeof now.wind_speed_of_gust === 'number' ? { gust: Math.max(now.wind_speed_of_gust, wind) } : {}),
      ...(typeof now.ultraviolet_index_clear_sky === 'number' ? { uv: now.ultraviolet_index_clear_sky } : {}),
    });
  }
  return out;
}

const MET = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
const OWN = '/api/weather';

const cache = new Map<string, { at: number; hours: Promise<Hour[]> }>();
const FRESH = 30 * 60000;

/**
 * The forecast near a place, at a height if one is given (it is colder up a
 * hill than the valley's forecast says). Asked for once per half hour per
 * square kilometre. Throws if it cannot be had (no connection, say).
 */
export function forecast(at: LatLon, altitude?: number, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Hour[]> {
  const alt = altitude == null || !isFinite(altitude) ? null : Math.max(0, Math.round(altitude / 50) * 50);
  const key = `${at.lat.toFixed(2)},${at.lon.toFixed(2)},${alt ?? ''}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < FRESH) return hit.hours;
  const where = `lat=${at.lat.toFixed(2)}&lon=${at.lon.toFixed(2)}`;
  const read = async (url: string) => {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = readForecast(await res.json());
    if (!got.length) throw new Error('No forecast');
    return got;
  };
  // Through this site's own keeper of forecasts (functions/api/weather.ts), which asks the weather
  // service once for everyone in the same square. Straight to the service only if that fails, as
  // it does where the app is served without it.
  const hours = read(`${OWN}?${where}${alt == null ? '' : `&alt=${alt}`}`).catch(() =>
    read(`${MET}?${where}${alt == null ? '' : `&altitude=${alt}`}`),
  );
  cache.set(key, { at: now, hours });
  hours.catch(() => cache.delete(key));
  return hours;
}

const GUSTS = 'https://api.open-meteo.com/v1/forecast';
const OWN_GUSTS = '/api/gusts';

/** What the second service adds to an hour: its strongest gust (metres a second) and the chance of rain in it (%). */
export interface Extra {
  gust?: number;
  chance?: number;
}
export type Extras = Map<number, Extra>;

/** Open-Meteo's reply, by the time each hour ends (ms): its figures are for the hour just gone. */
export function readGusts(json: any): Extras {
  const out: Extras = new Map();
  const times = json?.hourly?.time;
  const gusts = json?.hourly?.wind_gusts_10m;
  const chances = json?.hourly?.precipitation_probability;
  if (!Array.isArray(times) || !Array.isArray(gusts)) return out;
  times.forEach((t: unknown, i: number) => {
    if (typeof t !== 'number') return;
    const e: Extra = {};
    if (typeof gusts[i] === 'number') e.gust = gusts[i];
    if (Array.isArray(chances) && typeof chances[i] === 'number') e.chance = chances[i];
    if (e.gust !== undefined || e.chance !== undefined) out.set(t * 1000, e);
  });
  return out;
}

const gustCache = new Map<string, { at: number; gusts: Promise<Extras> }>();

/** Gusts and the chance of rain near a place, hour by hour. Asked for once an hour per square kilometre. Throws if they cannot be had. */
export function gusts(at: LatLon, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Extras> {
  const lat = at.lat.toFixed(2);
  const lon = at.lon.toFixed(2);
  const key = `${lat},${lon}`;
  const hit = gustCache.get(key);
  if (hit && now - hit.at < 2 * FRESH) return hit.gusts;
  const read = async (url: string) => {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = readGusts(await res.json());
    if (!got.size) throw new Error('No gusts');
    return got;
  };
  // Through this site first (functions/api/gusts.ts), so that the service hears from the site and not the
  // walker; straight to it if the site has been told its allowance is spent, or is served without the function.
  const got = read(`${OWN_GUSTS}?lat=${lat}&lon=${lon}`).catch(() =>
    read(`${GUSTS}?latitude=${lat}&longitude=${lon}&hourly=wind_gusts_10m,precipitation_probability&wind_speed_unit=ms&timeformat=unixtime&forecast_days=10`),
  );
  gustCache.set(key, { at: now, gusts: got });
  got.catch(() => gustCache.delete(key));
  return got;
}

/** The forecast with each period given its strongest gust and its chance of rain, where they are known. */
export function withGusts(hours: Hour[], known: Extras | null): Hour[] {
  if (!known?.size) return hours;
  return hours.map((h) => {
    // The figures are for the hour just gone, so a period's are those of the hours ending within it.
    let top = -1;
    let chance = -1;
    for (let k = 1; k <= h.span; k++) {
      const e = known.get(h.t + k * 3600000);
      top = Math.max(top, e?.gust ?? -1);
      chance = Math.max(chance, e?.chance ?? -1);
    }
    if (top < 0 && chance < 0) return h;
    return { ...h, ...(top < 0 ? {} : { gust: Math.max(top, h.wind, h.gust ?? 0) }), ...(chance < 0 ? {} : { chance }) };
  });
}

/** A picture for each kind of weather. */
export function symbolOf(h: Pick<Hour, 'sym' | 'night'>): string {
  const s = h.sym;
  if (s.includes('thunder')) return '⛈️';
  if (s.includes('snow')) return '❄️';
  if (s.includes('sleet')) return '🌨️';
  if (s.includes('showers')) return h.night ? '🌧️' : '🌦️';
  if (s.includes('rain')) return '🌧️';
  if (s === 'fog') return '🌫️';
  if (s === 'cloudy') return '☁️';
  if (s === 'partlycloudy') return h.night ? '☁️' : '⛅';
  if (s === 'fair') return h.night ? '🌙' : '🌤️';
  return h.night ? '🌙' : '☀️';
}

const SKY: [RegExp, string][] = [
  [/fog/, 'Foggy'],
  [/^cloudy$/, 'Cloudy'],
  [/^partlycloudy$/, 'Sunny spells'],
  [/^fair$/, 'Mostly clear'],
  [/^clearsky$/, 'Clear'],
];

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Wind is given in miles an hour whatever distances are in, as forecasts in Britain are. */
export const fmtWind = (ms: number): string => `${Math.round((ms * 2.23694) / 5) * 5 || Math.round(ms * 2.23694)} mph`;

const deg = (c: number): string => `${Math.round(c) < 0 ? '−' : ''}${Math.abs(Math.round(c))}°`;

export interface Outlook {
  /** The periods the walk runs through, in order. */
  hours: Hour[];
  /** Sky, temperature and wind, in a sentence or two. */
  line: string;
  /** How wet. */
  wet: string;
  /** Something to think twice about, if there is anything: the two or three that matter most, as one line… */
  warn: string | null;
  /** …and each by itself, the gravest first. */
  warnings: string[];
  /** The picture that best stands for the whole walk. */
  symbol: string;
  /** Worked out from six-hour periods: the walk is more than a couple of days off. */
  coarse: boolean;
  coldest: number;
  windiest: number;
  /** The strongest gust, if the forecast has gusts. */
  gust: number | null;
  /** The chance of rain in the likeliest hour, as a percentage, if that is known. */
  chance: number | null;
}

/**
 * What the weather would be for a walk setting off at `depart` and taking
 * `minutes`. Null if the forecast does not reach that far (or the time has
 * gone).
 */
export function outlook(all: Hour[], depart: number, minutes: number): Outlook | null {
  const finish = depart + Math.max(30, minutes) * 60000;
  const hours = all.filter((h) => h.t + h.span * 3600000 > depart && h.t < finish);
  if (!hours.length) return null;
  const coarse = hours.some((h) => h.span > 1);

  const temps = hours.map((h) => h.temp);
  const lo = Math.min(...temps);
  const hi = Math.max(...temps);
  const coldest = Math.min(...hours.map((h) => h.feels));
  const windiest = Math.max(...hours.map((h) => h.wind));
  const gusty = hours.reduce((a, b) => (b.wind > a.wind ? b : a));

  // Rain: how much, and for how much of the walk.
  const rate = (h: Hour) => h.rain / h.span;
  const total = hours.reduce((a, h) => a + rate(h) * Math.min(h.span, (Math.min(finish, h.t + h.span * 3600000) - Math.max(depart, h.t)) / 3600000 + 0.25), 0);
  const wetShare = hours.filter((h) => rate(h) >= 0.15).length / hours.length;
  const frozen = hours.some((h) => h.sym.includes('snow')) ? 'snow' : hours.some((h) => h.sym.includes('sleet')) ? 'sleet' : null;
  const what = frozen ?? 'rain';
  const amount = total >= 0.95 ? ` (about ${Math.round(total)} mm)` : '';
  let wet: string;
  if (total < 0.2 && wetShare === 0) wet = 'Dry.';
  else if (total < 0.6) wet = `Mostly dry: a little ${what} possible.`;
  else if (total < 2.5) wet = wetShare > 0.6 ? `Light ${what} for much of it${amount}.` : `Some ${what === 'rain' ? 'showers' : what} likely${amount}.`;
  else if (total < 8) wet = wetShare > 0.6 ? `${what === 'rain' ? 'Rain' : what === 'snow' ? 'Snow' : 'Sleet'} for most of it${amount}.` : `${what === 'rain' ? 'Rain' : what === 'snow' ? 'Snow' : 'Sleet'} for part of it${amount}.`;
  else if (total / Math.max(1, (finish - depart) / 3600000) < 2) wet = `${what === 'rain' ? 'Rain' : what === 'snow' ? 'Snow' : 'Sleet'} for most of it${amount}.`;
  else wet = `Very wet: heavy ${what}${amount}.`;
  // How likely, from the second service where it could be had: worth saying unless it is dry and all but sure to stay so.
  const odds = hours.some((h) => h.chance !== undefined) ? Math.max(...hours.map((h) => h.chance ?? 0)) : null;
  if (odds != null) {
    const pc = Math.round(odds / 10) * 10;
    if (wet === 'Dry.') wet = pc >= 30 ? `Dry on the forecast, but a ${pc}% chance of ${what === 'rain' ? 'a shower' : what}.` : wet;
    else if (pc >= 10) wet += ` ${pc >= 90 ? 'All but certain' : `A ${pc}% chance`} in the likeliest hour.`;
  }

  // The sky, going by the commonest kind of hour that is not about rain.
  const counts = new Map<string, number>();
  for (const h of hours) {
    const sky = SKY.find(([re]) => re.test(h.sym))?.[1] ?? 'Cloudy';
    counts.set(sky, (counts.get(sky) ?? 0) + 1);
  }
  const sky = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const night = hours.every((h) => h.night);
  const skyWord = night && sky === 'Sunny spells' ? 'Broken cloud' : sky;

  const range = Math.round(lo) === Math.round(hi) ? deg(hi) : `${deg(lo).slice(0, -1)} to ${deg(hi)}`;
  const feels = coldest <= lo - 3 ? `, feeling like ${deg(coldest)}${windiest >= 5.5 ? ' in the wind' : ''}` : '';
  const strength = windiest < 5.5 ? 'Light winds' : windiest < 10.8 ? 'A fresh breeze' : windiest < 17.2 ? 'Strong winds' : 'Gale-force winds';
  const dir = COMPASS[Math.round(gusty.from / 45) % 8];
  // Declared here, used below: the line gives the figures, the warnings say what they mean.
  const line = (gusting: string) => `${skyWord}, ${range}${feels}. ${strength}${windiest >= 3 ? `, ${fmtWind(windiest)} from the ${dir}` : ''}${gusting}.`;

  // What came before matters for what is underfoot: a frost the night before, a day of rain. (Only
  // what the forecast still covers is known: for a walk setting off now, that is nothing.)
  const before = (h: number) => all.filter((x) => x.t < depart && x.t + x.span * 3600000 > depart - h * 3600000);
  const nightLow = Math.min(lo, ...before(12).map((h) => h.temp));
  const rainBefore = before(24).reduce((a, h) => a + h.rain, 0);
  // Gusts come from a second service: if it could not be reached, say what gusts usually do.
  const gustsKnown = hours.some((h) => h.gust !== undefined);
  const gust = Math.max(windiest, ...hours.map((h) => h.gust ?? 0));
  // Worth saying when they are well above the steady wind and strong enough to be felt.
  const gusting = gustsKnown && gust >= windiest + 2.5 && gust >= 9 ? `, gusting ${fmtWind(gust)}` : '';
  const hardest = Math.max(...hours.map(rate));
  const uv = Math.max(0, ...hours.map((h) => h.uv ?? 0));
  const falling = total >= 0.6 && frozen !== 'snow';

  const warnings: string[] = [];
  if (hours.some((h) => h.sym.includes('thunder'))) warnings.push('Thunder is forecast: keep off high and open ground.');
  if (windiest >= 17.2 || gust >= 24.5) warnings.push(`${windiest >= 17.2 ? 'Gales' : 'Gale-force gusts'}: exposed ground will be hard going and can be dangerous, and branches come down in woods.`);
  else if (windiest >= 13.5 || gust >= 20) warnings.push(`${windiest >= 13.5 ? 'Strong winds' : 'Strong gusts'}: expect to be pushed about on ridges and open ground.`);
  else if (gust >= 15.5) warnings.push('Gusty: enough to unsteady you on high or open ground, and stronger there than forecast.');
  else if (!gustsKnown && windiest >= 10) warnings.push(`Windy: gusts usually run about half as strong again as the steady wind, so say ${fmtWind(windiest * 1.5)}, and more on high or open ground.`);
  if (frozen === 'snow' && total >= 1) warnings.push('Snow is forecast: paths may be hidden, and the hills are a different undertaking under it.');
  // Ice: the air need not be below freezing for the ground to be, least of all after a clear night.
  if (lo < 0.5) warnings.push(falling ? 'Freezing, with rain or sleet falling on it: expect ice on paths, steps and stiles, and glazed rock.' : 'Freezing: ice is likely on paths, steps, stiles and footbridges.');
  else if (nightLow < 0.5 && lo <= 4) warnings.push('A frost beforehand: ice is likely early on, and lingers in shade and on footbridges.');
  else if (lo <= 2 || (nightLow <= 2 && lo <= 4)) warnings.push('Close to freezing: watch for ice on footbridges, boardwalks and shaded lanes.');
  if (coldest <= -6) warnings.push(`It will feel like ${deg(coldest)}: take more layers than you think you need.`);
  if (total >= 10 && frozen !== 'snow') warnings.push('A lot of rain: expect paths under water and streams running high.');
  else if (hardest >= 4 && frozen !== 'snow') warnings.push('Heavy bursts of rain: paths and rock will be slippery, and streams can rise quickly.');
  else if (rainBefore >= 12) warnings.push('After a lot of rain: expect mud, and fords and stepping stones may be under water.');
  if (hours.filter((h) => h.sym === 'fog').length / hours.length >= 0.5) warnings.push('Fog: finding the way on open ground will be harder.');
  if (hi >= 26) warnings.push(`Hot, up to ${deg(hi)}: carry more water than usual, and expect little shade on open ground.${uv >= 6 ? ' The sun is strong too: cover up.' : ''}`);
  else if (uv >= 6) warnings.push(`Strong sun (UV ${Math.round(uv)}): cover up, even if it does not feel hot.`);

  // The picture: the worst of it if it is wet for a fair part, otherwise the commonest.
  const wetHour = hours.filter((h) => rate(h) >= 0.15).sort((a, b) => rate(b) - rate(a))[0];
  const usual = hours[Math.floor(hours.length / 2)];
  const symbol = symbolOf(wetHour && wetShare >= 0.3 ? wetHour : (hours.find((h) => (SKY.find(([re]) => re.test(h.sym))?.[1] ?? 'Cloudy') === sky) ?? usual));

  return { hours, line: line(gusting), wet, warn: warnings.length ? warnings.slice(0, 3).join(' ') : null, warnings: warnings.slice(0, 3), symbol, coarse, coldest, windiest, gust: gustsKnown ? gust : null, chance: odds };
}

/** The highest point of a walk, if it is far enough above the start for its weather to differ: where, and how high. */
export function highPoint(profile: { dist: number[]; ele: number[] } | null): { dist: number; ele: number; start: number } | null {
  if (!profile || profile.ele.length < 2) return null;
  let top = 0;
  for (let i = 1; i < profile.ele.length; i++) if (profile.ele[i] > profile.ele[top]) top = i;
  const start = profile.ele[0];
  if (profile.ele[top] - start < 250 || profile.ele[top] < 400) return null;
  return { dist: profile.dist[top], ele: profile.ele[top], start };
}

/** "On the tops (about 640 m): 1°, feeling like −6°, wind 50 km/h." */
export function topLine(o: Outlook, ele: number, units: Units): string {
  const lo = Math.min(...o.hours.map((h) => h.temp));
  const height = units === 'mi' ? `${Math.round((ele * 3.28084) / 100) * 100} ft` : `${Math.round(ele / 10) * 10} m`;
  const feels = o.coldest <= lo - 3 ? `, feeling like ${deg(o.coldest)}` : '';
  const gusting = o.gust != null && o.gust >= o.windiest + 2.5 && o.gust >= 9 ? `, gusting ${fmtWind(o.gust)}` : '';
  return `At the highest point (about ${height}): ${deg(lo)}${feels}, wind ${fmtWind(o.windiest)}${gusting}.`;
}
