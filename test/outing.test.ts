import { afterEach, describe, expect, it, vi } from 'vitest';
import { likedBy, pickRefreshment, type RouteResult } from '../src/engine/planner';
import { acrossLand, mainClimb, rideAdvice, whyWalk } from '../src/engine/why';
import type { TransitInfo } from '../src/engine/transit';
import type { Highlight } from '../src/engine/suggest';
import { readAbout, saysNothing } from '../src/ui/about';
import { RIDE_NAME, rideKind, rideSvg } from '../src/ui/transport';
import { accessLand } from '../src/ui/access';
import { fmtWhen } from '../src/ui/format';
import { forecast, highPoint, outlook, readForecast, readGusts, topLine, withGusts, type Hour } from '../src/ui/weather';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('the forecast for a walk', () => {
  const T0 = Date.parse('2027-01-05T09:00:00Z');
  /** One period of MET Norway's reply. */
  const entry = (h: number, temp: number, wind: number, rain: number, code: string, six = false, feels?: number) => ({
    time: new Date(T0 + h * 3600000).toISOString(),
    data: {
      instant: { details: { air_temperature: temp, wind_speed: wind, wind_from_direction: 270, ...(feels === undefined ? {} : { apparent_air_temperature: feels }) } },
      [six ? 'next_6_hours' : 'next_1_hours']: { summary: { symbol_code: code }, details: { precipitation_amount: rain } },
    },
  });
  const hours = (rows: Parameters<typeof entry>[]): Hour[] => readForecast({ properties: { timeseries: rows.map((r) => entry(...r)) } });
  /** …and one with the extras the fuller reply carries: the strongest gust and the UV index. */
  const fuller = (h: number, temp: number, wind: number, rain: number, code: string, gust?: number, uv?: number) => {
    const e = entry(h, temp, wind, rain, code);
    Object.assign(e.data.instant.details, gust === undefined ? {} : { wind_speed_of_gust: gust }, uv === undefined ? {} : { ultraviolet_index_clear_sky: uv });
    return e;
  };
  const full = (rows: Parameters<typeof fuller>[]): Hour[] => readForecast({ properties: { timeseries: rows.map((r) => fuller(...r)) } });

  it('warns of ice, by what the night before did as well as the walk itself', () => {
    // Below freezing on the walk.
    expect(outlook(full([[0, -1, 2, 0, 'clearsky_day'], [1, 0, 2, 0, 'clearsky_day']]), T0, 90)!.warnings).toEqual(['Freezing: ice is likely on paths, steps, stiles and footbridges.']);
    // …and worse with rain falling on it.
    expect(outlook(full([[0, -1, 2, 1, 'sleet'], [1, 0, 2, 1, 'rain']]), T0, 90)!.warn).toMatch(/^Freezing, with rain or sleet falling on it/);
    // A frost overnight, above freezing by the time of setting off at noon.
    const frosty = full([[0, -2, 1, 0, 'clearsky_night'], [1, -1, 1, 0, 'clearsky_day'], [2, 1, 1, 0, 'clearsky_day'], [3, 3, 1, 0, 'fair_day'], [4, 4, 1, 0, 'fair_day']]);
    expect(outlook(frosty, T0 + 3 * 3600000, 100)!.warn).toMatch(/^A frost beforehand: ice is likely early on/);
    // Two degrees in the air can be frost on a footbridge.
    expect(outlook(full([[0, 2, 2, 0, 'cloudy'], [1, 3, 2, 0, 'cloudy']]), T0, 90)!.warn).toMatch(/^Close to freezing/);
    // Five degrees after a mild night: nothing to say.
    expect(outlook(full([[0, 5, 2, 0, 'cloudy'], [1, 6, 2, 0, 'cloudy'], [2, 6, 2, 0, 'cloudy']]), T0 + 3600000, 90)!.warnings).toEqual([]);
  });

  it('warns of gusts, downpours, ground left wet, heat and strong sun', () => {
    // A breeze that gusts: the gusts are what knock a walker about.
    const gusty = outlook(full([[0, 9, 9, 0, 'cloudy', 17], [1, 9, 10, 0, 'cloudy', 21]]), T0, 90)!;
    expect(gusty.line).toBe('Cloudy, 9°, feeling like 5° in the wind. A fresh breeze, 20 mph from the west, gusting 45 mph.');
    expect(gusty.warnings).toEqual(['Strong gusts: expect to be pushed about on ridges and open ground.']);
    expect(gusty.gust).toBe(21);
    expect(outlook(full([[0, 9, 7, 0, 'cloudy', 16]]), T0, 60)!.warn).toMatch(/^Gusty: enough to unsteady you/);
    const gale = outlook(full([[0, 9, 18, 0, 'cloudy', 27]]), T0, 60)!;
    expect(gale.line).toMatch(/Gale-force winds, 40 mph from the west, gusting 60 mph\.$/);
    expect(gale.warn).toMatch(/^Gales: .*branches come down in woods\.$/);
    // Gusts barely above the steady wind, or too light to feel, are not worth a word.
    expect(outlook(full([[0, 9, 3, 0, 'cloudy', 6]]), T0, 60)!.line).toBe('Cloudy, 9°. Light winds, 5 mph from the west.');
    // With no gusts to be had (the second service could not be reached), a stiff wind says what gusts usually do.
    expect(outlook(full([[0, 9, 11, 0, 'cloudy']]), T0, 60)!.warnings).toEqual(['Windy: gusts usually run about half as strong again as the steady wind, so say 35 mph, and more on high or open ground.']);
    expect(outlook(full([[0, 9, 8, 0, 'cloudy']]), T0, 60)!.warnings).toEqual([]);
    // A cloudburst in an otherwise middling day.
    expect(outlook(full([[0, 12, 3, 0, 'cloudy'], [1, 12, 3, 5, 'heavyrainshowers_day'], [2, 12, 3, 0, 'cloudy']]), T0, 170)!.warn).toMatch(/^Heavy bursts of rain/);
    // Dry for the walk, after a day of rain.
    const after = full([[0, 10, 3, 6, 'rain'], [1, 10, 3, 5, 'rain'], [2, 10, 3, 4, 'rain'], [3, 10, 3, 0, 'cloudy'], [4, 10, 3, 0, 'cloudy']]);
    expect(outlook(after, T0 + 3 * 3600000, 100)!.warnings).toEqual(['After a lot of rain: expect mud, and fords and stepping stones may be under water.']);
    // A hot day under a high sun, and a cool bright one.
    expect(outlook(full([[0, 27, 2, 0, 'clearsky_day', 3, 7]]), T0, 60)!.warn).toBe('Hot, up to 27°: carry more water than usual, and expect little shade on open ground. The sun is strong too: cover up.');
    expect(outlook(full([[0, 17, 2, 0, 'clearsky_day', 3, 6.4]]), T0, 60)!.warn).toBe('Strong sun (UV 6): cover up, even if it does not feel hot.');
    // No more than three at once, the gravest first.
    const foul = outlook(full([[0, -3, 19, 3, 'heavysnowandthunder', 28], [1, -3, 19, 3, 'heavysnow', 28]]), T0, 110)!;
    expect(foul.warnings).toHaveLength(3);
    expect(foul.warnings[0]).toMatch(/^Thunder/);
    expect(foul.warnings[1]).toMatch(/^Gales/);
  });

  it('reads the service’s reply, hourly then six-hourly', () => {
    const h = hours([[0, 6.4, 4, 0, 'partlycloudy_day'], [1, 7, 5, 0.3, 'lightrainshowers_night', false, 3.2], [2, 5, 3, 1.2, 'rain', true]]);
    expect(h.map((x) => x.span)).toEqual([1, 1, 6]);
    expect(h[0]).toMatchObject({ t: T0, temp: 6.4, wind: 4, rain: 0, sym: 'partlycloudy', night: false });
    expect(h[1]).toMatchObject({ sym: 'lightrainshowers', night: true, feels: 3.2 });
    // With no "feels like" given, the wind's chill is worked out: 5° in a 9 mph wind feels like 3°.
    expect(h[0].feels).toBeLessThan(6.4);
    expect(h[0].feels).toBeGreaterThan(3);
    // A period with something missing is passed over, not guessed at.
    expect(readForecast({ properties: { timeseries: [{ time: 'x', data: {} }, { time: new Date(T0).toISOString(), data: { instant: { details: {} } } }] } })).toEqual([]);
    expect(readForecast(null)).toEqual([]);
  });

  it('says what a walk would get, for the hours it takes', () => {
    const day = hours([
      [0, 6, 4, 0, 'cloudy'], [1, 7, 4, 0, 'cloudy'], [2, 8, 5, 0, 'partlycloudy_day'], [3, 8, 5, 0, 'cloudy'],
      [4, 7, 6, 1.5, 'rain'], [5, 6, 6, 2.5, 'rain'], [6, 6, 6, 2, 'rain'], [7, 5, 6, 3, 'heavyrain'],
    ]);
    // Setting off at nine for two and a half hours: the dry morning only.
    const am = outlook(day, T0, 150)!;
    expect(am.hours).toHaveLength(3);
    expect(am.wet).toBe('Dry.');
    expect(am.line).toBe('Cloudy, 6 to 8°. Light winds, 10 mph from the west.');
    expect(am.warn).toBeNull();
    expect(am.symbol).toBe('☁️');
    // Setting off at one: rain all the way.
    const pm = outlook(day, T0 + 4 * 3600000, 180)!;
    expect(pm.wet).toMatch(/^Rain for most of it \(about \d mm\)\.$/);
    expect(pm.line).toMatch(/A fresh breeze, 15 mph from the west\.$/);
    expect(pm.symbol).toBe('🌧️');
    // Before or beyond what is forecast, nothing is made up.
    expect(outlook(day, T0 + 30 * 3600000, 120)).toBeNull();
    expect(outlook(day, T0 - 5 * 3600000, 120)).toBeNull();
  });

  it('warns of wind, cold and snow, and says when it is working from broad periods', () => {
    const wild = outlook(hours([[0, -2, 19, 0.5, 'lightsnow', false, -12], [1, -3, 20, 1.5, 'snow', false, -13]]), T0, 120)!;
    expect(wild.line).toBe('Cloudy, −3 to −2°, feeling like −13° in the wind. Gale-force winds, 45 mph from the west.');
    expect(wild.wet).toMatch(/snow/i);
    expect(wild.warn).toMatch(/Snow is forecast/);
    expect(wild.warn).toMatch(/Gales/);
    expect(wild.symbol).toBe('❄️');
    const far = outlook(hours([[0, 9, 3, 0, 'fair_day', true], [6, 11, 3, 0, 'clearsky_day', true]]), T0 + 2 * 3600000, 180)!;
    expect(far.coarse).toBe(true);
    expect(far.hours).toHaveLength(1);
    expect(far.line).toMatch(/^Mostly clear, 9°\. Light winds/);
  });

  it('asks about a place to the nearest kilometre, once, and at the height given', async () => {
    const asked: string[] = [];
    const net = (async (url: string) => {
      asked.push(url);
      return reply({ properties: { timeseries: [entry(0, 5, 3, 0, 'cloudy')] } });
    }) as unknown as typeof fetch;
    const a = await forecast({ lat: 54.07123, lon: -2.15456 }, 233, net, 1000);
    await forecast({ lat: 54.0744, lon: -2.1512 }, 240, net, 2000);
    expect(a).toHaveLength(1);
    expect(asked).toEqual(['/api/weather?lat=54.07&lon=-2.15&alt=250']);
    // Half an hour on it is asked again; and a failure is not remembered.
    await forecast({ lat: 54.07123, lon: -2.15456 }, 233, net, 1000 + 31 * 60000);
    expect(asked).toHaveLength(2);
    const down = (async () => reply({}, 503)) as unknown as typeof fetch;
    await expect(forecast({ lat: 50, lon: -5 }, undefined, down, 0)).rejects.toThrow();
    await expect(forecast({ lat: 50, lon: -5 }, undefined, net, 1)).resolves.toHaveLength(1);
    expect(asked[2]).toBe('/api/weather?lat=50.00&lon=-5.00');
  });

  it('puts the second service’s gusts on the forecast’s hours', () => {
    const at = (h: number) => (T0 + h * 3600000) / 1000;
    // A gust figure is the strongest of the hour just gone: the one stamped 10:00 belongs to the hour from 9.
    const known = readGusts({ hourly: { time: [at(0), at(1), at(2), at(3), at(4), at(5), at(6), at(7), at(8)], wind_gusts_10m: [30, 12, 14, null, 9, 9, 9, 22, 9], precipitation_probability: [90, 10, 35, null, 0, 0, 80, 0, 0] } });
    expect(known.size).toBe(8);
    const got = withGusts(hours([[0, 8, 6, 0, 'cloudy'], [1, 8, 6, 0, 'cloudy'], [2, 8, 6, 0, 'cloudy'], [3, 8, 15, 0, 'cloudy', true]]), known);
    // Hour by hour; none where the service gave none; and a six-hour period takes the strongest within it
    // (never less than the steady wind, since the two come from different models).
    expect(got.map((h) => h.gust)).toEqual([12, 14, undefined, 22]);
    // The chance of rain goes the same way: the likeliest hour of a long period stands for it.
    expect(got.map((h) => h.chance)).toEqual([10, 35, undefined, 80]);
    expect(withGusts(hours([[3, 8, 25, 0, 'cloudy', true]]), known)[0].gust).toBe(25);
    const o = outlook(got, T0, 120)!;
    expect(o.line).toBe('Cloudy, 8°, feeling like 5° in the wind. A fresh breeze, 15 mph from the west, gusting 30 mph.');
    // Dry on the forecast, yet a fair chance of a shower: it says so. A small chance is not worth a word.
    expect(o.wet).toBe('Dry on the forecast, but a 40% chance of a shower.');
    expect(o.chance).toBe(35);
    expect(outlook(got, T0, 50)!.wet).toBe('Dry.');
    // Rain forecast: how sure.
    const wetDay = withGusts(hours([[0, 8, 6, 1.2, 'rain'], [1, 8, 6, 1.5, 'rain']]), readGusts({ hourly: { time: [at(1), at(2)], wind_gusts_10m: [8, 8], precipitation_probability: [70, 95] } }));
    expect(outlook(wetDay, T0, 120)!.wet).toMatch(/^Rain for most of it \(about \d mm\)\. All but certain in the likeliest hour\.$/);
    expect(outlook(wetDay, T0, 50)!.wet).toMatch(/A 70% chance in the likeliest hour\.$/);
    // Without the second service nothing is said of chances.
    expect(outlook(hours([[0, 8, 6, 1.2, 'rain']]), T0, 50)!.chance).toBeNull();
    // A reply that is not a forecast gives nothing, and the hours are left as they were.
    expect(readGusts({ error: true }).size).toBe(0);
    const plain = hours([[0, 8, 6, 0, 'cloudy']]);
    expect(withGusts(plain, new Map())).toBe(plain);
    expect(withGusts(plain, null)).toBe(plain);
  });

  it('gives the top of a hill its own forecast only when it is well above the start', () => {
    expect(highPoint({ dist: [0, 2000, 4000], ele: [150, 930, 150] })).toEqual({ dist: 2000, ele: 930, start: 150 });
    expect(highPoint({ dist: [0, 2000, 4000], ele: [150, 330, 150] })).toBeNull();
    expect(highPoint({ dist: [0, 2000], ele: [20, 290] })).toBeNull();
    expect(highPoint(null)).toBeNull();
    const up = outlook(hours([[0, 1, 14, 0, 'cloudy', false, -6]]), T0, 60)!;
    expect(topLine(up, 931, 'km')).toBe('At the highest point (about 930 m): 1°, feeling like −6°, wind 30 mph.');
    expect(topLine(up, 931, 'mi')).toBe('At the highest point (about 3100 ft): 1°, feeling like −6°, wind 30 mph.');
    const blowy = outlook(full([[0, 1, 14, 0, 'cloudy', 24]]), T0, 60)!;
    expect(topLine(blowy, 931, 'km')).toMatch(/wind 30 mph, gusting 55 mph\.$/);
  });
});

