/** Not asking twice: timetables kept on the device, forecasts kept by the site. */
import { describe, expect, it } from 'vitest';
import { agentFor, answer, keepFor, upstreamFor } from '../functions/api/weather';
import { remembering, type Keeper } from '../src/engine/remember';
import { forecast } from '../src/ui/weather';

function memory(): Keeper & { m: Map<string, unknown> } {
  const m = new Map<string, unknown>();
  return {
    m,
    get: async <T,>(k: string) => m.get(k) as T | undefined,
    set: async <T,>(k: string, v: T) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

describe('timetables asked for once', () => {
  const API = 'https://api.transitous.org/api';
  const net = (asked: string[], status = 200) => async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify({ url }), { status });
  };

  it('answers the same question from the device the second time, for six hours', async () => {
    const asked: string[] = [];
    let t = 1_000_000;
    const f = remembering(memory(), net(asked), API, 6 * 3600_000, 40, () => t);
    const a = await (await f(`${API}/v6/plan?x=1`)).json();
    await settle();
    const b = await (await f(`${API}/v6/plan?x=1`)).json();
    expect(a).toEqual(b);
    expect(asked).toHaveLength(1);
    await f(`${API}/v6/plan?x=2`);
    expect(asked).toHaveLength(2);
    t += 6 * 3600_000 + 1;
    await f(`${API}/v6/plan?x=1`);
    expect(asked).toHaveLength(3);
  });

  it('asks once for two askers at the same moment', async () => {
    const asked: string[] = [];
    const f = remembering(memory(), net(asked), API);
    const [a, b] = await Promise.all([f(`${API}/q`), f(`${API}/q`)]);
    expect(asked).toHaveLength(1);
    expect(await a.json()).toEqual(await b.json());
  });

  it('keeps nothing else, and no failure', async () => {
    const asked: string[] = [];
    const kv = memory();
    const f = remembering(kv, net(asked), API);
    await f('https://elsewhere.example/a');
    await f('https://elsewhere.example/a');
    expect(asked).toHaveLength(2);
    const bad = remembering(kv, net(asked, 503), API);
    expect((await bad(`${API}/down`)).status).toBe(503);
    expect((await bad(`${API}/down`)).status).toBe(503);
    expect(asked).toHaveLength(4);
    await settle();
    expect([...kv.m.keys()]).toEqual([]);
  });

  it('keeps the newest few and drops the rest from the device', async () => {
    const asked: string[] = [];
    const kv = memory();
    let t = 0;
    const f = remembering(kv, net(asked), API, 3600_000, 3, () => t);
    for (let i = 0; i < 5; i++) {
      t += 1000;
      await f(`${API}/q${i}`);
      await settle();
    }
    expect([...kv.m.keys()].filter((k) => k !== 'kept:index').sort()).toEqual([`kept:${API}/q2`, `kept:${API}/q3`, `kept:${API}/q4`]);
  });

  it('still answers when the store is broken', async () => {
    const asked: string[] = [];
    const broken: Keeper = { get: async () => { throw new Error('no store'); }, set: async () => { throw new Error('no store'); } };
    const f = remembering(broken, net(asked), API);
    expect((await f(`${API}/q`)).ok).toBe(true);
    expect((await f(`${API}/q`)).ok).toBe(true);
    expect(asked).toHaveLength(2);
  });
});

describe('forecasts kept by the site', () => {
  const url = (q: string) => new URL(`https://bestfoot.example/api/weather?${q}`);
  const store = () => {
    const m = new Map<string, Response>();
    return { m, match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) };
  };

  it('asks only about places in Britain and Ireland, to the kilometre', () => {
    const q = (s: string) => upstreamFor(new URLSearchParams(s));
    expect(q('lat=54.07123&lon=-2.15456&alt=233')).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=54.07&lon=-2.15&altitude=250');
    expect(q('lat=53.3&lon=-6.2')).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=53.30&lon=-6.20');
    expect(q('lat=40.7&lon=-74')).toBeNull();
    expect(q('lat=54')).toBeNull();
    expect(q('lat=x&lon=y')).toBeNull();
    expect(q('lat=54&lon=-2&alt=9000')).toBeNull();
    expect(q('lat=54&lon=-2&alt=https://elsewhere')).toBeNull();
  });

  it('says who is asking, asks once, and keeps the answer until it goes stale', async () => {
    const asked: { url: string; agent: string }[] = [];
    const now = Date.parse('2027-01-09T10:00:00Z');
    const met = async (u: string, init: { headers: Record<string, string> }) => {
      asked.push({ url: u, agent: init.headers['User-Agent'] });
      return new Response('{"properties":{}}', { headers: { Expires: new Date(now + 25 * 60000).toUTCString() } });
    };
    const s = store();
    const waits: Promise<unknown>[] = [];
    const a = await answer(url('lat=54.071&lon=-2.154'), s, met, (p) => waits.push(p), now);
    await Promise.all(waits);
    expect(a.headers.get('Cache-Control')).toBe('public, max-age=1500');
    expect(asked).toEqual([{ url: 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=54.07&lon=-2.15', agent: agentFor('https://bestfoot.example') }]);
    const b = await answer(url('lat=54.0749&lon=-2.1451'), s, met, () => {}, now);
    expect(await b.text()).toBe('{"properties":{}}');
    expect(asked).toHaveLength(1);
  });

  it('keeps an answer five minutes at least and an hour at most', () => {
    expect(keepFor(null, 0)).toBe(600);
    expect(keepFor(new Date(10_000).toUTCString(), 0)).toBe(300);
    expect(keepFor(new Date(5 * 3600_000).toUTCString(), 0)).toBe(3600);
  });

  it('refuses what it is not for, and keeps no failure', async () => {
    const s = store();
    expect((await answer(url('lat=1&lon=1'), s, async () => new Response('{}'))).status).toBe(400);
    expect((await answer(url('lat=54&lon=-2'), s, async () => new Response('', { status: 500 }))).status).toBe(502);
    expect((await answer(url('lat=54&lon=-2'), s, async () => new Response('', { status: 429 }))).status).toBe(503);
    expect((await answer(url('lat=54&lon=-2'), s, async () => { throw new Error('down'); })).status).toBe(502);
    expect(s.m.size).toBe(0);
  });
});

describe('the app and the forecast', () => {
  it('asks its own site first, and the weather service only if that fails', async () => {
    const asked: string[] = [];
    const body = JSON.stringify({ properties: { timeseries: [{ time: '2027-01-09T10:00:00Z', data: { instant: { details: { air_temperature: 5, wind_speed: 3 } }, next_1_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 0 } } } }] } });
    const net = (async (u: string) => {
      asked.push(u);
      return u.startsWith('/api/') ? new Response('', { status: 404 }) : new Response(body);
    }) as unknown as typeof fetch;
    expect(await forecast({ lat: 51.5, lon: -0.5 }, 120, net, 5)).toHaveLength(1);
    expect(asked).toEqual(['/api/weather?lat=51.50&lon=-0.50&alt=100', 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=51.50&lon=-0.50&altitude=100']);
  });
});
