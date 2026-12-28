/** Which ride back is the better one: quicker, more comfortable, nearer, more often. */
import { describe, expect, it } from 'vitest';
import { rideWorth } from '../src/engine/planner';
import { discomfort, serviceCost, summarise, type Journey } from '../src/engine/transit';

const A = { lat: 54.6, lon: -3.14 };
const B = { lat: 54.62, lon: -3.12 };

/** A day of journeys by one kind of ride: every `gap` minutes from 08:00, `n` of them. */
function day(mode: string, label: string, from: string, o: { ride: number; walk: number; gap?: number; n?: number }): Journey[] {
  return Array.from({ length: o.n ?? 8 }, (_, i) => {
    const t = Date.parse('2027-01-05T08:00:00Z') + i * (o.gap ?? 30) * 60000;
    const depart = new Date(t).toISOString();
    const first = new Date(t + o.walk * 60000).toISOString();
    return {
      depart,
      arrive: new Date(t + (o.walk + o.ride + 2) * 60000).toISOString(),
      firstRide: first,
      minutes: o.walk + o.ride + 2,
      walkBefore: 2,
      walkAfter: o.walk,
      rides: [{ mode, line: label, label, from, to: 'Start', fromPos: B, toPos: A, depart: first, arrive: first }],
    };
  });
}

describe('which ride back comes first', () => {
  it('holds a bus to be a worse seat than a tram, and a tram than a train', () => {
    expect(discomfort('REGIONAL_RAIL')).toBe(0);
    expect(discomfort('SUBURBAN')).toBe(0);
    expect(discomfort('TRAM')).toBeLessThan(discomfort('BUS'));
    expect(discomfort('SUBWAY')).toBeGreaterThan(discomfort('RAIL'));
    expect(discomfort('COACH')).toBeLessThan(discomfort('BUS'));
    expect(discomfort('SOMETHING_NEW')).toBe(discomfort('BUS'));
  });

  it('puts the train first though its station is ten minutes further to walk', () => {
    const s = summarise([...day('BUS', 'Bus 78', 'Stop by the finish', { ride: 20, walk: 2 }), ...day('REGIONAL_RAIL', 'Train (Northern)', 'Station', { ride: 10, walk: 12 })]);
    expect(s.map((x) => x.label)).toEqual(['Train (Northern)', 'Bus 78']);
    expect(serviceCost(s[0])).toBeLessThan(serviceCost(s[1]));
  });

  it('…and even where the two take as long as each other, door to door', () => {
    const s = summarise([...day('BUS', 'Bus 78', 'Stop', { ride: 20, walk: 2 }), ...day('RAIL', 'Train (Northern)', 'Station', { ride: 12, walk: 10 })]);
    expect(s[0].label).toBe('Train (Northern)');
  });

  it('but not though it is a long walk away, or runs hardly at all', () => {
    const far = summarise([...day('BUS', 'Bus 78', 'Stop', { ride: 20, walk: 2 }), ...day('RAIL', 'Train (Northern)', 'Station', { ride: 10, walk: 25 })]);
    expect(far[0].label).toBe('Bus 78');
    const rare = summarise([...day('BUS', 'Bus 78', 'Stop', { ride: 20, walk: 2 }), ...day('RAIL', 'Train (Northern)', 'Station', { ride: 10, walk: 8, n: 2, gap: 240 })]);
    expect(rare[0].label).toBe('Bus 78');
  });

  it('prefers, of two buses, the one that stops nearer and the one that comes oftener', () => {
    const near = summarise([...day('BUS', 'Bus 1', 'Far stop', { ride: 15, walk: 14 }), ...day('BUS', 'Bus 2', 'Near stop', { ride: 20, walk: 3 })]);
    expect(near[0].label).toBe('Bus 2');
    const often = summarise([...day('BUS', 'Bus 1', 'Stop', { ride: 20, walk: 3, gap: 60 }), ...day('BUS', 'Bus 2', 'Other stop', { ride: 20, walk: 3, gap: 10, n: 40 })]);
    expect(often[0].label).toBe('Bus 2');
  });

  it('prefers a direct ride to one with a change that takes as long', () => {
    const through = day('BUS', 'Bus 5', 'Stop', { ride: 30, walk: 3 });
    const changing = day('BUS', 'Bus 6', 'Other stop', { ride: 30, walk: 3 }).map((j) => ({ ...j, rides: [...j.rides, { ...j.rides[0], line: '7', label: 'Bus 7', from: 'Half way' }] }));
    expect(summarise([...changing, ...through])[0].changes).toBe(0);
  });
});

describe('which stop a one-way walk ends at', () => {
  const stop = (modes: string[], minutes = 30, rides = 1) => ({ modes, minutes, rides });

  it('is worth more for a station than a bus stop, a tram stop between the two', () => {
    expect(rideWorth(stop(['REGIONAL_RAIL']))).toBeGreaterThan(rideWorth(stop(['TRAM'])));
    expect(rideWorth(stop(['TRAM']))).toBeGreaterThan(rideWorth(stop(['BUS'])));
    // A station with buses outside is a station.
    expect(rideWorth(stop(['BUS', 'RAIL']))).toBe(rideWorth(stop(['RAIL'])));
    expect(rideWorth(stop([]))).toBe(rideWorth(stop(['BUS'])));
  });

  it('is worth more for a quick ride and a direct one', () => {
    expect(rideWorth(stop(['BUS'], 10))).toBeGreaterThan(rideWorth(stop(['BUS'], 50)));
    expect(rideWorth(stop(['BUS'], 30, 1))).toBeGreaterThan(rideWorth(stop(['BUS'], 30, 2)));
  });

  it('never outweighs the walk itself: a train is worth about a tenth of the length asked for', () => {
    expect(rideWorth(stop(['RAIL'], 5))).toBeLessThanOrEqual(0.2);
    expect(rideWorth(stop(['RAIL'], 30)) - rideWorth(stop(['BUS'], 30))).toBeCloseTo(0.1, 5);
  });
});
