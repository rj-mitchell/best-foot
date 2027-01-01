import { describe, expect, it } from 'vitest';
import { gradeOf, hardestStretch } from '../src/engine/elevation';
import { openAt, parseHours, weekOf } from '../src/engine/hours';
import { parseOverpass } from '../src/engine/osm';
import { pickRefreshment } from '../src/engine/planner';
import { generateLinear, generateLoops, type Highlight } from '../src/engine/suggest';
import { sunTimes } from '../src/engine/sun';
import { loadGraph } from './helpers';

const KESWICK = { lat: 54.6006, lon: -3.1378 };
// 5 January 2027 is a Tuesday; 10 January a Sunday.
const at = (iso: string) => new Date(iso);

describe('opening hours', () => {
  it('sets out the week in words, days with the same hours together', () => {
    const june = new Date('2027-06-05T10:00:00Z');
    expect(weekOf('Mo-Th 12:00-23:00; Fr,Sa 12:00-00:00; Su 12:00-22:30', june)).toEqual({
      lines: [
        { days: 'Mon to Thu', times: 'noon to 11pm' },
        { days: 'Fri, Sat', times: 'noon to midnight' },
        { days: 'Sun', times: 'noon to 10.30pm' },
      ],
      seasonal: false,
    });
    expect(weekOf('Mo-Su 12:00-15:00,18:00-23:00; Tu off', june)!.lines).toEqual([
      { days: 'Mon', times: 'noon to 3pm, 6pm to 11pm' },
      { days: 'Tue', times: 'closed' },
      { days: 'Wed to Sun', times: 'noon to 3pm, 6pm to 11pm' },
    ]);
    expect(weekOf('24/7', june)!.lines).toEqual([{ days: 'Every day', times: 'all day' }]);
    // A tea room that keeps summer hours: this month's are given, and said to be this month's.
    const winter = weekOf('Apr-Oct 10:00-17:00; Nov-Mar Sa,Su 10:00-16:00', new Date('2027-01-09T10:00:00Z'))!;
    expect(winter.seasonal).toBe(true);
    expect(winter.lines).toEqual([
      { days: 'Mon to Fri', times: 'closed' },
      { days: 'Sat, Sun', times: '10am to 4pm' },
    ]);
    expect(weekOf('sunrise-sunset', june)).toBeNull();
    expect(weekOf(undefined, june)).toBeNull();
  });

  it('reads weekday ranges and says when a place closes', () => {
    const h = 'Mo-Fr 11:00-23:00; Sa,Su 10:00-22:30';
    expect(openAt(h, at('2027-01-05T12:00Z'))).toEqual({ open: true, until: '23:00' });
    expect(openAt(h, at('2027-01-05T09:00Z'))).toEqual({ open: false, opens: '11:00' });
    expect(openAt(h, at('2027-01-10T22:00Z'))).toEqual({ open: true, until: '22:30' });
  });

  it('handles split sessions, closed days and later rules overriding earlier ones', () => {
    const h = 'Mo-Su 12:00-15:00,18:00-23:00; Tu off';
    expect(openAt(h, at('2027-01-05T13:00Z'))).toEqual({ open: false, opens: 'Wed 12:00' });
    expect(openAt(h, at('2027-01-06T16:00Z'))).toEqual({ open: false, opens: '18:00' });
    expect(openAt('12:00-14:30; 18:00-23:00', at('2027-01-05T13:00Z'))?.open).toBe(true);
    expect(openAt('12:00-14:30; 18:00-23:00', at('2027-01-05T19:00Z'))?.open).toBe(true);
    expect(openAt('Mo-Fr 09:00-17:00, Sa 10:00-14:00', at('2027-01-09T11:00Z'))).toEqual({ open: true, until: '14:00' });
  });

  it('knows about seasons, late nights and round-the-clock opening', () => {
    const seasonal = 'Apr-Oct 10:00-17:00; Nov-Mar Sa,Su 10:00-16:00';
    expect(openAt(seasonal, at('2027-01-05T12:00Z'))).toEqual({ open: false, opens: 'Sat 10:00' });
    // British Summer Time: 11:00 UTC is midday.
    expect(openAt(seasonal, at('2027-07-05T11:00Z'))).toEqual({ open: true, until: '17:00' });
    expect(openAt('Fr,Sa 11:00-01:00', at('2027-01-10T00:30Z'))).toEqual({ open: true, until: '01:00' });
    expect(openAt('24/7', at('2027-01-05T03:00Z'))).toEqual({ open: true });
  });

  it('uses UK clock time in summer', () => {
    // 16:30 UTC in July is 17:30 in the UK: just closed.
    expect(openAt('Mo-Su 10:00-17:00', at('2027-07-05T16:30Z'))?.open).toBe(false);
  });

  it('ignores public-holiday rules and gives up on syntax it cannot read', () => {
    expect(openAt('Mo-Sa 08:00-18:00; Su,PH 10:00-16:00', at('2027-01-10T10:30Z'))).toEqual({ open: true, until: '16:00' });
    expect(openAt('Mo-Su 09:00-17:00; PH off', at('2027-01-05T10:00Z'))?.open).toBe(true);
    expect(parseHours('sunrise-sunset')).toBeNull();
    expect(parseHours('Mo-Fr 09:00-17:00 "by appointment"')).toBeNull();
    expect(parseHours('Dec 25 off')).toBeNull();
    expect(openAt(undefined, at('2027-01-05T10:00Z'))).toBeNull();
  });
});

