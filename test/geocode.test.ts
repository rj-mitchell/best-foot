import { afterEach, describe, expect, it, vi } from 'vitest';
import { rankPlaces, readQuery, searchPlaces, type GeocodeHit } from '../src/ui/geocode';

const area = (name: string, adminLevel: number) => ({ name, adminLevel });
const surrey = [area('United Kingdom', 2), area('England', 4), area('Surrey', 6), area('Mole Valley', 8)];
const hit = (h: Partial<GeocodeHit> & { name: string }): GeocodeHit => ({ type: 'PLACE', lat: 51.25, lon: -0.33, country: 'GB', areas: surrey, ...h });

const station = hit({ type: 'STOP', name: 'Box Hill & Westhumble', modes: ['REGIONAL_RAIL', 'BUS'] });
const summit = hit({ name: 'Box Hill', category: 'peak_8' });
const carPark = hit({ name: 'Box Hill', category: 'parking_16', lat: 51.252 });
const charger = hit({ name: 'NT Box Hill', category: 'charging_station_16' });
const works = hit({ name: 'Box Hill Pressure Reducing Station', category: 'none' });
const busStop = hit({ type: 'STOP', name: 'Rose Hill Station', modes: ['BUS'], areas: [area('England', 4), area('Stockport', 8)] });
const abroad = hit({ type: 'STOP', name: 'Box Hill Station', country: 'NZ', lat: -41.25, lon: 174.78, modes: ['REGIONAL_RAIL'] });

describe('place search', () => {
  it('reads what kind of place was asked for', () => {
    expect(readQuery('Box hill station')).toEqual({ name: ['box', 'hill'], want: 'station' });
    expect(readQuery('edale train station')).toEqual({ name: ['edale'], want: 'station' });
    expect(readQuery('Malham car park')).toEqual({ name: ['malham'], want: 'parking' });
    expect(readQuery('Mam Tor parking')).toEqual({ name: ['mam', 'tor'], want: 'parking' });
    // Part of a street's name, or all there is: left alone.
    expect(readQuery('Station Road Hathersage')).toEqual({ name: ['station', 'road', 'hathersage'], want: null });
    expect(readQuery('station')).toEqual({ name: ['station'], want: null });
    expect(readQuery('Lyme Country Park')).toEqual({ name: ['lyme', 'country', 'park'], want: null });
  });

  it('puts the railway station first when a station is asked for', () => {
    const got = rankPlaces('Box hill station', [abroad, works, busStop, charger, summit, station]);
    expect(got[0]).toMatchObject({ name: 'Box Hill & Westhumble', detail: 'Mole Valley, Surrey · station' });
    // Nothing from the other side of the world, and nothing that only shares a word.
    expect(got.map((g) => g.name)).not.toContain('Box Hill Station');
    expect(got.map((g) => g.name)).not.toContain('Rose Hill Station');
  });

  it('puts the car park first when a car park is asked for, and says what each hit is', () => {
    const got = rankPlaces('box hill car park', [summit, charger, station, carPark]);
    expect(got[0]).toMatchObject({ name: 'Box Hill', detail: 'Mole Valley, Surrey · car park', lat: 51.252 });
    expect(got.find((g) => g.detail.endsWith('summit'))).toBeTruthy();
    // With no kind asked for, the car park, the hill and the station all outrank a charging point.
    const plain = rankPlaces('box hill', [charger, station, summit, carPark]);
    expect(plain.map((g) => g.detail.split(' · ')[1])).toEqual(['car park', 'summit', 'station', undefined]);
  });

  it('counts the words that say where a place is', () => {
    const road = hit({ type: 'ADDRESS', name: 'Station Road', areas: [area('England', 4), area('Derbyshire', 6), area('Derbyshire Dales', 8), area('Hathersage', 10)] });
    const other = hit({ type: 'STOP', name: 'Bow Road Station', modes: ['SUBWAY'], areas: [area('England', 4), area('Greater London', 5)] });
    const got = rankPlaces('Station Road Hathersage', [other, road]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ name: 'Station Road', detail: 'Hathersage, Derbyshire' });
  });

  it('keeps near-misses when nothing matches every word, and tidies area names', () => {
    const keswick = hit({ name: 'Keswick', category: 'town', areas: [area('Alba / Scotland', 4), area('Cumberland', 6)] });
    const got = rankPlaces('Kewsick', [keswick]);
    expect(got[0]).toMatchObject({ name: 'Keswick', detail: 'Cumberland, Scotland · town' });
    const howth = hit({ name: 'Howth', country: 'IE', category: 'town', lat: 53.38, lon: -6.07, areas: [area('County Dublin', 6), area('Fingal', 7), area('Howth DED 1986', 9), area('Ben Eadair A ED', 9)] });
    expect(rankPlaces('howth', [howth])[0].detail).toBe('Fingal, County Dublin · town');
  });
});

describe('searching', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for places and stations separately, within Britain and Ireland', async () => {
    const asked: URLSearchParams[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const q = new URL(url).searchParams;
      asked.push(q);
      // The general search is swamped by lookalikes; the station only turns up when asked for by name and kind.
      const hits = q.get('type') === 'STOP' ? [station] : q.get('type') === 'PLACE' ? [summit, carPark] : [abroad, works, busStop];
      return new Response(JSON.stringify(hits));
    });
    const got = await searchPlaces('Box hill station', null);
    expect(got.map((g) => g.name).slice(0, 2)).toEqual(['Box Hill & Westhumble', 'Box Hill']);
    expect(asked).toHaveLength(3);
    for (const q of asked) expect(q.get('min')).toBe('49.8,-10.8');
    expect(asked.find((q) => q.get('type') === 'STOP')?.get('text')).toBe('box hill');
    expect(asked.find((q) => q.get('type') === 'STOP')?.get('mode')).toContain('RAIL');
    expect(asked.find((q) => !q.get('type'))?.get('text')).toBe('Box hill station');

    // One of the three failing is not the end of the search.
    vi.stubGlobal('fetch', async (url: string) => (new URL(url).searchParams.get('type') === 'PLACE' ? new Response(JSON.stringify([summit])) : new Response('busy', { status: 503 })));
    expect((await searchPlaces('Box hill', null)).map((g) => g.name)).toEqual(['Box Hill']);
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }));
    await expect(searchPlaces('Box hill', null)).rejects.toThrow(/503/);
  });
});