describe('a photograph of a place', () => {
  afterEach(() => vi.unstubAllGlobals());
  const summary = (thumb: string) => ({
    type: 'standard',
    extract: 'Malham Cove is a large curved limestone formation.',
    content_urls: { mobile: { page: 'https://en.m.wikipedia.org/wiki/Malham_Cove' } },
    thumbnail: { source: thumb, width: 330, height: 220 },
    originalimage: { source: 'x', width: 4898, height: 3265 },
  });

  it('comes with the article, at a size for a phone, with who took it', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      if (url.includes('/page/summary/'))
        return reply(summary('https://upload.wikimedia.org/wikipedia/commons/thumb/9/9f/Malham_Cove%2C_Yorkshire.jpg/330px-Malham_Cove%2C_Yorkshire.jpg?utm_source=x'));
      return reply({ query: { pages: { '-1': { imageinfo: [{ extmetadata: { Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:J">Jane &amp; Co</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] } } } });
    });
    const a = await readAbout({ id: 'photo1', kind: 'feature', lat: 54.07, lon: -2.16, name: 'Malham Cove', info: { wikipedia: 'en:Malham Cove' } });
    expect(a!.image).toEqual({
      src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9f/Malham_Cove%2C_Yorkshire.jpg/500px-Malham_Cove%2C_Yorkshire.jpg',
      w: 500,
      h: 333,
      page: 'https://commons.wikimedia.org/wiki/File:Malham_Cove%2C_Yorkshire.jpg',
      credit: 'Jane & Co, CC BY-SA 4.0',
    });
    expect(asked[1]).toContain('titles=File%3AMalham%20Cove%2C%20Yorkshire.jpg');
  });

  it('is shown without a name when the credit cannot be read, and not at all unless it is free to use', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('/page/summary/') ? reply(summary('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cove.jpg/330px-Cove.jpg')) : reply({}, 500),
    );
    const a = await readAbout({ id: 'photo2', kind: 'feature', lat: 54.07, lon: -2.16, name: 'Cove', info: { wikipedia: 'en:Cove' } });
    expect(a!.image).toMatchObject({ src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cove.jpg/500px-Cove.jpg', page: 'https://commons.wikimedia.org/wiki/File:Cove.jpg' });
    expect(a!.image!.credit).toBeUndefined();
    // A picture kept on Wikipedia itself is there under "fair use", which does not stretch to this app.
    vi.stubGlobal('fetch', async () => reply(summary('https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Logo.png/330px-Logo.png')));
    const b = await readAbout({ id: 'photo3', kind: 'attraction', lat: 54, lon: -2, name: 'Logo', info: { wikipedia: 'en:Logo' } });
    expect(b!.text).toMatch(/limestone/);
    expect(b!.image).toBeUndefined();
  });
});

describe('what the walker is after', () => {
  const walk = (scenic: Partial<{ coast: number; water: number; wood: number }>, highlights: Partial<Highlight>[] = []) => ({
    stats: { length: 10000, scenic: { coast: 0, water: 0, wood: 0, ...scenic } },
    highlights: highlights.map((h, i) => ({ id: `h${i}`, lat: 0, lon: 0, at: 5000, ...h }) as Highlight),
  });

  it('is measured: water and woods by how much of the walk, summits and old places by what they are', () => {
    expect(likedBy('water', walk({ water: 4500 }))).toBe(1);
    expect(likedBy('water', walk({ water: 900, coast: 900 }))).toBeCloseTo(0.4);
    expect(likedBy('water', walk({}, [{ kind: 'waterfall', name: 'High Force' }]))).toBeCloseTo(0.25);
    expect(likedBy('woods', walk({ wood: 2250 }))).toBeCloseTo(0.5);
    // A summit that stands clear of its neighbours counts in full; a shoulder on the way up does not count at all.
    expect(likedBy('summit', walk({}, [{ kind: 'peak', name: 'Great Gable', dominance: 3200 }]))).toBe(1);
    expect(likedBy('summit', walk({}, [{ kind: 'peak', name: 'Latrigg', dominance: 900 }]))).toBeCloseTo(0.72);
    expect(likedBy('summit', walk({}, [{ kind: 'peak', name: 'A shoulder', dominance: 150 }]))).toBe(0);
    expect(likedBy('summit', walk({}, [{ kind: 'viewpoint', name: 'A view' }]))).toBe(0);
    // A castle is history; so is a stone circle the map has only as a named spot. A war memorial is not a destination.
    expect(likedBy('history', walk({}, [{ kind: 'historic', sub: 'castle', name: 'A castle' }]))).toBeGreaterThan(0.5);
    expect(likedBy('history', walk({}, [{ kind: 'place', place: 'locality', name: 'Stone Circle', info: { wikipedia: 'en:Stone Circle', 'historic:period': 'neolithic' } }]))).toBeGreaterThan(0.5);
    expect(likedBy('history', walk({}, [{ kind: 'historic', sub: 'memorial', name: 'War Memorial' }]))).toBe(0);
  });

  it('with a dog along, passes over a stop that says no dogs and leans to one that welcomes them', () => {
    const depart = new Date('2027-01-05T10:00:00Z');
    const pub = (name: string, at: number, dogs?: boolean): Highlight => ({ id: name, kind: 'pub', name, lat: 0, lon: 0, at, ...(dogs === undefined ? {} : { dogs }) });
    const list = [pub('The Halfway', 5500, false), pub('The Dog and Duck', 6600, true), pub('The Plough', 4900)];
    expect(pickRefreshment(list, 10000, 150, depart, false, 'pub')?.name).toBe('The Halfway');
    expect(pickRefreshment(list, 10000, 150, depart, false, 'pub', true)?.name).toBe('The Dog and Duck');
    expect(pickRefreshment([list[0], list[2]], 10000, 150, depart, false, 'pub', true)?.name).toBe('The Plough');
    expect(pickRefreshment([list[0]], 10000, 150, depart, false, 'pub', true)).toBeNull();
  });
});

describe('open access land', () => {
  it('is asked for a view at a time, and not again while the view stays inside it', async () => {
    const asked: URL[] = [];
    const net = (async (url: string) => {
      asked.push(new URL(url));
      return reply({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { OBJECTID: 1 }, geometry: { type: 'Polygon', coordinates: [] } }] });
    }) as unknown as typeof fetch;
    const view = { south: 54.0, north: 54.1, west: -2.2, east: -2.1 };
    const land = await accessLand(view, 12, net);
    expect(land.features).toHaveLength(1);
    expect(asked[0].searchParams.get('geometry')).toBe('-2.2400,53.9600,-2.0600,54.1400');
    expect(asked[0].searchParams.get('f')).toBe('geojson');
    // Panning a little, or zooming in, uses what is in hand; moving away asks again.
    await accessLand({ south: 54.02, north: 54.12, west: -2.18, east: -2.08 }, 13, net);
    expect(asked).toHaveLength(1);
    await accessLand({ south: 54.3, north: 54.4, west: -2.2, east: -2.1 }, 12, net);
    expect(asked).toHaveLength(2);
    const down = (async () => reply({ error: { code: 500 } })) as unknown as typeof fetch;
    await expect(accessLand({ south: 51, north: 51.1, west: -1, east: -0.9 }, 12, down)).rejects.toThrow();
  });
});

describe('saying when', () => {
  it('uses the words a walker would', () => {
    const now = new Date(2027, 0, 5, 10, 0);
    expect(fmtWhen(new Date(2027, 0, 5, 10, 4), now)).toBe('Now');
    expect(fmtWhen(new Date(2027, 0, 5, 14, 30), now)).toBe('Today 14:30');
    expect(fmtWhen(new Date(2027, 0, 6, 9, 0), now)).toBe('Tomorrow 09:00');
    expect(fmtWhen(new Date(2027, 0, 9, 9, 0), now)).toBe('Sat 9 Jan 09:00');
  });
});

describe('symbols for public transport', () => {
  it('tells a bus from a train from a tram', () => {
    expect(['BUS', 'COACH', 'RAIL', 'REGIONAL_RAIL', 'HIGHSPEED_RAIL', 'SUBURBAN', 'LONG_DISTANCE', 'TRAM', 'SUBWAY', 'METRO', 'FERRY', 'AERIAL_LIFT', 'FUNICULAR', 'OTHER', undefined].map(rideKind)).toEqual([
      'bus', 'bus', 'train', 'train', 'train', 'train', 'train', 'tram', 'metro', 'metro', 'ferry', 'cable', 'cable', 'bus', 'bus',
    ]);
    // Every kind has a drawing of its own, and a name to be read out.
    const drawn = (Object.keys(RIDE_NAME) as (keyof typeof RIDE_NAME)[]).map(rideSvg);
    expect(new Set(drawn).size).toBe(6);
    for (const svg of drawn) expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 24 24"[^>]*>.+<\/svg>$/);
  });
});

describe('what is worth saying about a place', () => {
  it('leaves out a line that only repeats the kind of place and where it is', () => {
    for (const dull of ['pub in Leeds', 'Pub in Leeds, West Yorkshire, England.', 'village in North Yorkshire, England, UK', 'Grade II listed building in Malham', 'church', 'human settlement in United Kingdom', 'mountain in the Lake District'])
      expect(saysNothing(dull), dull).toBe(true);
    for (const worth of [
      'pub in Leeds, opened in 1715',
      'waterfall in the Yorkshire Dales, 21 m high',
      'Bronze Age stone circle near Keswick',
      'limestone gorge in North Yorkshire',
      'Barn extant in mid-C19th',
      'A ruined abbey. It was founded by the Cistercians.',
      'birthplace of William Wordsworth',
    ])
      expect(saysNothing(worth), worth).toBe(false);
  });
});

describe('why this walk', () => {
  const walk = (over: Partial<RouteResult>): RouteResult =>
    ({
      id: over.title ?? 'w',
      title: 'A walk',
      shape: 'loop',
      coords: [],
      length: 10000,
      minutes: 150,
      ascent: 300,
      descent: 300,
      profile: null,
      byKind: { path: 7000, track: 1000, lane: 2000, road: 0 },
      rightOfWay: 8000,
      unverified: 0,
      demanding: 0,
      repeated: 0,
      trails: [],
      scenic: { water: 0, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 },
      highlights: [],
      start: { lat: 54, lon: -3 },
      end: { lat: 54, lon: -3 },
      ...over,
    }) as RouteResult;
  const place = (name: string, kind: string, at: number, more: object = {}) => ({ id: name, name, kind, at, lat: 54, lon: -3, ...more }) as Highlight;

  it('says where a walk goes, what it is like, and what it passes', () => {
    const hl = [
      place('Great Top', 'peak', 4000, { dominance: 4000, info: { wikipedia: 'en:Great Top' } }),
      place('High Force', 'waterfall', 7000, { info: { wikipedia: 'en:High Force' } }),
      place('Old Mill', 'historic', 8500, { sub: 'watermill' }),
      place('The Plough', 'pub', 6200),
      place('War Memorial', 'historic', 9000, { sub: 'memorial' }),
    ];
    const r = walk({ highlights: hl, scenic: { water: 3200, coast: 0, wood: 4600, open: 0, grim: 0, loud: 0 }, waters: [{ name: 'River Esk', length: 1500 }], trails: [{ name: 'Esk Valley Walk', length: 4500 }], refreshment: hl[3] });
    expect(whyWalk(r, { highlights: hl }, [r])).toBe(
      "A hilly walk over the top of Great Top and to High Force. About half of it is through woodland, with a stretch beside the River Esk, and it's mostly on paths. About half of it follows the Esk Valley Walk. You also pass Old Mill. The Plough is about two-thirds of the way round, for a break.",
    );
  });

  it('says what a hill-walker would say of a summit first: that it is a Munro, or the top of its county', () => {
    const peak = (name: string, at: number, lat: number, lon: number, ele: number) => place(name, 'peak', at, { lat, lon, ele, dominance: 4000, info: { wikipedia: `en:${name}` } });
    const lead = (hl: Highlight[]) => {
      const r = walk({ highlights: hl });
      return whyWalk(r, { highlights: hl }, [r]).split('. ')[0];
    };
    expect(lead([peak('Ben Lomond', 5000, 56.19, -4.633, 974)])).toBe('A hilly walk over the top of Ben Lomond, a Munro');
    expect(lead([peak('Ben Ledi', 5000, 56.259, -4.323, 879)])).toBe('A hilly walk over the top of Ben Ledi, a Corbett');
    expect(lead([peak('Leith Hill', 5000, 51.1763, -0.3707, 294)])).toBe('A hilly walk over the top of Leith Hill, the highest point in Surrey');
    expect(lead([peak('Scafell Pike', 5000, 54.4542, -3.2115, 978)])).toBe('A hilly walk over the top of Scafell Pike, the highest mountain in England');
    expect(lead([peak('Beinn Ghlas', 3500, 56.535, -4.237, 1103), peak('Ben Lawers', 6000, 56.545, -4.221, 1214)])).toBe('A hilly walk over the top of Beinn Ghlas and Ben Lawers, both Munros');
    // One of two: it is said of the one it is true of.
    expect(lead([peak('Ben Lomond', 3500, 56.19, -4.633, 974), peak('Ptarmigan', 6500, 56.2, -4.65, 731)])).toBe('A hilly walk over the top of Ben Lomond and Ptarmigan: Ben Lomond is a Munro');
    expect(lead([peak('Great Top', 5000, 54, -3, 600)])).toBe('A hilly walk over the top of Great Top');
  });

  it('falls back on the river or the lake when there is no one place to go to, and owns up to road', () => {
    const river = walk({ waters: [{ name: 'River Wharfe', length: 4600 }], scenic: { water: 4600, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 }, byKind: { path: 3000, track: 0, lane: 6000, road: 1000 } });
    expect(whyWalk(river, { highlights: [] }, [river])).toBe("A hilly walk that follows the River Wharfe for about half of the way. There aren't many paths here, so a lot of it is on lanes and streets. One stretch is along a busier road.");
    const lake = walk({ waters: [{ name: 'Buttermere', length: 6000 }], byKind: { path: 9500, track: 0, lane: 500, road: 0 } });
    expect(whyWalk(lake, { highlights: [], how: 'round a lake' }, [lake])).toBe("A hilly walk right round Buttermere. It's on paths nearly all the way.");
    const oneWay = walk({ shape: 'linear', endStop: { name: 'Hope Station', lat: 53, lon: -1 }, atFinish: [{ ...place('Station Café', 'cafe', 0), dist: 50 }] as never });
    expect(whyWalk(oneWay, { highlights: [] }, [oneWay])).toBe("A hilly walk mostly on paths. It's one way: you finish at Hope Station and ride back. There's somewhere to eat or drink at the finish.");
    // A ride that stops short of the start is still a ride back, and the walk from it is owned up to.
    const short = { ...oneWay, transit: { day: '2027-01-05', services: [{ label: 'Train', journeys: [{ walkAfter: 19 }] }] } } as never as RouteResult;
    expect(whyWalk(short, { highlights: [] }, [short])).toContain("It's one way: you finish at Hope Station and ride back, to about 20 minutes' walk from where you started.");
    const close = { ...oneWay, transit: { day: '2027-01-05', services: [{ label: 'Train', journeys: [{ walkAfter: 4 }] }] } } as never as RouteResult;
    expect(whyWalk(close, { highlights: [] }, [close])).toContain("It's one way: you finish at Hope Station and ride back. ");
  });

  it('says how a walk stands among the others, and whether it has what was asked for', () => {
    const flat = walk({ title: 'flat', ascent: 60, scenic: { water: 5000, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 }, waters: [{ name: 'Mill Pond', length: 800 }] });
    const steep = walk({ title: 'steep', ascent: 700, byKind: { path: 9800, track: 0, lane: 200, road: 0 } });
    const middling = walk({ title: 'middling', ascent: 320 });
    const set = [flat, steep, middling];
    expect(whyWalk(flat, { highlights: [], likes: ['water'] }, set)).toBe(
      'A flat walk mostly on paths. About half of it is beside Mill Pond. The gentlest of the three walks found here, with the most time by water.',
    );
    expect(whyWalk(steep, { highlights: [], likes: ['water', 'summit'] }, set)).toBe(
      "It's light on the water and summit you asked for, but nothing of this length from here has more. A hilly walk on paths nearly all the way. The hilliest and the most off-road of the three walks found here.",
    );
    expect(whyWalk(middling, { highlights: [] }, set)).toBe('A hilly walk mostly on paths.');
  });
  it('answers a wish by describing it, without remarking that it was asked for', () => {
    const top = place('Great Top', 'peak', 5000, { dominance: 2500, info: { wikipedia: 'en:Great Top' } });
    const r = walk({ highlights: [top], scenic: { water: 3000, coast: 0, wood: 4500, open: 0, grim: 0, loud: 0 }, waters: [{ name: 'Great Beck', length: 1200 }] });
    const text = whyWalk(r, { highlights: [top], likes: ['summit', 'water'] }, [r]);
    expect(text).toBe("A hilly walk over the top of Great Top. About half of it is through woodland, with a stretch beside Great Beck. It's mostly on paths.");
    expect(text).not.toMatch(/asked/);
  });

  it('leads with what kind of outing it is', () => {
    const canal = walk({ ascent: 10, waters: [{ name: 'Leeds and Liverpool Canal', length: 8800 }], scenic: { water: 8800, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 }, byKind: { path: 9600, track: 0, lane: 400, road: 0 } });
    expect(whyWalk(canal, { highlights: [] }, [canal])).toBe("A flat towpath walk along the Leeds and Liverpool Canal nearly all the way. It's on paths nearly all the way.");
    const river = walk({ ascent: 100, waters: [{ name: 'River Dee', length: 6500 }], scenic: { water: 6500, coast: 0, wood: 0, open: 0, grim: 0, loud: 0 } });
    expect(whyWalk(river, { highlights: [] }, [river])).toMatch(/^A gentle riverside walk along the River Dee most of the way\. /);
    // With no one place to go to and no water to follow, the country is the point.
    const woods = walk({ ascent: 100, scenic: { water: 0, coast: 0, wood: 6000, open: 2500, grim: 0, loud: 0 } });
    expect(whyWalk(woods, { highlights: [] }, [woods])).toBe("A gentle walk through woodland, with some open country. It's mostly on paths.");
    const mixed = walk({ ascent: 100, scenic: { water: 0, coast: 0, wood: 3000, open: 2500, grim: 0, loud: 0 } });
    expect(whyWalk(mixed, { highlights: [] }, [mixed])).toMatch(/^A gentle walk through a mix of woodland and open country\. /);
    // A viewpoint on a level walk is gone to, not up to; a lake miles long is reached at its shore.
    const crag = place("Friar's Crag", 'viewpoint', 5000, { info: { wikipedia: "en:Friar's Crag" } });
    const level = walk({ ascent: 50, highlights: [crag] });
    expect(whyWalk(level, { highlights: [crag] }, [level])).toMatch(/^A flat walk to the viewpoint at Friar's Crag\. /);
    const steep = walk({ ascent: 450, highlights: [crag] });
    expect(whyWalk(steep, { highlights: [crag] }, [steep])).toMatch(/^A hilly walk up to the viewpoint at Friar's Crag\. /);
    const mere = place('Windermere', 'water', 6000, { info: { wikipedia: 'en:Windermere' }, box: [54.27, -2.96, 54.42, -2.9] });
    const shore = walk({ ascent: 100, highlights: [mere] });
    expect(whyWalk(shore, { highlights: [mere] }, [shore])).toMatch(/^A gentle walk to the shore of Windermere\. /);
  });

  it('names the country a walk crosses', () => {
    expect(acrossLand('Epsom Downs')).toBe('over Epsom Downs');
    expect(acrossLand('Epsom Common')).toBe('across Epsom Common');
    expect(acrossLand('Horton Country Park')).toBe('through Horton Country Park');
    expect(acrossLand('The New Forest')).toBe('through the New Forest');
    const downs = walk({ ascent: 100, lands: [{ name: 'Epsom Downs', length: 4500 }], scenic: { water: 0, coast: 0, wood: 0, open: 5000, grim: 0, loud: 0 } });
    expect(whyWalk(downs, { highlights: [] }, [downs])).toBe("A gentle walk over Epsom Downs. It's mostly on paths.");
    const two = walk({ ascent: 20, lands: [{ name: 'Epsom Common', length: 3500 }, { name: 'Ashtead Common', length: 2600 }, { name: 'Round Wood', length: 500 }] });
    expect(whyWalk(two, { highlights: [] }, [two])).toMatch(/^A flat walk across Epsom Common and Ashtead Common\. /);
    const mixed = walk({ ascent: 20, lands: [{ name: 'Epsom Common', length: 3500 }, { name: 'Horton Country Park', length: 2600 }] });
    expect(whyWalk(mixed, { highlights: [] }, [mixed])).toMatch(/^A flat walk across Epsom Common and through Horton Country Park\. /);
    // Where the walk is for somewhere else, the country is still said, after it.
    const top = place('Great Top', 'peak', 5000, { dominance: 4000, info: { wikipedia: 'en:Great Top' } });
    const both = walk({ highlights: [top], lands: [{ name: 'Ilkley Moor', length: 4500 }] });
    expect(whyWalk(both, { highlights: [top] }, [both])).toBe("A hilly walk over the top of Great Top. About half of it is over Ilkley Moor, and it's mostly on paths.");
    // A corner of a park crossed on the way is not what the walk is.
    const corner = walk({ ascent: 100, lands: [{ name: 'Nonsuch Park', length: 900 }] });
    expect(whyWalk(corner, { highlights: [] }, [corner])).not.toMatch(/Nonsuch/);
  });

  it('says where the climbing comes', () => {
    // Level, then one long pull, then level: and the same hill met as three smaller ones.
    const dist = Array.from({ length: 101 }, (_, i) => i * 100);
    const onePull = dist.map((d) => 100 + Math.max(0, Math.min(300, (d - 1000) / 10)));
    expect(mainClimb({ dist, ele: onePull })).toEqual({ gain: 300, total: 300, from: 1000, to: 4000 });
    const saw = dist.map((d) => 100 + 100 * Math.abs(((d / 1000) % 2) - 1));
    expect(mainClimb({ dist, ele: saw })).toMatchObject({ gain: 100, total: 500 });
    // A dip of a few metres on the way up does not make two climbs of it.
    const dipped = onePull.map((e, i) => (i === 25 ? e - 8 : e));
    expect(mainClimb({ dist, ele: dipped })).toMatchObject({ gain: 300, from: 1000, to: 4000 });
    expect(mainClimb({ dist, ele: dist.map(() => 50) })).toBeNull();

    const top = place('Great Top', 'peak', 4000, { dominance: 4000, info: { wikipedia: 'en:Great Top' } });
    const knoll = place('Low Knoll', 'viewpoint', 4050);
    const early = walk({ ascent: 300, profile: { dist, ele: onePull }, highlights: [knoll] });
    expect(whyWalk(early, { highlights: [knoll] }, [early])).toContain('The main climb comes early, up to Low Knoll.');
    // A top the walk has already been said to go over is not named again.
    const over = walk({ ascent: 300, profile: { dist, ele: onePull }, highlights: [top] });
    expect(whyWalk(over, { highlights: [top] }, [over])).toMatch(/over the top of Great Top\. The main climb comes early\. /);
    const late = walk({ ascent: 300, profile: { dist, ele: dist.map((d) => 100 + Math.max(0, Math.min(300, (d - 6500) / 10))) } });
    expect(whyWalk(late, { highlights: [] }, [late])).toContain('The main climb comes near the end.');
    const stages = walk({ ascent: 500, profile: { dist, ele: saw } });
    expect(whyWalk(stages, { highlights: [] }, [stages])).toContain('The climbing comes in stages.');
    // A walk with no climb worth planning round says nothing of it.
    const gentle = walk({ ascent: 100, profile: { dist, ele: dist.map((d) => 100 + d / 100) } });
    expect(whyWalk(gentle, { highlights: [] }, [gentle])).not.toMatch(/climb/);
  });

  it('names what is worth passing, and leaves out what is only on the map', () => {
    const hl = [
      place('Kirkstall Abbey (Ruins)', 'historic', 3000, { sub: 'ruins', info: { wikipedia: 'en:Kirkstall Abbey' } }),
      place('River Aire', 'water', 4000, { info: { wikipedia: 'en:River Aire' }, box: [53.8, -1.7, 53.83, -1.6] }),
      place('Photo Post #1', 'attraction', 5000, { info: { wikipedia: 'en:x' } }),
      place('Radius Bench', 'attraction', 6000, { info: { wikipedia: 'en:y' } }),
    ];
    const r = walk({ ascent: 100, highlights: hl, trails: [{ name: 'Ranmore Circular (SCC)', length: 5000 }] });
    const text = whyWalk(r, { highlights: [] }, [r]);
    expect(text).toContain('You pass Kirkstall Abbey.');
    expect(text).toContain('About half of it follows the Ranmore Circular.');
    expect(text).not.toMatch(/River Aire|Photo Post|Bench|\(/);
  });

  it('advises which end of a one-way walk to ride at', () => {
    const at = (hm: string) => `2027-01-05T${hm}:00Z`;
    const clock = (iso: string) => iso.slice(11, 16);
    const service = (times: string[], headway?: { lo: number; hi: number }): TransitInfo =>
      ({ day: '2027-01-05', services: [{ label: 'Bus 555', journeys: times.map((t) => ({ depart: at(t), firstRide: at(t) })), headway }] }) as never;
    const r = walk({ shape: 'linear', ascent: 300, descent: 320 });
    const often = service(['09:00', '09:20', '09:40', '13:00', '13:20', '13:40', '14:00', '18:40'], { lo: 20, hi: 20 });
    // A frequent service is left for the end.
    expect(rideAdvice(r, often, at('13:10'), clock)).toEqual({ rideFirst: false, text: 'Walk first and ride back. Bus 555 runs every 20 minutes until 18:40, so there is no need to time the walk.' });
    // A sparse one is taken first.
    const sparse = service(['08:10', '10:10', '12:10', '14:10', '16:10', '18:10'], { lo: 120, hi: 120 });
    expect(rideAdvice(r, sparse, at('13:10'), clock)).toEqual({
      rideFirst: true,
      text: 'Ride first. Bus 555 runs only about every 2 hours, so take it out at a time you know and walk back at your own pace, with no wait and nothing to miss at the end.',
    });
    // So is one whose last departure is close to the finish, or already gone.
    expect(rideAdvice(r, often, at('18:05'), clock)?.text).toBe('Ride first. The last ride back leaves at 18:40, only about 35 minutes after you would finish. Taking Bus 555 out and walking back leaves nothing to miss.');
    expect(rideAdvice(r, often, at('19:30'), clock)?.text).toBe('Ride first. Nothing runs back after about 19:30, when you would finish, so take Bus 555 out at the start and walk back.');
    // The lie of the land is mentioned where it tells.
    const down = walk({ shape: 'linear', ascent: 100, descent: 420 });
    expect(rideAdvice(down, often, at('13:10'), clock)?.text).toMatch(/no need to time the walk\. This way it is downhill overall, too\.$/);
    expect(rideAdvice(down, sparse, at('13:10'), clock)?.text).toMatch(/Walking back is uphill overall, though\.$/);
    // A day too full to have been read to its end is not said to have a last bus.
    expect(rideAdvice(r, { ...often, partial: true }, at('19:30'), clock)?.text).toBe('Walk first and ride back. Bus 555 runs every 20 minutes, so there is no need to time the walk.');
    // Nothing known, nothing said.
    expect(rideAdvice(r, null, at('13:10'), clock)).toBeNull();
    expect(rideAdvice(r, { day: '2027-01-05', services: [] }, at('13:10'), clock)).toBeNull();
  });
});
