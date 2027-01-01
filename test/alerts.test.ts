import { describe, expect, it } from 'vitest';
import { floodsFor } from '../functions/api/floods';
import { answer, inside, readFeed, warningsAt } from '../functions/api/warnings';
import { atTime, duringWalk, floods, readFloods, reachOf, weatherWarnings } from '../src/ui/alerts';

const entry = (id: string, event: string, polygon: string, over: Record<string, string> = {}) => `
  <entry>
    <cap:polygon>${polygon}</cap:polygon>
    <link title="x" href="https://meteoalarm.org?polygon=${id},0,0,0" hreflang="en"/>
    <cap:areaDesc>Central, Tayside &amp; Fife | Grampian</cap:areaDesc>
    <cap:event>${event}</cap:event>
    <cap:sent>2027-01-01T11:42:34+00:00</cap:sent>
    <cap:expires>${over.expires ?? '2027-01-02T11:00:00+00:00'}</cap:expires>
    <cap:onset>${over.onset ?? '2027-01-01T16:00:00+00:00'}</cap:onset>
    <cap:certainty>Likely</cap:certainty>
    <cap:severity>Moderate</cap:severity>
    <cap:message_type>${over.type ?? 'Update'}</cap:message_type>
    <cap:status>${over.status ?? 'Actual'}</cap:status>
    <cap:identifier>${id}</cap:identifier>
    <title>${event} issued for United Kingdom</title>
  </entry>`;
// A square round Perth, and another round Inverness.
const PERTH = '56.0,-4.0 56.0,-3.0 57.0,-3.0 57.0,-4.0 56.0,-4.0';
const INVERNESS = '57.2,-4.6 57.2,-4.0 57.7,-4.0 57.7,-4.6 57.2,-4.6';
const FEED = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">${entry('a', 'Yellow ice warning', PERTH)}${entry('a', 'Yellow ice warning', INVERNESS)}${entry('b', 'Amber wind warning', PERTH, { onset: '2027-01-03T06:00:00+00:00', expires: '2027-01-03T18:00:00+00:00' })}${entry('c', 'Yellow rain warning', PERTH, { type: 'Cancel' })}${entry('d', 'Yellow fog warning', PERTH, { status: 'Test' })}</feed>`;
const NOW = Date.parse('2027-01-01T12:00:00Z');

describe('weather warnings, from the Met Office', () => {
  it('reads the feed: each warning once, with every outline it covers, as issued', () => {
    const got = readFeed(FEED);
    // The cancelled one and the test are not warnings.
    expect(got.map((x) => x.w.event)).toEqual(['Yellow ice warning', 'Amber wind warning']);
    expect(got[0].outlines).toHaveLength(2);
    expect(got[0].w).toEqual({
      event: 'Yellow ice warning',
      area: 'Central, Tayside & Fife, Grampian',
      sent: '2027-01-01T11:42:34+00:00',
      onset: '2027-01-01T16:00:00+00:00',
      expires: '2027-01-02T11:00:00+00:00',
      severity: 'Moderate',
      certainty: 'Likely',
      link: 'https://meteoalarm.org?polygon=a,0,0,0',
    });
  });

  it('picks out the warnings whose outlines take in a place, and drops those that have run out', () => {
    const square = PERTH.split(/[\s,]+/).map(Number);
    expect(inside(56.4, -3.4, square)).toBe(true);
    expect(inside(55.9, -3.4, square)).toBe(false);
    expect(inside(56.4, -2.9, square)).toBe(false);
    expect(warningsAt(FEED, 56.4, -3.4, NOW).map((w) => w.event)).toEqual(['Yellow ice warning', 'Amber wind warning']);
    expect(warningsAt(FEED, 57.5, -4.2, NOW).map((w) => w.event)).toEqual(['Yellow ice warning']);
    expect(warningsAt(FEED, 54.6, -3.1, NOW)).toEqual([]);
    expect(warningsAt(FEED, 56.4, -3.4, Date.parse('2027-01-02T12:00:00Z')).map((w) => w.event)).toEqual(['Amber wind warning']);
  });

  it('fetches the whole feed once, keeps it a few minutes, and tells the feed nothing of where anyone is', async () => {
    const m = new Map<string, Response>();
    const store = { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) };
    const asked: string[] = [];
    const net = async (u: string, init: { headers: Record<string, string> }) => {
      asked.push(u);
      // As the feed does: it refuses a request that asks for Atom by name.
      return init.headers.Accept === '*/*' ? new Response(FEED) : new Response('Not Acceptable', { status: 406 });
    };
    const waits: Promise<unknown>[] = [];
    const a = await answer(new URL('https://bestfoot.example/api/warnings?lat=56.401&lon=-3.399'), store, net, (p) => waits.push(p), NOW);
    await Promise.all(waits);
    expect((await a.json()).warnings).toHaveLength(2);
    expect(asked).toEqual(['https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-united-kingdom']);
    expect([...m.values()][0].headers.get('Cache-Control')).toBe('public, max-age=240');
    const b = await answer(new URL('https://bestfoot.example/api/warnings?lat=54.6&lon=-3.1'), store, net, () => {}, NOW);
    expect((await b.json()).warnings).toEqual([]);
    expect(asked).toHaveLength(1);
    // Elsewhere in the world is not its business; and a page that is not the feed is not passed off as "no warnings".
    expect((await answer(new URL('https://bestfoot.example/api/warnings?lat=40&lon=-74'), store, net, () => {}, NOW)).status).toBe(400);
    expect((await answer(new URL('https://bestfoot.example/api/warnings?lat=54.6&lon=-3.1'), null, async () => new Response('<html>busy</html>'), () => {}, NOW)).status).toBe(502);
  });

  it('shows a walk the warnings in force while it is out', async () => {
    const all = warningsAt(FEED, 56.4, -3.4, NOW);
    const at = (iso: string) => Date.parse(iso);
    expect(duringWalk(all, at('2027-01-01T13:00:00Z'), 120)).toEqual([]);
    expect(duringWalk(all, at('2027-01-01T15:00:00Z'), 120).map((w) => w.event)).toEqual(['Yellow ice warning']);
    expect(duringWalk(all, at('2027-01-03T09:00:00Z'), 180).map((w) => w.event)).toEqual(['Amber wind warning']);
    // Asked of this site only, once for a square; a failure is not taken for "none".
    const asked: string[] = [];
    const net = (async (u: string) => (asked.push(u), new Response(JSON.stringify({ warnings: all })))) as unknown as typeof fetch;
    expect(await weatherWarnings({ lat: 56.4012, lon: -3.3991 }, net, 1000)).toHaveLength(2);
    await weatherWarnings({ lat: 56.4044, lon: -3.4049 }, net, 2000);
    expect(asked).toEqual(['/api/warnings?lat=56.40&lon=-3.40']);
    await expect(weatherWarnings({ lat: 50, lon: -5 }, (async () => new Response('', { status: 502 })) as unknown as typeof fetch, 0)).rejects.toThrow();
  });

  it('says when, in UK time', () => {
    expect(atTime('2027-01-01T16:00:00+00:00', NOW)).toBe('16:00 today');
    expect(atTime('2027-01-02T11:00:00+00:00', NOW)).toBe('11:00 tomorrow');
    expect(atTime('2027-01-04T09:30:00Z', NOW)).toBe('09:30 on Mon 4 Jan');
    // In summer the clock is an hour on from the time as sent.
    expect(atTime('2027-07-01T16:00:00+00:00', Date.parse('2027-07-01T08:00:00Z'))).toBe('17:00 today');
    // The Environment Agency's times have no zone: they are UK time already.
    expect(atTime('2027-01-01T09:15:00', NOW)).toBe('09:15 today');
    expect(atTime('2026-12-31T17:16:00', NOW)).toBe('17:16 yesterday');
    expect(atTime('', NOW)).toBe('');
  });
});

