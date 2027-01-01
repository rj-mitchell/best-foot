import { createTidePredictor } from '@neaps/tide-predictor';
import { describe, expect, it } from 'vitest';
import file from '../src/ui/tides.json';
import { bySea, crossingNote, nearestGauge, tideLine, tidesFor, turnsAt, type GaugeFile, type Turn } from '../src/ui/tides';

const gauges = file as GaugeFile;
const predictor = createTidePredictor as unknown as Parameters<typeof turnsAt>[4];
const utc = (s: string) => Date.parse(s);
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

describe('tides', () => {
  it('has the gauges of Britain and Ireland, each with its constants', () => {
    expect(gauges.stations.length).toBeGreaterThan(60);
    for (const g of gauges.stations) {
      expect(g.amp).toHaveLength(gauges.names.length);
      expect(g.phase).toHaveLength(gauges.names.length);
      expect(g.mhws).toBeGreaterThan(g.msl);
    }
    expect(gauges.source).toMatch(/TICON-4.*CC BY 4\.0/);
  });

  it('agrees with the official predictions for Dublin to within ten minutes', () => {
    // The Marine Institute's high and low waters for Dublin Port on 10 January 2027 (UTC).
    const official = [
      ['2027-01-10T00:55Z', true],
      ['2027-01-10T06:25Z', false],
      ['2027-01-10T13:00Z', true],
      ['2027-01-10T18:55Z', false],
    ] as const;
    const dublin = gauges.stations.find((g) => g.name === 'Dublin Port')!;
    const turns = turnsAt(dublin, gauges.names, utc('2027-01-10T00:00Z'), utc('2027-01-10T23:00Z'), predictor);
    expect(turns.map((x) => x.high)).toEqual(official.map((o) => o[1]));
    turns.forEach((x, i) => expect(Math.abs(x.t - utc(official[i][0])) / 60000).toBeLessThan(10));
    // Its range that day was 3.2 m, by their figures.
    expect(turns[2].level - turns[3].level).toBeCloseTo(3.23, 0);
  });

  it('speaks only for coast a gauge is near', () => {
    expect(nearestGauge(gauges.stations, { lat: 54.49, lon: -3.6 })?.gauge.name).toBe('Workington'); // St Bees
    expect(nearestGauge(gauges.stations, { lat: 54.49, lon: -0.61 })).toMatchObject({ gauge: { name: 'Whitby' } });
    expect(nearestGauge(gauges.stations, { lat: 52.48, lon: -1.9 })).toBeNull(); // Birmingham
    expect(bySea({ scenic: { coast: 1200 } })).toBe(true);
    expect(bySea({ scenic: { coast: 150 } })).toBe(false);
    expect(bySea({ tidal: 300, scenic: { coast: 0 } })).toBe(true);
    expect(bySea({})).toBe(false);
  });

  it('gives the turns from before setting out to after getting back', async () => {
    const t = await tidesFor({ lat: 54.49, lon: -3.6 }, utc('2027-01-10T10:00Z'), 180);
    expect(t?.gauge).toBe('Workington');
    expect(t!.turns[0].t).toBeLessThan(utc('2027-01-10T10:00Z'));
    expect(t!.turns[t!.turns.length - 1].t).toBeGreaterThanOrEqual(utc('2027-01-10T13:00Z'));
    // High and low water take turns, some six hours apart.
    t!.turns.slice(1).forEach((x, i) => {
      expect(x.high).toBe(!t!.turns[i].high);
      expect((x.t - t!.turns[i].t) / 3600000).toBeGreaterThan(4.5);
      expect((x.t - t!.turns[i].t) / 3600000).toBeLessThan(8);
    });
    expect(await tidesFor({ lat: 52.48, lon: -1.9 }, utc('2027-01-10T10:00Z'), 180)).toBeNull();
  });

  const turns: Turn[] = [
    { t: utc('2027-01-10T06:00Z'), high: false, level: 0.8 },
    { t: utc('2027-01-10T12:10Z'), high: true, level: 8.4, big: true },
    { t: utc('2027-01-10T18:20Z'), high: false, level: 0.9 },
  ];

  it('says what the tide does while the walk is out', () => {
    expect(tideLine(turns, utc('2027-01-10T10:00Z'), utc('2027-01-10T13:00Z'), clock)).toBe('While you are out: high water about 12:10.');
    expect(tideLine(turns, utc('2027-01-10T05:00Z'), utc('2027-01-10T13:00Z'), clock)).toBe('While you are out: low water about 06:00 and high water about 12:10.');
    expect(tideLine(turns, utc('2027-01-10T07:00Z'), utc('2027-01-10T10:00Z'), clock)).toBe('The tide is coming in the whole time you are out.');
    expect(tideLine(turns, utc('2027-01-10T13:00Z'), utc('2027-01-10T16:00Z'), clock)).toBe('The tide is going out the whole time you are out.');
  });

  it('warns off a crossing near high water, and never calls one safe', () => {
    const near = crossingNote(turns, utc('2027-01-10T10:30Z'), utc('2027-01-10T11:00Z'), clock)!;
    expect(near.grave).toBe(true);
    expect(near.text).toBe('You would reach the ground the sea covers about 10:30, and high water is about 12:10, a big tide: by this reckoning it will be under water or soon to be. Go at another time.');
    const low = crossingNote(turns, utc('2027-01-10T06:10Z'), utc('2027-01-10T06:40Z'), clock)!;
    expect(low.grave).toBe(false);
    expect(low.text).toMatch(/low but coming back in then\. That is a guide to when to look, not a safe time/);
    expect(crossingNote(turns, utc('2027-01-10T17:30Z'), utc('2027-01-10T18:00Z'), clock)!.text).toMatch(/on its way out then/);
    // Straddling high water is as bad as it gets.
    expect(crossingNote(turns, utc('2027-01-10T08:00Z'), utc('2027-01-10T16:00Z'), clock)!.grave).toBe(true);
    expect(crossingNote([turns[0]], 0, 1, clock)).toBeNull();
  });
});