describe('daylight', () => {
  const minutes = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();
  it('gives sunrise and sunset to within a few minutes', () => {
    const june = sunTimes(51.5, -0.13, '2027-06-21')!;
    expect(Math.abs(minutes(june.sunrise) - (3 * 60 + 43))).toBeLessThan(5);
    expect(Math.abs(minutes(june.sunset) - (20 * 60 + 21))).toBeLessThan(5);
    const dec = sunTimes(51.5, -0.13, '2027-12-21')!;
    expect(Math.abs(minutes(dec.sunrise) - (8 * 60 + 4))).toBeLessThan(5);
    expect(Math.abs(minutes(dec.sunset) - (15 * 60 + 53))).toBeLessThan(5);
  });
  it('has shorter winter days further north', () => {
    const south = sunTimes(50.1, -5.5, '2027-12-21')!;
    const north = sunTimes(58.6, -3.5, '2027-12-21')!;
    const len = (s: { sunrise: Date; sunset: Date }) => s.sunset.getTime() - s.sunrise.getTime();
    expect(len(north)).toBeLessThan(len(south) - 90 * 60000);
  });
});

describe('difficulty grade', () => {
  it('goes by the climb in each kilometre, not by the length or the climb in all', () => {
    // Length, climb in all, climb in the hardest stretch.
    expect(gradeOf(8000, 90, 40)).toBe('easy');
    expect(gradeOf(10000, 300, 250)).toBe('moderate');
    expect(gradeOf(10000, 450, 280)).toBe('challenging');
    // Long is not hard: a day on the level, and a day over rolling country.
    expect(gradeOf(30000, 150, 40)).toBe('easy');
    expect(gradeOf(30000, 800, 120)).toBe('moderate');
    // The same climb in all is harder packed into fewer kilometres.
    expect(gradeOf(25000, 700, 280)).toBe('moderate');
    expect(gradeOf(11000, 700, 380)).toBe('strenuous');
    // A short pull up a bank is steep, but no mountain.
    expect(gradeOf(2000, 120, 110)).toBe('moderate');
    expect(gradeOf(4000, 250, 230)).toBe('challenging');
  });

  it('is marked up for its hardest stretch, whatever else there is', () => {
    // A mountain: 900 m from the valley to the top, and back.
    expect(gradeOf(13000, 950, 620)).toBe('strenuous');
    // The same mountain with a long level walk in and out is strenuous still.
    expect(gradeOf(30000, 1000, 620)).toBe('strenuous');
    // A smaller fell in a long day.
    expect(gradeOf(28000, 500, 340)).toBe('challenging');
    // Rough, scrambly ground takes a walk up a grade, but does not make a mountain of a hill.
    expect(gradeOf(8000, 90, 40, 800)).toBe('moderate');
    expect(gradeOf(10000, 450, 380, 800)).toBe('challenging');
  });

  it('finds the hardest stretch', () => {
    // A level approach, a hill of 600 m in 5 km, and level again: samples every 500 m.
    const ele = [...Array(20).fill(100), ...Array.from({ length: 10 }, (_, i) => 100 + 60 * (i + 1)), ...Array(20).fill(700)];
    const dist = ele.map((_, i) => i * 500);
    expect(hardestStretch(dist, ele)).toBe(480);
    expect(hardestStretch(dist, ele, 10000)).toBe(600);
    // Rolling country: never more than one rise at a time.
    const rolling = Array.from({ length: 80 }, (_, i) => 100 + 60 * Math.abs((i % 8) - 4) / 4);
    expect(hardestStretch(rolling.map((_, i) => i * 500), rolling)).toBe(60);
    // Downhill all the way, and nothing at all.
    expect(hardestStretch([0, 1000, 2000], [500, 300, 100])).toBe(0);
    expect(hardestStretch([], [])).toBe(0);
  });
});