describe('flood warnings, from the Environment Agency', () => {
  const item = (id: string, level: number, severity: string, over: object = {}) => ({
    floodAreaID: id,
    description: 'Upper Bristol Avon area',
    floodArea: { riverOrSea: 'Bristol River Avon' },
    message: 'Rising river levels today may lead to flooding.\nFlooding is possible on Friday 1st January.\nWe are closely monitoring the situation.\nTake care.\n',
    severity,
    severityLevel: level,
    timeMessageChanged: '2027-01-01T16:59:00',
    ...over,
  });

  it('asks the Agency for the warnings round a place, and not for those no longer in force', () => {
    expect(floodsFor(new URLSearchParams('lat=51.5312&lon=-2.0533&r=4.4'))).toBe('https://environment.data.gov.uk/flood-monitoring/id/floods?lat=51.53&long=-2.05&dist=4&min-severity=3');
    expect(floodsFor(new URLSearchParams('lat=51.53&lon=-2.05'))).toContain('dist=3&');
    expect(floodsFor(new URLSearchParams('lat=51.53&lon=-2.05&r=500'))).toContain('dist=10&');
    expect(floodsFor(new URLSearchParams('lat=40&lon=-74'))).toBeNull();
  });

  it('reads them, the gravest first, with the opening of the message and where to find the latest', () => {
    const got = readFloods({ items: [item('A1', 3, 'Flood alert'), item('B2', 2, 'Flood warning', { description: 'River Avon at Lacock' }), item('C3', 4, 'Warning no longer in force'), { nonsense: true }] });
    expect(got.map((f) => f.severity)).toEqual(['Flood warning', 'Flood alert']);
    expect(got[1]).toEqual({
      level: 3,
      severity: 'Flood alert',
      area: 'Upper Bristol Avon area',
      water: 'Bristol River Avon',
      message: 'Rising river levels today may lead to flooding. Flooding is possible on Friday 1st January.',
      changed: '2027-01-01T16:59:00',
      url: 'https://check-for-flooding.service.gov.uk/target-area/A1',
    });
    expect(readFloods({ items: [] })).toEqual([]);
    expect(readFloods(null)).toEqual([]);
  });

  it('asks through the site, then the Agency itself, for as far as the walk reaches', async () => {
    // A walk five kilometres north to south: asked about from its middle, three kilometres round.
    const reach = reachOf([51.50, -2.05, 51.52, -2.05, 51.545, -2.05]);
    expect(reach.at.lat).toBeCloseTo(51.5225, 4);
    expect(reach.km).toBeCloseTo(3.0, 1);
    const asked: string[] = [];
    const net = (async (u: string) => {
      asked.push(u);
      return u.startsWith('/api/') ? new Response('', { status: 502 }) : new Response(JSON.stringify({ items: [item('A1', 3, 'Flood alert')] }));
    }) as unknown as typeof fetch;
    const got = await floods(reach.at, reach.km, net, 1000);
    expect(got).toHaveLength(1);
    expect(asked).toEqual(['/api/floods?lat=51.52&lon=-2.05&r=3', 'https://environment.data.gov.uk/flood-monitoring/id/floods?lat=51.52&long=-2.05&dist=3&min-severity=3']);
  });
});
