import { describe, expect, it } from 'vitest';
import rows from '../src/engine/heritage.json';
import { pubName, starsOf, withHeritage } from '../src/engine/heritage';
import { pickRefreshment } from '../src/engine/planner';
import { interestOf, type Highlight } from '../src/engine/suggest';
import type { Poi } from '../src/engine/types';

// The Eyre Arms at Hassop, three stars, as the list places it (by its postcode).
const EYRE = (rows as [number, number, number, number, string][]).find((r) => r[3] === 147763)!;
const pub = (name: string, north = 0, east = 0, kind: Poi['kind'] = 'pub'): Poi => ({ id: `${name}@${north},${east}`, kind, name, lat: EYRE[0] + north / 111000, lon: EYRE[1] + east / 66000 });

describe("CAMRA's historic pub interiors", () => {
  it('has the list, each pub with its stars and where it is', () => {
    expect(rows.length).toBeGreaterThan(1200);
    for (const [lat, lon, stars, id, name] of rows as [number, number, number, number, string][]) {
      expect(lat).toBeGreaterThan(49.8);
      expect(lat).toBeLessThan(61);
      expect(lon).toBeGreaterThan(-8.3);
      expect(lon).toBeLessThan(1.9);
      expect([1, 2, 3]).toContain(stars);
      expect(id).toBeGreaterThan(0);
      expect(name.length).toBeGreaterThan(1);
    }
    expect(EYRE.slice(2)).toEqual([3, 147763, 'Eyre Arms']);
  });

  it('knows a pub by its name as people say it', () => {
    expect(pubName('The Olde Ship Inn (Seahouses)')).toBe('old ship');
    expect(pubName('Ye Olde Starre Inne')).toBe(pubName('Olde Starre Inne'));
    expect(pubName('Rose & Crown')).toBe('rose and crown');
    expect(pubName("The Canny Man's")).toBe('canny mans');
  });

  it('marks the pub on the map that the list means, and no other', () => {
    const out = withHeritage([pub('The Eyre Arms', 300, 200), pub('Hassop Station Café', 100, 0, 'cafe'), pub('Eyre Arms', 900, 0), pub('The Plough', 50, 0), { ...pub('Eyre Arms', 10, 0), kind: 'historic' }]);
    expect(out.map((p) => starsOf(p))).toEqual([3, 0, 0, 0, 0]);
    expect(out[0].info).toEqual({ camra_stars: '3', camra_id: '147763' });
    // What the map already says of the place is kept.
    expect(withHeritage([{ ...pub('Eyre Arms Hotel'), info: { real_ale: 'yes' } }])[0].info).toEqual({ real_ale: 'yes', camra_stars: '3', camra_id: '147763' });
    // Out in the country a postcode is a wide thing; but not that wide.
    expect(starsOf(withHeritage([pub('Eyre Arms', 1500, 0)])[0])).toBe(0);
    // In a town, a pub of the name half a kilometre off is another pub.
    const town = [pub('The Bull', 40, 0), pub('The Swan', -60, 30), pub('Corner Café', 90, -40, 'cafe'), pub('The Bell', 120, 100)];
    expect(starsOf(withHeritage([...town, pub('Eyre Arms', 500, 0)])[4])).toBe(0);
    expect(starsOf(withHeritage([...town, pub('Eyre Arms', 150, 0)])[4])).toBe(3);
    // Nothing listed near: the places come back as they went in.
    const far: Poi[] = [{ id: 'x', kind: 'pub', name: 'Eyre Arms', lat: 50.1, lon: -5.5 }];
    expect(withHeritage(far)).toBe(far);
  });

  it('counts a historic interior as a sight, and the more stars the more', () => {
    const starred = (n: number): Poi => ({ ...pub('The Listed'), info: { camra_stars: String(n) } });
    expect(interestOf(pub('The Plain Arms'))).toBe(0);
    expect([1, 2, 3].map((n) => interestOf(starred(n)))).toEqual([0.25, 0.4, 0.6]);
  });

  it('goes further out of the middle of a walk for a starred pub than for a plain one', () => {
    const depart = new Date('2027-01-05T10:00Z');
    const at = (name: string, m: number, stars?: number): Highlight => ({ ...pub(name), at: m, ...(stars ? { info: { camra_stars: String(stars) } } : {}) });
    const pick = (list: Highlight[]) => pickRefreshment(list, 10000, 150, depart, false, 'pub')?.name;
    expect(pick([at('The Plain Arms', 5500), at('One Star', 6100, 1)])).toBe('One Star');
    expect(pick([at('The Plain Arms', 5500), at('One Star', 6500, 1)])).toBe('The Plain Arms');
    expect(pick([at('The Plain Arms', 5500), at('Three Stars', 6700, 3)])).toBe('Three Stars');
    expect(pick([at('One Star', 5500, 1), at('Three Stars', 6000, 3)])).toBe('Three Stars');
    expect(pick([at('The Plain Arms', 5500), at('Three Stars', 7900, 3)])).toBe('The Plain Arms');
  });
});