describe('places to stop', () => {
  it('keeps opening hours and other details for pubs, cafés and shops', () => {
    const area = parseOverpass({
      elements: [
        {
          type: 'node', id: 1, lat: 54.6, lon: -3.1,
          tags: { amenity: 'pub', name: 'The Swan', opening_hours: 'Mo-Su 12:00-23:00', food: 'yes', dog: 'yes', beer_garden: 'yes', website: 'https://example.org/swan' },
        },
        { type: 'node', id: 2, lat: 54.6, lon: -3.1, tags: { amenity: 'cafe' } },
        { type: 'node', id: 3, lat: 54.6, lon: -3.1, tags: { amenity: 'drinking_water' } },
        { type: 'node', id: 4, lat: 54.6, lon: -3.1, tags: { shop: 'convenience', name: 'Village Shop' } },
        { type: 'node', id: 5, lat: 54.6, lon: -3.1, tags: { amenity: 'restaurant', name: 'Members Only', access: 'private' } },
      ],
    });
    expect(area.pois.map((p) => p.kind)).toEqual(['pub', 'tap', 'shop']);
    expect(area.pois[0]).toMatchObject({ name: 'The Swan', hours: 'Mo-Su 12:00-23:00', food: true, dogs: true, outdoor: true, web: 'https://example.org/swan' });
  });

  const hl = (name: string, kind: Highlight['kind'], atM: number, hours?: string): Highlight => ({ id: name, kind, name, lat: 0, lon: 0, at: atM, hours });
  const depart = at('2027-01-05T10:00Z');

  it('picks a stop near the middle that is not known to be closed', () => {
    const list = [
      hl('Too Early Arms', 'pub', 1000),
      hl('Closed Tuesdays', 'pub', 5200, 'We-Su 12:00-23:00'),
      hl('The Halfway House', 'pub', 6000, 'Mo-Su 11:00-23:00'),
      hl('Tea Room', 'cafe', 5000),
      hl('Back in Town', 'pub', 9800),
    ];
    // 10 km at 150 minutes: the Halfway House is reached at about 11:30.
    expect(pickRefreshment(list, 10000, 150, depart, false)?.name).toBe('The Halfway House');
    expect(pickRefreshment(list, 10000, 150, depart, false, 'cafe')?.name).toBe('Tea Room');
    // A one-way walk can end at the pub; a circular one ends where it began, so that does not count.
    expect(pickRefreshment([list[4]], 10000, 150, depart, true, 'pub')?.name).toBe('Back in Town');
    expect(pickRefreshment([list[4]], 10000, 150, depart, false, 'pub')).toBeNull();
    // A pub the map says keeps real ale is worth a little further from the middle, but not a lot further.
    const ale = (name: string, atM: number, info: Record<string, string>): Highlight => ({ ...hl(name, 'pub', atM), info });
    expect(pickRefreshment([hl('The Plain Arms', 'pub', 5500), ale('The Cask', 5900, { real_ale: 'yes' })], 10000, 150, depart, false, 'pub')?.name).toBe('The Cask');
    expect(pickRefreshment([hl('The Plain Arms', 'pub', 5500), ale('The Brewery Tap', 5900, { microbrewery: 'yes' })], 10000, 150, depart, false, 'pub')?.name).toBe('The Brewery Tap');
    expect(pickRefreshment([hl('The Plain Arms', 'pub', 5500), ale('The Keg', 5900, { real_ale: 'no' })], 10000, 150, depart, false, 'pub')?.name).toBe('The Plain Arms');
    expect(pickRefreshment([hl('The Plain Arms', 'pub', 5500), ale('The Far Cask', 7500, { real_ale: 'yes' })], 10000, 150, depart, false, 'pub')?.name).toBe('The Plain Arms');
    // Setting off at 7 in the morning, nothing is open yet except places with unknown hours.
    expect(pickRefreshment(list, 10000, 150, at('2027-01-05T07:00Z'), false, 'pub')).toBeNull();
  });

  it('builds circular walks around a pub when asked', () => {
    const g = loadGraph('keswick');
    const pubs = g.pois.filter((p) => p.kind === 'pub' && p.name);
    expect(pubs.length).toBeGreaterThan(10);
    const s = g.snap(KESWICK)!.vertex;
    const withPub = (cands: ReturnType<typeof generateLoops>) =>
      cands.filter((c) => c.shape !== 'out-and-back' && pickRefreshment(c.highlights, c.stats.length, 150, depart, false, 'pub')).length;
    const plain = withPub(generateLoops(g, s, 10000));
    const asked = withPub(generateLoops(g, s, 10000, { via: pubs }));
    expect(asked).toBeGreaterThan(plain);
    expect(asked).toBeGreaterThanOrEqual(3);
  });

  it('routes one-way walks past a pub on the way to the stop', () => {
    const g = loadGraph('keswick');
    const s = g.snap(KESWICK)!.vertex;
    const stops = [{ name: 'Grange Bridge', lat: 54.5463, lon: -3.1575 }];
    const pubs = g.pois.filter((p) => p.kind === 'pub' && p.name);
    const cands = generateLinear(g, s, 9500, stops, { via: pubs });
    const viaPub = cands.filter((c) => pickRefreshment(c.highlights, c.stats.length, 150, depart, true, 'pub'));
    expect(viaPub.length).toBeGreaterThanOrEqual(1);
    for (const c of viaPub) {
      expect(Math.abs(c.stats.length - 9500) / 9500).toBeLessThan(0.2);
      expect(c.stats.repeated / c.stats.length).toBeLessThanOrEqual(0.15);
    }
  });
});
