/** What a walk goes past, said so that it can be looked out for. */
import { describe, expect, it } from 'vitest';
import type { RouteResult } from '../src/engine/planner';
import { writtenDirections } from '../src/ui/guide';
import { called, placesPassed } from '../src/ui/passing';

const LAT0 = 54;
const LON0 = -3;
const at = (x: number, y: number): [number, number] => [LAT0 + y / 111000, LON0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180))];
type Place = RouteResult['highlights'][number];
/** A place `x` metres east of a walk that goes due north, `y` metres along it. */
const place = (kind: string, name: string | undefined, y: number, x = 0, more: Partial<Place> = {}): Place => {
  const [lat, lon] = at(x, y);
  return { id: `${kind}${y}${x}`, kind, name, at: y, lat, lon, ...more } as Place;
};
const walk = (highlights: Place[], length = 3000): RouteResult => {
  const coords = [0, 500, 1000, 1500, 2000, 2500, 3000].filter((y) => y <= length).flatMap((y) => at(0, y));
  const [a, b] = [at(0, 0), at(0, length)];
  return { length, coords, highlights, turns: [], start: { lat: a[0], lon: a[1] }, end: { lat: b[0], lon: b[1] } } as unknown as RouteResult;
};
const lines = (r: RouteResult) => placesPassed(r).map((p) => p.text);

describe('places passed', () => {
  it('says what a place is, without saying it twice', () => {
    expect(called(place('pub', 'The Swan', 0))).toBe('The Swan (pub)');
    expect(called(place('cafe', 'Lakeside Cafe', 0))).toBe('Lakeside Cafe');
    expect(called(place('station', 'Windermere', 0))).toBe('Windermere station');
    expect(called(place('station', 'Ribblehead Station', 0))).toBe('Ribblehead Station');
    expect(called(place('church', "St Mary's Church", 0))).toBe("St Mary's Church");
    expect(called(place('church', 'Mary the Virgin', 0))).toBe('Mary the Virgin (church)');
    expect(called(place('place', 'Mislet', 0, 0, { place: 'hamlet' }))).toBe('Mislet (hamlet)');
    expect(called(place('toilets', undefined, 0))).toBe('Public toilets');
    expect(called(place('parking', undefined, 0))).toBeNull();
  });

  it('says which side it is on, and how far off', () => {
    expect(
      lines(walk([place('pub', 'The Swan', 400, -20), place('toilets', undefined, 900, 60), place('viewpoint', 'High Seat', 1500, 3), place('historic', 'Old Mill', 2200, 15)])),
    ).toEqual(['The Swan (pub) on your left', 'Public toilets, about 60 m to your right', 'Pass High Seat (viewpoint)', 'Old Mill on your right']);
    // The same walk in miles is told in yards.
    expect(placesPassed(walk([place('toilets', undefined, 900, 60)]), 'mi')[0].text).toBe('Public toilets, about 70 yd to your right');
  });

  it('reaches the top of a hill it goes over, and points at one it goes by', () => {
    expect(lines(walk([place('peak', 'School Knott', 1000, 10), place('peak', 'Grandsire', 2000, -70)]))).toEqual(['Reach the top of School Knott', 'The top of Grandsire is about 70 m to your left']);
  });

  it('does not pretend that a lake miles long can be passed', () => {
    const [s, w] = at(-9000, -8000);
    const [n, e] = at(-200, 8000);
    const lake = place('water', 'Windermere', 1500, -300, { box: [s, w, n, e] });
    const [ts, tw] = at(20, 1900);
    const [tn, te] = at(220, 2100);
    const tarn = place('water', 'Holehird Tarn', 2000, 100, { box: [ts, tw, tn, te] });
    expect(lines(walk([lake, tarn, place('station', 'Windermere', 300, 120)]))).toEqual(['Windermere station, about 120 m to your right', 'Holehird Tarn is alongside here']);
  });

  it('goes through a village, and leaves out where the walk starts and ends', () => {
    expect(lines(walk([place('pub', 'The Start Inn', 30, 10), place('place', 'Mislet', 1400, 80, { place: 'hamlet' }), place('cafe', 'The End Café', 2980, 10)]))).toEqual(['Pass through Mislet (hamlet)']);
  });

  it('makes one line of a high street', () => {
    const street = ['Moon', 'Terrace', 'Lakeside', 'Gardens', 'Wild Strawberry', 'Bryson', 'Java'].map((n, i) => place('cafe', n, 1000 + i * 40, i % 2 ? 15 : -15));
    expect(lines(walk([...street, place('pub', 'The Lone Inn', 2400, 20)]))).toEqual([
      'Places to eat, drink and shop along here: Moon (café), Terrace (café), Lakeside (café), Gardens (café), Wild Strawberry (café), Bryson (café) and 1 more',
      'The Lone Inn (pub) on your right',
    ]);
  });

  it('puts them into the written directions as things passed', () => {
    const steps = writtenDirections({ ...walk([place('pub', 'The Swan', 400, -20)]), turns: [{ at: 1000, angle: 90, onto: 'Mill Lane', from: 'the path' }] } as RouteResult);
    expect(steps.map((s) => [s.passing ?? false, s.text])).toEqual([
      [false, 'Set off north along the path'],
      [true, 'The Swan (pub) on your left'],
      [false, 'Turn right onto Mill Lane'],
      [false, 'Arrive at the end of the walk'],
    ]);
  });
});
