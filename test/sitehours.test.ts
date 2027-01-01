import { describe, expect, it } from 'vitest';
import { answer, hoursFromPage, keptOut, pageOf } from '../functions/api/hours';
import { openAt, weekOf } from '../src/engine/hours';
import { siteHours } from '../src/ui/sitehours';

const page = (ld: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>Welcome</body></html>`;
const PUB = page({
  '@context': 'https://schema.org',
  '@type': 'BarOrPub',
  name: 'The Test Arms',
  openingHoursSpecification: [
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '12:00', closes: '22:30' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/Friday', opens: '12:00:00', closes: '23:00:00' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: 'saturday', opens: '12:00', closes: '23:00' },
    // Christmas Day is not the ordinary week, and a day given the same time twice says nothing.
    { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Sunday', opens: '12:00', closes: '15:00', validFrom: '2026-12-25', validThrough: '2026-12-25' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Sunday', opens: '00:00', closes: '00:00' },
  ],
});

describe("a place's hours, from its own website", () => {
  it('reads the hours a page states about itself, into the notation the map uses', () => {
    expect(hoursFromPage(PUB)).toBe('Mo-Th 12:00-22:30; Fr-Sa 12:00-23:00');
    // The plain form, lunch and evening apart, and inside a graph of things.
    expect(hoursFromPage(page({ '@graph': [{ '@type': 'WebSite' }, { '@type': 'Restaurant', openingHours: ['We-Su 12:00-14:30', 'We-Su 18:00-21:00'] }] }))).toBe('We-Su 12:00-14:30,18:00-21:00');
    expect(hoursFromPage(page({ '@type': 'CafeOrCoffeeShop', openingHours: 'Mo,Tu 09:00-17:00; Sa 10:00-16:00' }))).toBe('Mo-Tu 09:00-17:00; Sa 10:00-16:00');
    // Nothing to read, words rather than hours, or a broken block: no hours, and no error.
    expect(hoursFromPage('<html><body>Open daily from noon</body></html>')).toBeNull();
    expect(hoursFromPage(page({ '@type': 'BarOrPub', openingHours: 'Open every day!' }))).toBeNull();
    expect(hoursFromPage('<script type="application/ld+json">{not json</script>' + PUB)).toBe('Mo-Th 12:00-22:30; Fr-Sa 12:00-23:00');
    // What comes out is what the app already knows how to read.
    const at = new Date('2027-01-08T13:00:00Z');
    expect(openAt(hoursFromPage(PUB)!, at)).toMatchObject({ open: true, until: '23:00' });
    expect(weekOf(hoursFromPage(PUB)!, at)?.lines).toEqual([
      { days: 'Mon to Thu', times: 'noon to 10.30pm' },
      { days: 'Fri, Sat', times: 'noon to 11pm' },
      { days: 'Sun', times: 'closed' },
    ]);
  });

  it("asks only for a place's own page", () => {
    const of = (u: string) => pageOf(new URLSearchParams({ u }))?.href ?? null;
    expect(of('https://www.testarms.example.co.uk/visit#hours')).toBe('https://www.testarms.example.co.uk/visit');
    expect(of('http://testarms.example.com/')).toBe('http://testarms.example.com/');
    for (const bad of ['', 'ftp://testarms.example.com/', 'https://192.168.1.1/', 'https://localhost/', 'https://router.local/', 'https://user:pw@testarms.example.com/', 'https://testarms.example.com:8443/', 'https://whatpub.com/pubs/ABC/1', 'https://www.facebook.com/testarms', 'javascript:alert(1)', `https://testarms.example.com/${'x'.repeat(200)}`])
      expect(of(bad)).toBeNull();
  });

  it('keeps off where a site asks robots to', () => {
    expect(keptOut('User-agent: *\nDisallow: /', '/')).toBe(true);
    expect(keptOut('User-agent: *\nDisallow: /admin\nDisallow: /wp-json/', '/visit')).toBe(false);
    expect(keptOut('User-agent: *\nDisallow: /\nAllow: /visit', '/visit/us')).toBe(false);
    expect(keptOut('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow:', '/')).toBe(false);
    expect(keptOut('User-agent: bestfoot-hours\nDisallow: /', '/')).toBe(true);
    expect(keptOut('# nothing here', '/')).toBe(false);
  });

  it('reads a page once and keeps what it found, or that it found nothing', async () => {
    const m = new Map<string, Response>();
    const store = { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) };
    const asked: string[] = [];
    const agents = new Set<string>();
    const net = async (u: string, init: { headers: Record<string, string> }) => {
      asked.push(u);
      agents.add(init.headers['User-Agent']);
      if (u.endsWith('/robots.txt')) return u.includes('shy') ? new Response('User-agent: *\nDisallow: /') : new Response('', { status: 404 });
      return new Response(u.includes('plain') ? '<html>Open daily</html>' : PUB, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    };
    const ask = async (u: string) => {
      const waits: Promise<unknown>[] = [];
      const res = await answer(new URL(`https://bestfoot.example/api/hours?u=${encodeURIComponent(u)}`), store, net, (p) => waits.push(p));
      await Promise.all(waits);
      return res;
    };
    const first = await ask('https://testarms.example.com/');
    expect(await first.json()).toEqual({ hours: 'Mo-Th 12:00-22:30; Fr-Sa 12:00-23:00' });
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=604800');
    expect(asked).toEqual(['https://testarms.example.com/robots.txt', 'https://testarms.example.com/']);
    // It says who it is.
    expect([...agents]).toEqual(['bestfoot-hours/1 (+https://bestfoot.example)']);
    await ask('https://testarms.example.com/');
    expect(asked).toHaveLength(2);
    // Nothing found is kept too, so the page is not asked for again and again.
    expect(await (await ask('https://plain.example.com/')).json()).toEqual({ hours: null });
    await ask('https://plain.example.com/');
    expect(asked).toHaveLength(4);
    // A site that asks robots to keep out is not read.
    expect(await (await ask('https://shy.example.com/')).json()).toEqual({ hours: null, why: 'asked not to' });
    expect(asked).toHaveLength(5);
    expect((await ask('https://whatpub.com/pubs/ABC/1')).status).toBe(400);
  });

  it('asks this site once for each place, and shows only hours it can read', async () => {
    const asked: string[] = [];
    const net = (async (u: string) => {
      asked.push(u);
      return new Response(JSON.stringify({ hours: u.includes('odd') ? 'whenever we like' : 'Mo-Su 12:00-23:00' }));
    }) as unknown as typeof fetch;
    expect(await siteHours('https://a.example.com/', net)).toBe('Mo-Su 12:00-23:00');
    expect(await siteHours('https://a.example.com/', net)).toBe('Mo-Su 12:00-23:00');
    expect(asked).toEqual(['/api/hours?u=https%3A%2F%2Fa.example.com%2F']);
    expect(await siteHours('https://odd.example.com/', net)).toBeNull();
    expect(await siteHours('https://down.example.com/', (async () => new Response('', { status: 502 })) as unknown as typeof fetch)).toBeNull();
  });
});
