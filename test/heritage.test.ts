import { describe, expect, it } from 'vitest';
import rows from '../src/engine/heritage.json';
import { pubName, withHeritage } from '../src/engine/heritage';
import { isOldPub, pastOf, prizeOf, starsOf } from '../src/engine/pub-past';
import listed from '../src/engine/listed-pubs.json';
import winners from '../src/engine/pub-winners.json';
import { likedBy, pickRefreshment } from '../src/engine/planner';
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
    expect([1, 2, 3].map((n) => Number(interestOf(starred(n)).toFixed(2)))).toEqual([0.36, 0.48, 0.6]);
    // A listed building is a lesser sight, and a pub of the year one too.
    expect(interestOf({ ...pub('The Listed'), info: { listed_status: 'Grade II' } })).toBeCloseTo(0.21);
    expect(interestOf({ ...pub('The Winner'), info: { camra_poty: '2010' } })).toBe(0.3);
  });

  it('knows a listed pub by the map\'s tie to Wikidata, and a pub of the year by its name', () => {
    const twoStar = (listed.grades as Record<string, number[]>)['Grade II*'][0];
    const out = withHeritage([
      { ...pub('The Tied'), info: { wikidata: `Q${twoStar}` } },
      { ...pub('The Told'), info: { wikidata: `Q${twoStar}`, listed_status: 'Grade II' } },
      { ...pub('The Unknown'), info: { wikidata: 'Q1' } },
    ]);
    expect(out[0].info?.listed_status).toBe('Grade II*');
    // What the map says already is left as it is.
    expect(out[1].info?.listed_status).toBe('Grade II');
    expect(out[2].info).toEqual({ wikidata: 'Q1' });
    // In England, a pub Historic England's list has a building of the same name beside is known by its number on the map.
    const onMap = (listed as unknown as { osm: Record<string, Record<string, number[]>> }).osm;
    expect(Object.values(onMap['Grade II']).reduce((n, ids) => n + ids.length, 0)).toBeGreaterThan(1500);
    const listedHere = withHeritage([{ ...pub('The Numbered'), id: `n${onMap['Grade II*'].n[0]}` }, { ...pub('The Numbered'), id: `w${onMap['Grade II*'].n[0]}` }, { ...pub('The Told'), id: `n${onMap['Grade II*'].n[0]}`, info: { listed_status: 'Grade II' } }]);
    expect(listedHere.map((p) => p.info?.listed_status)).toEqual(['Grade II*', undefined, 'Grade II']);
    const harp = withHeritage([{ id: 'harp', kind: 'pub', name: 'The Harp', lat: 51.5097, lon: -0.126 }])[0];
    expect(prizeOf(harp)).toBe('2010');
    const tap = (winners as [number, number, string, string][]).find((w) => w[3] === 'Tamworth Tap')!;
    expect(prizeOf(withHeritage([{ id: 'tap', kind: 'pub', name: 'Tamworth Tap', lat: tap[0], lon: tap[1] }])[0])).toBe('2022, 2023 and 2025');
    expect(winners.length).toBeGreaterThanOrEqual(30);
  });

  it('weighs a pub\'s past by its stars, its listing and its age', () => {
    const of = (info: Record<string, string>) => pastOf({ ...pub('The Old'), info });
    expect(pastOf(pub('The Plain Arms'))).toBe(0);
    expect(of({ camra_stars: '3' })).toBe(1);
    expect(of({ camra_stars: '2' })).toBe(0.8);
    expect(of({ camra_stars: '1' })).toBe(0.6);
    // The stars are for the pub and the listing for the building; but Grade I is rare enough to stand above one star.
    expect(of({ listed_status: 'Grade I' })).toBe(0.7);
    expect(of({ listed_status: 'Category A' })).toBe(0.7);
    expect(of({ listed_status: 'Grade II*' })).toBe(0.45);
    expect(of({ listed_status: 'Grade II' })).toBe(0.35);
    expect(of({ start_date: '1650' })).toBe(0.4);
    expect(of({ start_date: 'C18', listed_status: 'Category C' })).toBe(0.35);
    expect(of({ start_date: '1780' })).toBe(0.3);
    expect(of({ start_date: '1930' })).toBe(0);
    // Two signs together count for a little more than the better of them.
    expect(of({ camra_stars: '1', listed_status: 'Grade II' })).toBeCloseTo(0.7);
    expect(of({ listed_status: 'Grade I', start_date: '1620' })).toBeCloseTo(0.8);
    expect(isOldPub({ ...pub('The Old'), info: { listed_status: 'Grade II' } })).toBe(true);
    expect(isOldPub(pub('The Plain Arms'))).toBe(false);
    expect(pastOf({ ...pub('The Old Hall', 0, 0, 'historic'), info: { listed_status: 'Grade I' } })).toBe(0);
    // A café in a listed building is not a historic pub; a hotel bar with CAMRA's stars is.
    expect(pastOf({ ...pub('The Tea Room', 0, 0, 'cafe'), info: { listed_status: 'Grade I' } })).toBe(0);
    expect(pastOf({ ...pub('The Grand Hotel Bar', 0, 0, 'restaurant'), info: { camra_stars: '2' } })).toBe(0.8);
  });

  it('answers a wish for a historic pub with one, and better with a better one', () => {
    const walk = (...highlights: Highlight[]) => ({ stats: { length: 8000, scenic: { coast: 0, water: 0, wood: 0 } }, highlights });
    const at = (name: string, info?: Record<string, string>): Highlight => ({ ...pub(name), at: 4000, ...(info ? { info } : {}) });
    expect(likedBy('oldpub', walk(at('The Plain Arms')))).toBe(0);
    expect(likedBy('oldpub', walk(at('The Listed', { listed_status: 'Grade II' })))).toBeCloseTo(0.64);
    expect(likedBy('oldpub', walk(at('The Plain Arms'), at('The Starred', { camra_stars: '3' })))).toBe(1);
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
    // Asked for a historic pub, it goes a good deal further for one.
    expect(pickRefreshment([at('The Plain Arms', 5500), at('Three Stars', 7900, 3)], 10000, 150, depart, false, 'pub', false, true)?.name).toBe('Three Stars');
    expect(pickRefreshment([at('The Plain Arms', 5500), at('One Star', 6500, 1)], 10000, 150, depart, false, 'none', false, true)?.name).toBe('One Star');
  });
});
